import type { Route, ServiceRequest, Step } from '@hyperfrontend/server'
import type { Identified } from '@hyperfrontend/server/identity'
import type { LineQuery, LineStore } from '@hyperfrontend/server/store'
import { chain, guard, httpError, jsonResponse, route } from '@hyperfrontend/server'
import { requireRole } from '@hyperfrontend/server/identity'

/** What the operator's routes work with. */
export interface OperatorRouteOptions {
  /** The lines. */
  readonly lines: LineStore
  /** Who is calling: the identity step of every route. */
  readonly callers: Step<object, Identified>
}

/** The most lines one query answers. Each is at most 8,192 characters, so an answer stays within what a small process can hold. */
export const MOST_QUERIED = 2000

// note: How many lines a query without a limit answers.
const USUAL_QUERIED = 200

// note: The longest text a query may look for.
const MOST_CONTAINS = 200

// note: A whole number as a query writes it: digits alone, few enough that every one is a time a date can hold.
const DIGITS = /^[0-9]{1,15}$/

// note: A writer's name, the rule of a service key's name.
const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/

/**
 * Lets through only a caller on the machine itself. The operator's command runs beside the service, through the platform's shell, so nothing
 * else on the private network reads a line, not even with the operator's key.
 *
 * @param _request - The request, which says nothing here: the socket's peer is what counts.
 * @param context - The exchange, whose client address is read. No forwarded entry is believed, so it is the peer's.
 * @param next - The rest of the route.
 * @returns What the rest answers.
 * @throws {HttpError} 403 `loopback-only` for a caller from anywhere else.
 */
export const loopbackOnly: Step = async (_request, context, next) => {
  const { address } = context.client
  // how: a listener on `::` sees an IPv4 caller under its mapped IPv6 address
  if (address !== '::1' && !address.replace('::ffff:', '').startsWith('127.')) {
    throw httpError(403, 'loopback-only')
  }
  return next()
}

/**
 * Reads a whole number of the query string.
 *
 * @param request - The request, whose query string is read.
 * @param name - Which parameter holds it.
 * @returns The number, or `undefined` when the query does not name it.
 * @throws {HttpError} 400 `query-invalid` for text that is no whole number.
 */
function numberOf(request: ServiceRequest, name: string): number | undefined {
  const text = request.query.get(name)
  if (text === null) return undefined
  if (!DIGITS.test(text)) throw httpError(400, 'query-invalid')
  return Number(text)
}

/**
 * Reads what the operator asks for: `since` and `until` in milliseconds since the epoch, `service`, `contains`, and `limit`, each optional.
 *
 * @param request - The request, whose query string is read.
 * @returns The query of the store, with the newest 200 lines as its limit when none is named.
 * @throws {HttpError} 400 `query-invalid` for a number or a name that does not read, a limit outside 1 to 2,000, or a text of more than 200 characters.
 */
export function readQuery(request: ServiceRequest): LineQuery {
  const since = numberOf(request, 'since')
  const until = numberOf(request, 'until')
  const limit = numberOf(request, 'limit') ?? USUAL_QUERIED
  const source = request.query.get('service')
  const contains = request.query.get('contains')
  if (
    limit < 1 ||
    limit > MOST_QUERIED ||
    (source !== null && !NAME.test(source)) ||
    (contains !== null && contains.length > MOST_CONTAINS)
  ) {
    throw httpError(400, 'query-invalid')
  }
  return {
    limit,
    ...(since === undefined ? {} : { since }),
    ...(until === undefined ? {} : { until }),
    ...(source === null ? {} : { source }),
    ...(contains === null ? {} : { contains }),
  }
}

/**
 * The operator's routes, answered on the machine itself alone: the lines that match, oldest first, and what is held of each writer.
 *
 * @param options - The store and the identity step.
 * @returns The routes, by name.
 */
export function operatorRoutes(options: OperatorRouteOptions): Readonly<Record<string, Route>> {
  const { lines } = options
  const operator = chain(loopbackOnly, options.callers, requireRole('lines:read'))
  return {
    query: route(
      'GET',
      '/v1/lines',
      guard(operator, async (request) =>
        jsonResponse(200, { schema: 1, lines: await lines.query(readQuery(request)) }, { 'Cache-Control': 'no-store' })
      )
    ),
    sources: route(
      'GET',
      '/v1/sources',
      guard(operator, async () => jsonResponse(200, { schema: 1, sources: await lines.sources() }, { 'Cache-Control': 'no-store' }))
    ),
  }
}
