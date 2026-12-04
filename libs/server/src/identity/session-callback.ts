import type { BaseContext, Handler, ServiceRequest, ServiceResponse } from '../service/contract'
import type { IdentityProvider, IssuedSession, Sessions } from './types'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { setHeader } from '../service/headers'
import { httpError, isHttpError, renderFailure } from '../service/http-error'
import { returnPath } from './flow'
import { lookup } from './lookups'
import { unstoredHeaders } from './step-cookies'

/** Who a signed-in person is to this service. */
export interface AdmittedCaller {
  /** The caller's stable id at the provider: 1 to 255 visible ASCII characters. */
  readonly subject: string
  /** The tenant the caller acts in: 1 to 128 visible ASCII characters. */
  readonly tenant: string
  /** Names the service's own checks read: at most 64, each 1 to 64 visible ASCII characters. */
  readonly roles: readonly string[]
}

/**
 * Turns the verified claims of an id token into who the person is to this service, or `null` to refuse the sign-in. The claims are deeply frozen.
 * It is also where a directory is made to fit the bounds of a caller: a group named `Domain Users` holds a space and a person in 80 groups has too many roles,
 * and either fails the check of a caller, which is 500 `principal-invalid` and not a refusal. A function that reads a directory's groups therefore filters and cuts them.
 * The roles also have to fit the cookie: a session whose cookie line would pass 4096 bytes is 500 `session-too-large` at sign-in.
 */
export type Admit = (
  claims: Readonly<Record<string, unknown>>,
  context: BaseContext
) => AdmittedCaller | null | Promise<AdmittedCaller | null>

/** What the callback route is built from. */
export interface CallbackSetup {
  /** The provider whose answer the route receives. */
  readonly provider: IdentityProvider
  /** The sessions a completed sign-in is issued in. */
  readonly sessions: Sessions
  /** The service's own say on who may sign in. */
  readonly admit: Admit
}

/**
 * Builds an answer a session route makes itself: nothing may store it, it sends no referrer on, and it has no body.
 *
 * @param status - The response status.
 * @param headers - The headers that say where the browser goes next.
 * @param cookies - Complete `Set-Cookie` lines, in the order they are sent.
 * @returns The response, with `Cache-Control: no-store` under one spelling and `Referrer-Policy: no-referrer`.
 *
 * @example Sending a browser on after sign-out
 * ```typescript
 * routeAnswer(303, { Location: '/' }, sessions.clear())
 * // { status: 303, headers: { Location: '/', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' }, cookies: [the clearing line], body: null }
 * ```
 */
export function routeAnswer(status: number, headers: Readonly<Record<string, string>>, cookies: readonly string[]): ServiceResponse {
  return { status, headers: unstoredHeaders({ ...headers, 'Referrer-Policy': 'no-referrer' }), cookies: [...cookies], body: null }
}

/**
 * Refuses a `HEAD` request to a route that starts or finishes a sign-in. The router hands a `GET` route its `HEAD` requests,
 * and a sign-in that a probe or a link preview can start or spend with a `HEAD` is one nobody asked for.
 *
 * @param request - The request the route received.
 * @throws {HttpError} 405 `method-not-allowed` with `Allow: GET`, for a `HEAD` request.
 *
 * @example Answering a link preview's HEAD without beginning a flow
 * ```typescript
 * refuseHead(request) // throws for HEAD, returns for GET
 * ```
 */
export function refuseHead(request: ServiceRequest): void {
  if (request.method === 'HEAD') {
    throw httpError(405, 'method-not-allowed', { Allow: 'GET' })
  }
}

/**
 * Reads what an admission returned: `null`, or an object whose three members have their types. What the members hold is judged when the session is issued.
 *
 * @param value - What the service's function gave.
 * @returns `null`, the three members, or `undefined` for anything else, a member that throws while it is read included.
 */
function readAdmitted(value: unknown): AdmittedCaller | null | undefined {
  if (value === null) {
    return null
  }
  try {
    const { subject, tenant, roles } = value as Record<string, unknown>
    return typeof subject === 'string' && typeof tenant === 'string' && isArray(roles)
      ? { subject, tenant, roles: roles as readonly string[] }
      : undefined
  } catch {
    // why: a value that cannot be read has no shape, and its error is not the caller's to read
    return undefined
  }
}

/**
 * Builds the handler of the callback route, where a provider sends a browser back. It finishes the sign-in through the provider, asks the service who the person is,
 * and issues a session that is always new: nothing of a session the browser already held is adopted. Its answer clears the flow cookie and then sets the session cookie.
 * For a `Lax` session cookie it answers 303 to the place sealed in the flow. For a `Strict` one it answers 200 with `Refresh: 0; url=<the place>`, `Content-Type: text/html; charset=utf-8`
 * and an empty body: the callback is reached by a navigation another site began, a browser counts every redirect of that navigation as cross-site, and a `Strict` cookie set on a redirect
 * would not be sent with the request the redirect causes. A page that asks the browser to move on starts a navigation of the service's own, which carries the cookie.
 * The place is a header's value and never part of a body. An admission of `null` is a returned 403 `sign-in-not-admitted` that still clears the flow cookie.
 * A failure of the provider, of the admission or of the session is thrown on and rendered like any failure. One of the admission or of the session comes after the provider's answer was spent,
 * so it carries the line that clears the flow cookie as its `Set-Cookie` header, as the provider's own late failures do. A `HEAD` request is refused 405.
 *
 * @param setup - The provider, the sessions and the admission.
 * @returns What the callback route answers with: the redirect or the refreshing page of a completed sign-in, or the 403 of one the service did not admit.
 *
 * @example Finishing a sign-in on a route of the service's own
 * ```typescript
 * import { route } from '@hyperfrontend/server'
 *
 * const callback = route(
 *   'GET',
 *   '/auth/callback',
 *   callbackHandler({ provider, sessions, admit: (claims) => ({ subject: String(claims['sub']), tenant: 'acme', roles: [] }) })
 * )
 * ```
 */
export function callbackHandler(setup: CallbackSetup): Handler {
  const { provider, sessions, admit } = setup
  return async (request, context) => {
    refuseHead(request)
    const completed = await provider.complete(request, context)
    let issued: IssuedSession | null
    try {
      const admitted = await lookup('admission-failed', context, () => admit(completed.claims, context), readAdmitted)
      issued = admitted === null ? null : await sessions.issue({ issuer: provider.issuer, ...admitted }, context)
    } catch (error) {
      const [cleared] = completed.cookies
      // why: the provider's answer is spent by now, so a failure from here on clears the flow cookie as a refused sign-in does
      throw isHttpError(error) && cleared !== undefined
        ? httpError(error.status, error.code, setHeader(error.headers, 'Set-Cookie', cleared))
        : error
    }
    if (issued === null) {
      context.annotate('failure', 'sign-in-not-admitted')
      return { ...renderFailure(httpError(403, 'sign-in-not-admitted')), cookies: [...completed.cookies] }
    }
    const cookies = [...completed.cookies, ...issued.cookies]
    // why: the place is the provider's own reading of the flow, and a provider of another making is held to the same rule as the built one
    const returnTo = returnPath(completed.returnTo)
    return sessions.sameSite === 'strict'
      ? routeAnswer(200, { Refresh: `0; url=${returnTo}`, 'Content-Type': 'text/html; charset=utf-8' }, cookies)
      : routeAnswer(303, { Location: returnTo }, cookies)
  }
}
