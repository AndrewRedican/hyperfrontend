import type { ServiceRequest, ServiceResponse, Step } from '@hyperfrontend/server'
import { pipeline, Transform } from 'node:stream'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { ceil, floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { httpError } from '@hyperfrontend/server'

/** How many bytes the service's answers may carry in an hour. */
export interface EgressBudget {
  /** The bytes of answers it may send in any sixty minutes. */
  readonly bytesPerHour: number
}

/** What a budget takes from the process it runs in, so a spec can stand in for it. */
export interface EgressDeps {
  /** The clock the window is kept on, in milliseconds since the epoch. */
  readonly now: () => number
}

// note: The window is sixty minutes, kept as one count per minute, so a byte leaves it within a minute of an hour after it was sent.
const MINUTE_MS = 60000
const WINDOW_MINUTES = 60

// note: The methods that only read, and the headers that carry a publisher's credential: a workload token or a key of the service.
const READS: readonly string[] = ['GET', 'HEAD']
const CREDENTIALS: readonly string[] = ['authorization', 'x-api-key']

/** The code of the refusal, and of the failure reported when the budget is first spent. */
export const EGRESS_BUDGET = 'egress-budget'

/**
 * Receives an error of a stream the budget holds and does nothing with it: the kernel listens on the body it is given and reports the failure.
 *
 * @returns Nothing; the callback exists only so that the error has one.
 */
const ignoreError = (): undefined => undefined

/**
 * Tells whether a request is a write that carries a credential: any method but `GET` and `HEAD`, with a token or a service key. The budget
 * stands ahead of the identity step and checks no credential, so a forged one passes here; the publish route refuses it, with an answer too
 * small to matter to a budget of bytes.
 *
 * @param request - The client's request.
 * @returns Whether the budget lets it through when it is spent.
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
 * Builds a step that holds the service to a budget of answer bytes over a sliding hour: response bytes are the one cost a flood of reads can
 * raise past the compute ceiling, and the service stands at the edge with no gateway in front to bound them. It counts the body of every
 * answer the routes send as the bytes pass, and once the last sixty minutes hold the budget it refuses every request with 503
 * `egress-budget` and a `Retry-After` of the seconds until enough bytes have left the window. A keyed write is never refused, so a publish
 * lands through a flood, and its answer is counted like any other. The first refusal after the service was last under its budget reports
 * the failure `egress-budget`, one line however long the budget stays spent.
 *
 * The probes answer ahead of the budget, so it never sees them. The count lives in the process: a deploy forgives what the window held.
 *
 * @param budget - The bytes an hour.
 * @param deps - The clock.
 * @param routes - The step whose answers are counted.
 * @returns The step, in the routes' place.
 *
 * @example Holding the routes to 128 MiB an hour
 * ```typescript
 * steps: [health(), readiness(), egressBudget({ bytesPerHour: 134217728 }, { now: dateNow }, router(routes)), tripwire(shield)]
 * ```
 */
export function egressBudget(budget: EgressBudget, deps: EgressDeps, routes: Step): Step {
  const minutes = createMap<number, number>()
  let spent = false
  const minuteOf = (at: number): number => floor(at / MINUTE_MS)
  const inWindow = (at: number): number => {
    const oldest = minuteOf(at) - WINDOW_MINUTES + 1
    let total = 0
    for (const [minute, bytes] of minutes) {
      if (minute < oldest) minutes.delete(minute)
      else total += bytes
    }
    return total
  }
  const charge = (bytes: number): void => {
    const minute = minuteOf(deps.now())
    minutes.set(minute, (minutes.get(minute) ?? 0) + bytes)
  }
  // how: the oldest minutes leave first, so the wait is until the minute whose leaving takes the count under the budget has left
  const retryAfter = (at: number, total: number): string => {
    let freed = 0
    const leaving = [...minutes.keys()]
      .sort((left, right) => left - right)
      .find((minute) => {
        freed += minutes.get(minute) as number
        return total - freed < budget.bytesPerHour
      }) as number
    return `${ceil(((leaving + WINDOW_MINUTES) * MINUTE_MS - at) / 1000)}`
  }
  return async (request, context, next) => {
    if (!isKeyedWrite(request)) {
      const at = deps.now()
      const total = inWindow(at)
      if (total >= budget.bytesPerHour) {
        const refusal = httpError(503, EGRESS_BUDGET, { 'Retry-After': retryAfter(at, total) })
        if (!spent) context.report(EGRESS_BUDGET, refusal)
        spent = true
        throw refusal
      }
      spent = false
    }
    return counted(await routes(request, context, next), charge)
  }
}

/**
 * Counts the body of an answer: whole bytes at once, a stream as each chunk passes on its way to the client, and nothing for no body. A
 * stream is handed on through a transform that only counts; the kernel destroying it, as it does for an exchange that ends early, destroys
 * the blob's stream behind it.
 *
 * @param response - The routes' answer.
 * @param charge - Adds bytes to the window.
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
