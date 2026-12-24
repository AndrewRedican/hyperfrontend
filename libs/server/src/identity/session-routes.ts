import type { Handler } from '../service/contract'
import type { Route } from '../service/router'
import type { Admit } from './session-callback'
import type { IdentityProvider, Sessions } from './types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { httpError } from '../service/http-error'
import { checkOptions, unknownOptionProblems } from '../service/option-checks'
import { isStaticPattern } from '../service/route-pattern'
import { route } from '../service/router'
import { isReturnPath, originListProblems } from './options'
import { isToken } from './principal'
import { callbackHandler, refuseHead, routeAnswer } from './session-callback'

/** Where the three session routes live. */
export interface SessionRoutePaths {
  /** `/auth/sign-in` when omitted. */
  readonly signIn?: string
  /** `/auth/callback` when omitted. The provider's `redirectUri` is the public URL of this route. */
  readonly callback?: string
  /** `/auth/sign-out` when omitted. */
  readonly signOut?: string
}

/** What the three session routes are built from. */
export interface SessionRoutesOptions {
  /** The provider people sign in at. */
  readonly provider: IdentityProvider
  /** The sessions a completed sign-in is issued in. */
  readonly sessions: Sessions
  /** The origins a sign-out may come from: the service's own, as a browser serialises it. */
  readonly origins: readonly string[]
  /** The service's own say on who may sign in, and as whom. */
  readonly admit: Admit
  /** Where the routes live; the three defaults when omitted. */
  readonly paths?: SessionRoutePaths
  /** Where a sign-out sends the browser: a path on this origin, `/` when omitted. */
  readonly afterSignOut?: string
}

/** The three routes of a cookie sign-in, to put under names of the service's own in a router's table. */
export interface SessionRoutes {
  /** `GET`: begins a sign-in and sends the browser to the provider. */
  readonly signIn: Route
  /** `GET`: receives the provider's answer and issues the session. */
  readonly callback: Route
  /** `POST`: ends the session. */
  readonly signOut: Route
}

// note: The three paths in the order their problems are listed, each with its default.
const DEFAULT_PATHS: readonly (readonly [name: keyof SessionRoutePaths, path: string])[] = /*#__PURE__*/ freeze([
  ['signIn', '/auth/sign-in'],
  ['callback', '/auth/callback'],
  ['signOut', '/auth/sign-out'],
])

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['provider', 'sessions', 'origins', 'admit', 'paths', 'afterSignOut'])

// note: The five methods of sessions, in the order their problems are listed.
const SESSIONS_METHODS: readonly string[] = /*#__PURE__*/ freeze(['read', 'issue', 'rotate', 'clear', 'revoke'])

// note: The most characters of an issuer, which is the bound of a principal's issuer.
const LONGEST_ISSUER = 255

// note: What a browser sends as `Sec-Fetch-Site` with a request a page of this origin made, and with one a person began in the browser itself: a typed address, a bookmark.
const OWN_NAVIGATION: readonly string[] = /*#__PURE__*/ freeze(['same-origin', 'none'])

/**
 * Reads a value as a record of members, so that a check can ask for each without first asking what the value is.
 *
 * @param value - What an option was given as.
 * @returns The value when it is an object, else an empty record.
 */
function membersOf(value: unknown): Record<string, unknown> {
  return (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
}

/**
 * Chooses the three paths: each as given, or its default.
 *
 * @param paths - What the `paths` option was given as.
 * @returns The sign-in, callback and sign-out paths, in that order, as given.
 */
function chosenPaths(paths: unknown): unknown[] {
  const given = membersOf(paths)
  return DEFAULT_PATHS.map(([name, path]) => (given[name] === undefined ? path : given[name]))
}

/**
 * Lists what is wrong with the paths of the routes.
 *
 * @param paths - What the `paths` option was given as.
 * @returns One line for a value that is no object, else one per path that is no static pattern, else one when two of the three are the same, then one per member that is no path.
 */
function pathProblems(paths: unknown): string[] {
  if (paths !== undefined && (typeof paths !== 'object' || paths === null)) {
    return ['"paths" must be an object.']
  }
  const chosen = chosenPaths(paths)
  const faulty = DEFAULT_PATHS.filter((_, index) => !isStaticPattern(chosen[index])).map(
    ([name, path]) => `"paths.${name}" must be a static path such as "${path}".`
  )
  return [
    ...(faulty.length > 0 || createSet(chosen).size === chosen.length ? faulty : ['"paths" must name three different paths.']),
    ...unknownOptionProblems(
      membersOf(paths),
      DEFAULT_PATHS.map(([name]) => name),
      'paths'
    ),
  ]
}

/**
 * Lists what is wrong with the options of the session routes, in the order their documentation states them.
 *
 * @param given - The options as given, already known to be an object.
 * @returns One line per problem: the provider, the sessions, the origins, the admission, the paths, the place after sign-out.
 */
function routesProblems(given: Readonly<Record<string, unknown>>): string[] {
  const provider = membersOf(given['provider'])
  const sessions = membersOf(given['sessions'])
  return [
    ...(isToken(provider['issuer'], LONGEST_ISSUER) ? [] : [`"provider.issuer" must be 1 to ${LONGEST_ISSUER} visible ASCII characters.`]),
    ...['begin', 'complete'].filter((name) => typeof provider[name] !== 'function').map((name) => `"provider.${name}" must be a function.`),
    ...(typeof sessions['cookieName'] === 'string' && sessions['cookieName'] !== ''
      ? []
      : ['"sessions.cookieName" must be a cookie name.']),
    ...(sessions['sameSite'] === 'lax' || sessions['sameSite'] === 'strict' ? [] : ['"sessions.sameSite" must be "lax" or "strict".']),
    ...(typeof sessions['revocable'] === 'boolean' ? [] : ['"sessions.revocable" must be a boolean.']),
    ...SESSIONS_METHODS.filter((name) => typeof sessions[name] !== 'function').map((name) => `"sessions.${name}" must be a function.`),
    ...originListProblems('origins', given['origins']),
    ...(typeof given['admit'] === 'function' ? [] : ['"admit" must be a function.']),
    ...pathProblems(given['paths']),
    ...(given['afterSignOut'] === undefined || isReturnPath(given['afterSignOut'])
      ? []
      : [
          '"afterSignOut" must be a path on this origin: 1 to 1024 visible ASCII characters that start with one "/" and hold no backslash.',
        ]),
  ]
}

/**
 * Builds the three routes of a cookie sign-in at one provider, ready-made because their order is easy to get wrong.
 * `signIn` (`GET /auth/sign-in`) reads the first `return_to` of the query, begins a flow and answers 302 to the provider with the flow cookie.
 * With a `Strict` session cookie it honours `return_to` only for a request whose `Sec-Fetch-Site` header is exactly `same-origin` or `none`: a link on a page of this origin, an address a person typed, a bookmark.
 * Under any other value, `same-site` included, a header sent twice or no header at all, which is what a browser without fetch metadata and a client that is no browser send, the sign-in ends on `/`:
 * the callback's page starts a navigation of the service's own, so a link on another site would otherwise bring a person to a path of its choosing with the `Strict` cookie attached.
 * A `Lax` cookie travels with such a link anyway, so with one `return_to` is read from every request.
 * `callback` (`GET /auth/callback`) finishes the flow, asks `admit` who the person is to this service, issues a session that is always new and sends the browser to the place sealed in the flow:
 * with a 303 for a `Lax` session cookie, and with a 200 that carries a `Refresh` header for a `Strict` one, which a redirect would not deliver. `admit` answering `null` is a 403.
 * `signOut` (`POST /auth/sign-out`) checks `Origin` against the listed origins on every request, whoever is or is not signed in, before it sets anything:
 * another site can post a form that arrives without the session cookie, and an answer that cleared the cookie would sign the visitor out all the same.
 * It then revokes the session when sessions are revocable, and answers 303 to `afterSignOut` with the cookie cleared; a store that cannot be reached is a 503 that keeps the cookie, so a retry can still name the session.
 * Every answer a route builds itself carries `Cache-Control: no-store` and `Referrer-Policy: no-referrer` and has no body; a failure is rendered like any failure of the service.
 * A `HEAD` request to `signIn` or `callback` is refused 405 with `Allow: GET`. The page that holds the sign-out form must not be served with `Referrer-Policy: no-referrer`,
 * under which a browser sends `Origin: null` with a form submission, same-origin included, and the route answers 403; a request made by script is not affected.
 * The provider's `redirectUri` is the public URL of the callback route. For a second provider, call it again with paths and a flow cookie name of its own.
 *
 * @param options - The provider, the sessions, the origins a sign-out may come from, the admission, and optionally the paths and the place after sign-out.
 * @returns The three frozen routes, for a router's table.
 * @throws {TypeError} `Invalid sessionRoutes options:` and one line per problem, a member that is no option among them, in `paths` as well.
 *
 * @example Signing people in and gating a route by role
 * ```typescript
 * import { chain, guard, jsonResponse, route, router } from '@hyperfrontend/server'
 * import { createIdentityProvider, createSessions, requireIdentity, requireRole, sessionCookie, sessionRoutes } from '@hyperfrontend/server/identity'
 *
 * const provider = createIdentityProvider({ issuer, clientId: 'reports', clientSecret, redirectUri: 'https://app.example/auth/callback', keys })
 * const sessions = createSessions({ keys })
 * const auth = sessionRoutes({
 *   provider,
 *   sessions,
 *   origins: ['https://app.example'],
 *   admit: (claims) => {
 *     if (typeof claims['sub'] !== 'string') return null
 *     const groups = Array.isArray(claims['groups']) ? claims['groups'] : []
 *     return { subject: claims['sub'], tenant: 'acme', roles: groups.includes('report-admins') ? ['admin'] : [] }
 *   },
 * })
 * const callers = requireIdentity([sessionCookie(sessions, { refresh: 'keep' })], { challenge: null })
 * const admins = chain(callers.step, requireRole('admin'))
 * const table = router({
 *   'auth.sign-in': auth.signIn,
 *   'auth.callback': auth.callback,
 *   'auth.sign-out': auth.signOut,
 *   admin: route('GET', '/admin', guard(admins, (_request, { principal }) => jsonResponse(200, { subject: principal.subject }))),
 * })
 * ```
 */
export function sessionRoutes(options: SessionRoutesOptions): SessionRoutes {
  checkOptions('sessionRoutes', options, OPTIONS, routesProblems)
  const { provider, sessions, admit } = options
  const origins: readonly string[] = freeze([...options.origins])
  const [signInPath, callbackPath, signOutPath] = chosenPaths(options.paths) as string[]
  const afterSignOut = options.afterSignOut ?? '/'
  const signIn: Handler = async (request, context) => {
    refuseHead(request)
    // why: the callback's page moves the browser on with a Strict cookie attached, so the place is only taken from a request this origin or the person began
    const asked =
      sessions.sameSite === 'strict' && !OWN_NAVIGATION.includes(request.headers['sec-fetch-site'] as string)
        ? null
        : request.query.get('return_to')
    const begun = await provider.begin({ returnTo: asked ?? undefined }, context)
    return routeAnswer(302, { Location: begun.url }, begun.cookies)
  }
  const signOut: Handler = async (request, context) => {
    // why: before anything is read or set, since a request another site made arrives without the cookie and must still clear nothing
    if (!origins.includes(request.headers.origin as string)) {
      throw httpError(403, 'origin-not-allowed')
    }
    const reading = await sessions.read(request, context)
    if (reading.state === 'valid' && sessions.revocable) {
      await sessions.revoke({ id: reading.session.id }, context)
    }
    return routeAnswer(303, { Location: afterSignOut }, sessions.clear())
  }
  return freeze({
    signIn: route('GET', signInPath as string, signIn),
    callback: route('GET', callbackPath as string, callbackHandler({ provider, sessions, admit })),
    signOut: route('POST', signOutPath as string, signOut),
  })
}
