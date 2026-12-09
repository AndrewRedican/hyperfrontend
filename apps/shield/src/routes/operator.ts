import type { Route, ServiceRequest, Step } from '@hyperfrontend/server'
import type { Identified } from '@hyperfrontend/server/identity'
import type { ReasonCatalog, ReasonKind } from '@hyperfrontend/server/shield'
import type { AuditLog } from '@hyperfrontend/server/store'
import type { Policy } from '../policy'
import type { Ledger } from '../state/ledger'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { chain, guard, httpError, jsonResponse, route } from '@hyperfrontend/server'
import { actor, requireRole } from '@hyperfrontend/server/identity'
import { describeExclusion, isPublicAddress, LONGEST_WINDOW_MS, parseRange } from '@hyperfrontend/server/shield'

/** What the operator's routes work with. */
export interface OperatorRouteOptions {
  /** The exclusions and allowances. */
  readonly ledger: Ledger
  /** The decisions. */
  readonly policy: Policy
  /** The reasons. */
  readonly catalog: ReasonCatalog
  /** The record of every decision. */
  readonly audit: AuditLog
  /** The tenant the records are kept under. */
  readonly tenant: string
  /** Who is calling: the identity step of every route. */
  readonly callers: Step<object, Identified>
}

/** An order as the operator sends it. */
interface OrderBody {
  /** The reason codes. */
  readonly codes?: unknown
  /** How long, in milliseconds, or `null` for indefinitely. */
  readonly forMs?: unknown
  /** A note. */
  readonly note?: unknown
}

// note: The widest range the operator may name: a /16 of IPv4, a /32 of IPv6. A wider one is a mistake more often than an intent.
const WIDEST_IPV4 = 16
const WIDEST_IPV6 = 32

// note: The most bytes of an order's body, and the most records of a history.
const MOST_BODY_BYTES = 4096
const HISTORY = 50

/**
 * Reads the range a path names, `/v1/exclusions/203.0.113.0/24`.
 *
 * @param request - The request, whose `network` and `prefix` are read.
 * @returns The canonical range.
 * @throws {HttpError} 400 `range-invalid` for a range that does not parse, is wider than a /16 or a /32, or is not public.
 */
export function rangeOfPath(request: ServiceRequest): string {
  const network = request.params['network'] as string
  const range = parseRange(`${network}/${request.params['prefix'] as string}`)
  if (range === null || range.prefix < (range.family === 4 ? WIDEST_IPV4 : WIDEST_IPV6) || !isPublicAddress(network)) {
    throw httpError(400, 'range-invalid')
  }
  return range.text
}

/** An order, read. */
export interface Order {
  /** The reason codes, each of a kind the route admits. */
  readonly codes: string[]
  /** How long, in milliseconds, `null` for indefinitely, or `undefined` for as long as the policy gives the codes. */
  readonly forMs: number | null | undefined
  /** The operator's note, or `null`. */
  readonly note: string | null
}

/**
 * Reads an order's body, a JSON object: every order carries one.
 *
 * @param request - The request, whose JSON body is read.
 * @param catalog - The reasons, for the kind of each code.
 * @param kinds - The kinds its codes must be of.
 * @param most - The most codes it may carry.
 * @returns The codes, the length and the note.
 * @throws {HttpError} 400 `order-invalid` for codes of another kind or none, a length out of range, or a note past 200 characters.
 */
export async function readOrder(
  request: ServiceRequest,
  catalog: ReasonCatalog,
  kinds: readonly ReasonKind[],
  most: number
): Promise<Order> {
  const body = (await request.body.json(MOST_BODY_BYTES)) as OrderBody | null
  const codes = body?.codes
  const forMs = body?.forMs
  const note = body?.note
  const valid =
    isArray(codes) &&
    codes.length >= 1 &&
    codes.length <= most &&
    codes.every((code) => typeof code === 'string' && kinds.includes(catalog.find(code)?.kind as ReasonKind)) &&
    (forMs === undefined ||
      forMs === null ||
      (isSafeInteger(forMs) && (forMs as number) >= 60000 && (forMs as number) <= LONGEST_WINDOW_MS)) &&
    (note === undefined || note === null || (typeof note === 'string' && note.length <= 200))
  if (!valid) {
    throw httpError(400, 'order-invalid')
  }
  return { codes: codes as string[], forMs: forMs as number | null | undefined, note: typeof note === 'string' ? note : null }
}

/**
 * The operator's routes: one range explained with its history, an exclusion ordered or lifted, an allowance granted or withdrawn, and the
 * record of every decision.
 *
 * @param options - The ledger, the policy, the reasons, the audit log and the identity step.
 * @returns The routes, by name.
 */
export function operatorRoutes(options: OperatorRouteOptions): Readonly<Record<string, Route>> {
  const { ledger, policy, catalog, audit, tenant } = options
  const operator = chain(options.callers, requireRole('exclusions:write'))
  const range = '/:network/:prefix'
  return {
    explain: route(
      'GET',
      `/v1/exclusions${range}`,
      guard(operator, async (request) => {
        const target = rangeOfPath(request)
        const exclusion = ledger.exclusion(target)
        const history = await audit.read(tenant, { target, limit: HISTORY })
        return jsonResponse(
          200,
          {
            exclusion,
            explanation: exclusion === null ? null : describeExclusion(exclusion, catalog),
            allowance: ledger.allowance(target),
            history: history.data,
          },
          { 'Cache-Control': 'no-store' }
        )
      })
    ),
    exclude: route(
      'PUT',
      `/v1/exclusions${range}`,
      guard(operator, async (request, context) => {
        const target = rangeOfPath(request)
        const order = await readOrder(request, catalog, ['exclude'], 8)
        const exclusion = await policy.exclude({ range: target, ...order }, actor(context.principal))
        return jsonResponse(200, { exclusion, explanation: describeExclusion(exclusion, catalog) }, { 'Cache-Control': 'no-store' })
      })
    ),
    lift: route(
      'DELETE',
      `/v1/exclusions${range}`,
      guard(operator, async (request, context) => {
        const order = await readOrder(request, catalog, ['lift'], 1)
        const lifted = await policy.lift({ range: rangeOfPath(request), codes: order.codes, note: order.note }, actor(context.principal))
        return jsonResponse(lifted ? 200 : 404, { lifted }, { 'Cache-Control': 'no-store' })
      })
    ),
    allowances: route(
      'GET',
      '/v1/allowances',
      guard(operator, () => jsonResponse(200, { allowances: ledger.allowances() }, { 'Cache-Control': 'no-store' }))
    ),
    allow: route(
      'PUT',
      `/v1/allowances${range}`,
      guard(operator, async (request, context) => {
        const order = await readOrder(request, catalog, ['allow'], 8)
        const allowance = await policy.allow(
          { range: rangeOfPath(request), codes: order.codes, note: order.note },
          actor(context.principal)
        )
        return jsonResponse(200, { allowance }, { 'Cache-Control': 'no-store' })
      })
    ),
    disallow: route(
      'DELETE',
      `/v1/allowances${range}`,
      guard(operator, async (request, context) => {
        const order = await readOrder(request, catalog, ['lift'], 1)
        const withdrawn = await policy.disallow(
          { range: rangeOfPath(request), codes: order.codes, note: order.note },
          actor(context.principal)
        )
        return jsonResponse(withdrawn ? 200 : 404, { withdrawn }, { 'Cache-Control': 'no-store' })
      })
    ),
    decisions: route(
      'GET',
      '/v1/decisions',
      guard(operator, async (request) => {
        const after = request.query.get('after')
        const page = await audit.read(tenant, { limit: HISTORY, ...(after === null ? {} : { after }) })
        return jsonResponse(
          200,
          { decisions: page.data, ...(page.after === undefined ? {} : { after: page.after }) },
          { 'Cache-Control': 'no-store' }
        )
      })
    ),
  }
}
