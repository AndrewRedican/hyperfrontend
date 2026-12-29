import type { ServiceRequest, ServiceResponse, Step } from '@hyperfrontend/server'
import type { EgressCountDeps } from './egress-counts'
import { pipeline, Transform } from 'node:stream'
import { ceil } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'
import { createEgressCounts, DAY_MS } from './egress-counts'

/** How many bytes the service's answers may carry. */
export interface EgressBudgets {
  /** The bytes of answers the service may send in any sixty minutes. */
  readonly bytesPerHour: number
  /** The bytes of answers one address, or one IPv6 /64, may be sent in a UTC day. */
  readonly addressBytesPerDay: number
}

/** The two budgets of answer bytes, as the service's steps and what keeps their counts. */
export interface Egress {
  /** Refuses an address past its bytes of the day with 429 `bandwidth-exhausted`; a rate limit by address, for the shield to be told of. */
  readonly perAddress: Step
  /** Holds the routes to the service's bytes an hour, and counts every answer they send against both budgets. */
  budget(routes: Step): Step
  /** Reads the window the store holds, before the service listens. */
  load(): Promise<void>
  /** Writes the counts that changed, as the service stops. */
  flush(): Promise<void>
}

// note: The counts are written when a request arrives a second or more after the last write, and as the service stops.
const FLUSH_MS = 1000

// note: The methods that only read, and the headers that carry a publisher's credential: a workload token or a key of the service.
const READS: readonly string[] = ['GET', 'HEAD']
const CREDENTIALS: readonly string[] = ['authorization', 'x-api-key']

/** The code of the service's refusal, and of the failure reported when its budget is first spent. */
export const EGRESS_BUDGET = 'egress-budget'

/** The code of the refusal of an address past its own budget. */
export const ADDRESS_BUDGET = 'bandwidth-exhausted'

/**
 * Receives an error of a stream the budget holds and does nothing with it: the kernel listens on the body it is given and reports the failure.
 *
 * @returns Nothing; the callback exists only so that the error has one.
 */
const ignoreError = (): undefined => undefined

/**
 * Tells whether a request is a write that carries a credential: any method but `GET` and `HEAD`, with a token or a service key. The budgets
 * stand ahead of the identity step and check no credential, so a forged one passes here; the publish route refuses it, with an answer too
 * small to matter to a budget of bytes.
 *
 * @param request - The client's request.
 * @returns Whether the budgets let it through when they are spent.
 *
 * @example A publish with a token, and a read with one
 * ```typescript
 * isKeyedWrite({ method: 'PUT', headers: { authorization: 'Bearer t' } } as ServiceRequest) // => true
 * isKeyedWrite({ method: 'GET', headers: { authorization: 'Bearer t' } } as ServiceRequest) // => false
 * ```
 */
export function isKeyedWrite(request: ServiceRequest): boolean {
  return !READS.includes(request.method) && CREDENTIALS.some((name) => request.headers[name] !== undefined)
}

/**
 * Builds the two budgets of answer bytes: response bytes are the one cost a flood of reads can raise past the compute ceiling, and the
 * service stands at the edge with no gateway in front to bound them.
 *
 * The service's budget is a sliding hour. Once the last sixty minutes hold it, every request is refused with 503 `egress-budget` and a
 * `Retry-After` of the seconds until enough bytes have left the window; the first refusal after the service was last under its budget
 * reports the failure `egress-budget`, one line however long the budget stays spent.
 *
 * An address's budget is a UTC day, so that one client cannot spend the service's hour for everyone: past it the address is refused with
 * 429 `bandwidth-exhausted` and a `Retry-After` of the seconds left of the day. The step throws before it calls the next one, as a rate
 * limit does, so `reportRefusals` tells the shield of each refusal.
 *
 * A keyed write is refused by neither, so a publish lands through a flood, and its answer is counted like any other. The probes answer
 * ahead of both. The counts are kept in the store, so a deploy forgives nothing: `load` reads them before the service listens, a request
 * that arrives a second or more after the last write writes them, and `flush` writes them as the service stops.
 *
 * @param budgets - The bytes an hour, and the bytes a day to one address.
 * @param deps - The store, the clock and the report of a store that fails.
 * @returns The two steps, and what reads and writes the counts.
 *
 * @example Holding the routes to 128 MiB an hour and one address to 32 MiB a day
 * ```typescript
 * const egress = createEgress({ bytesPerHour: 134217728, addressBytesPerDay: 33554432 }, { store, now: dateNow, report })
 * await egress.load()
 * steps: [health(), readiness(), reportRefusals(shield, egress.perAddress), egress.budget(router(routes)), tripwire(shield)]
 * ```
 */
export function createEgress(budgets: EgressBudgets, deps: EgressCountDeps): Egress {
  const counts = createEgressCounts(deps)
  let spent = false
  let flushedAt = 0
  return freeze({
    perAddress: (request, context, next) => {
      const at = deps.now()
      if (!isKeyedWrite(request) && counts.ofAddress(context.client.address, at) >= budgets.addressBytesPerDay) {
        throw httpError(429, ADDRESS_BUDGET, { 'Retry-After': `${ceil((DAY_MS - (at % DAY_MS)) / 1000)}` })
      }
      return next()
    },
    budget:
      (routes: Step): Step =>
      async (request, context, next) => {
        const at = deps.now()
        if (at - flushedAt >= FLUSH_MS) {
          flushedAt = at
          await counts.flush()
        }
        if (!isKeyedWrite(request)) {
          if (counts.inWindow(at) >= budgets.bytesPerHour) {
            const refusal = httpError(503, EGRESS_BUDGET, { 'Retry-After': `${counts.secondsUntilUnder(at, budgets.bytesPerHour)}` })
            if (!spent) context.report(EGRESS_BUDGET, refusal)
            spent = true
            throw refusal
          }
          spent = false
        }
        const { address } = context.client
        return counted(await routes(request, context, next), (bytes) => counts.charge(address, bytes))
      },
    load: counts.load,
    flush: counts.flush,
  })
}

/**
 * Counts the body of an answer: whole bytes at once, a stream as each chunk passes on its way to the client, and nothing for no body. A
 * stream is handed on through a transform that only counts; the kernel destroying it, as it does for an exchange that ends early, destroys
 * the blob's stream behind it.
 *
 * @param response - The routes' answer.
 * @param charge - Adds bytes to the counts.
 * @returns The answer, its stream replaced by the counting one.
 */
function counted(response: ServiceResponse, charge: (bytes: number) => void): ServiceResponse {
  const { body } = response
  if (body === null) return response
  if (Buffer.isBuffer(body)) {
    charge(body.length)
    return response
  }
  const counter = new Transform({
    transform: (chunk: Buffer, _encoding, done) => {
      charge(chunk.length)
      done(null, chunk)
    },
  })
  pipeline(body, counter, ignoreError)
  return { ...response, body: counter }
}
