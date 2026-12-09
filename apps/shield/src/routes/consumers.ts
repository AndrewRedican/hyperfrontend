import type { Route, ServiceRequest, ServiceResponse, Step } from '@hyperfrontend/server'
import type { Identified } from '@hyperfrontend/server/identity'
import type { ReasonCatalog } from '@hyperfrontend/server/shield'
import type { Offence, OffenceOutcome, Policy } from '../policy'
import type { Ledger } from '../state/ledger'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { chain, guard, httpError, jsonResponse, route } from '@hyperfrontend/server'
import { requireRole } from '@hyperfrontend/server/identity'
import { keepableText } from '@hyperfrontend/server/shield'

/** What the consumers' routes work with. */
export interface ConsumerRouteOptions {
  /** The exclusions. */
  readonly ledger: Ledger
  /** The decisions. */
  readonly policy: Policy
  /** The reasons. */
  readonly catalog: ReasonCatalog
  /** Who is calling: the identity step of every route. */
  readonly callers: Step<object, Identified>
  /** Counts the offences of one caller. */
  readonly reportLimit: Step<Identified>
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
}

// note: The most offences one call may carry, and the most bytes of its body.
const MOST_OFFENCES = 100
const MOST_BODY_BYTES = 65536

/** A report of offences, as much of it as is read. */
interface OffencesBody {
  /** The offences. */
  readonly offences?: unknown
}

/** One offence as a consumer sends it, before it is read. */
interface SentOffence {
  /** The client's address. */
  readonly address?: unknown
  /** The reason code. */
  readonly code?: unknown
  /** What the consumer saw. */
  readonly evidence?: SentEvidence | null
}

/** What a consumer saw, before it is read. */
interface SentEvidence {
  /** The request method. */
  readonly method?: unknown
  /** The path. */
  readonly path?: unknown
}

/**
 * Reads the offences a consumer sent. The service an offence is recorded under is the caller's own name, never what the body says.
 *
 * @param body - The report's body, parsed as JSON.
 * @param service - The caller's name, as its key names it.
 * @returns The offences, each recorded under the caller's name.
 * @throws {HttpError} 400 `offences-invalid` for a body that is not `{ offences: [...] }` with 1 to 100 offences of the right shape.
 */
export function readOffences(body: unknown, service: string): Offence[] {
  const offences = (body as OffencesBody | null)?.offences
  if (!isArray(offences) || offences.length === 0 || offences.length > MOST_OFFENCES) {
    throw httpError(400, 'offences-invalid')
  }
  return offences.map((item: unknown) => {
    const offence = item as SentOffence | null
    const evidence = offence?.evidence
    if (
      typeof offence?.address !== 'string' ||
      typeof offence.code !== 'string' ||
      typeof evidence?.method !== 'string' ||
      typeof evidence.path !== 'string'
    ) {
      throw httpError(400, 'offences-invalid')
    }
    return freeze({
      address: keepableText(offence.address, 64),
      code: keepableText(offence.code, 64),
      evidence: freeze({ method: keepableText(evidence.method, 16), path: keepableText(evidence.path, 200), service }),
    })
  })
}

/**
 * Answers the list: 304 when the caller holds it already.
 *
 * @param request - The request, whose `If-None-Match` is read.
 * @param ledger - The exclusions, whose served list is answered.
 * @param now - The time, in milliseconds since the epoch.
 * @returns The list with its ETag, or a bare 304.
 */
function answerList(request: ServiceRequest, ledger: Ledger, now: number): ServiceResponse {
  const list = ledger.served(now)
  const headers = { ETag: list.etag, 'Cache-Control': 'no-store' }
  if (request.headers['if-none-match'] === list.etag) {
    return { status: 304, headers, body: null }
  }
  return { status: 200, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' }, body: Buffer.from(list.body) }
}

/**
 * The routes every caller with a key uses: the list, the reasons, and the report of offences.
 *
 * @param options - The ledger, the policy, the reasons, the identity step, the report limit and the clock.
 * @returns The routes, by name.
 */
export function consumerRoutes(options: ConsumerRouteOptions): Readonly<Record<string, Route>> {
  const { ledger, policy, catalog, callers, now } = options
  return {
    list: route(
      'GET',
      '/v1/exclusions',
      guard(chain(callers, requireRole('exclusions:read')), (request) => answerList(request, ledger, now()))
    ),
    reasons: route(
      'GET',
      '/v1/reasons',
      guard(callers, () => jsonResponse(200, { schema: 1, reasons: catalog.reasons }, { 'Cache-Control': 'no-store' }))
    ),
    report: route(
      'POST',
      '/v1/offences',
      guard(chain(callers, requireRole('offences:report'), options.reportLimit), async (request, context) => {
        const offences = readOffences(await request.body.json(MOST_BODY_BYTES), context.principal.subject)
        const outcomes: OffenceOutcome[] = []
        for (const offence of offences) {
          outcomes.push(await policy.offence(offence))
        }
        const tally = outcomes.reduce<Record<string, number>>(
          (counts, outcome) => ({ ...counts, [outcome]: (counts[outcome] ?? 0) + 1 }),
          {}
        )
        context.annotate('offences', offences.length)
        context.annotate('excluded', (tally['excluded'] ?? 0) + (tally['extended'] ?? 0))
        return jsonResponse(200, { received: offences.length, outcomes: tally }, { 'Cache-Control': 'no-store' })
      })
    ),
  }
}
