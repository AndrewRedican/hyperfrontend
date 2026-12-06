import type { HandClock } from '../../service/__test-utils__/hand-clock'
import type { ServiceRequest, ServiceResponse } from '../../service/contract'
import type { Admit } from '../session-callback'
import type { SessionRoutes, SessionRoutesOptions } from '../session-routes'
import type { Begun, ProviderBench, ProviderBenchOptions } from './provider-bench'
import type { SessionBench, SessionBenchOptions } from './sessions'
import type { AnyStep, Driven } from './steps'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { handClock } from '../../service/__test-utils__/hand-clock'
import { router } from '../../service/router'
import { sessionRoutes } from '../session-routes'
import { providerBench } from './provider-bench'
import { requestFor } from './requests'
import { cookiePair, sessionBench } from './sessions'
import { drive } from './steps'

/** How a bench of the session routes differs from a sound one. */
export interface RoutesBenchOptions {
  /** How the provider and the relying party differ from the sound ones. */
  readonly provider?: ProviderBenchOptions
  /** Options of the sessions; `store: true` makes them revocable. */
  readonly sessions?: SessionBenchOptions
  /** Options of the routes that replace the sound ones. */
  readonly routes?: Partial<SessionRoutesOptions>
}

/** The three session routes in a router's table, over a scripted provider and sessions on one hand clock. */
export interface RoutesBench {
  /** The clock every part reads. */
  readonly clock: HandClock
  /** The relying party and its scripted provider. */
  readonly idp: ProviderBench
  /** The sessions and their store. */
  readonly signedIn: SessionBench
  /** The routes under test. */
  readonly auth: SessionRoutes
  /** Every call of the admission the bench was built with, as `[claims, context]`. */
  readonly admissions: unknown[][]
  /** Sends a request through the kernel's boundary and a router that holds the three routes. */
  send(request: ServiceRequest): Promise<Driven>
  /** Sends `GET /auth/sign-in` as a link on a page of the service does, with `Sec-Fetch-Site: same-origin`, and reads the sign-in it began off the answer. */
  begin(returnTo?: string): Promise<Begun>
  /** Begins a sign-in and sends the provider's answer to the callback. */
  signIn(returnTo?: string, query?: Readonly<Record<string, string | readonly string[] | null>>): Promise<Driven>
}

/** The origin the bench's service is served from. */
export const ORIGIN = 'https://app.example'

/** The line that clears the session cookie of sessions built with the defaults. */
export const SESSION_CLEARED = '__Host-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'

/**
 * Reads the sign-in a `302` of the sign-in route began: where the browser was sent and the flow cookie it was handed.
 *
 * @param response - The answer of the sign-in route.
 * @returns The sign-in as a browser and the provider hold it.
 *
 * @example Sending the provider's answer to the callback
 * ```typescript
 * const begun = begunFrom((await bench.send(requestFor('GET', '/auth/sign-in'))).response)
 * await bench.send(bench.idp.answer(begun))
 * ```
 */
export function begunFrom(response: ServiceResponse): Begun {
  const url = createURL(response.headers['Location'] as string)
  const line = (response.cookies ?? [])[0] as string
  return {
    url,
    line,
    cookie: cookiePair(line),
    state: url.searchParams.get('state') as string,
    nonce: url.searchParams.get('nonce') as string,
  }
}

/**
 * Builds the three session routes over a scripted provider and real sessions, with an admission that takes the id token's `sub` as the subject
 * and its `groups` as the roles, in the tenant `acme`.
 *
 * @param options - How the bench differs from the sound one.
 * @returns The routes in a router's table, with the relying party, the sessions and the clock behind them.
 *
 * @example Signing in with a Strict session cookie
 * ```typescript
 * const { response } = await routesBench({ sessions: { sameSite: 'strict' } }).signIn('/admin')
 * response.headers['Refresh'] // '0; url=/admin'
 * ```
 */
export function routesBench(options: RoutesBenchOptions = {}): RoutesBench {
  const clock = handClock()
  const idp = providerBench({ ...options.provider, clock })
  const signedIn = sessionBench(options.sessions, clock)
  const admissions: unknown[][] = []
  const admit: Admit = (claims, context) => {
    admissions.push([claims, context])
    return { subject: claims['sub'] as string, tenant: 'acme', roles: (claims['groups'] ?? []) as string[] }
  }
  const auth = sessionRoutes({ provider: idp.provider, sessions: signedIn.sessions, origins: [ORIGIN], admit, ...options.routes })
  const table = router({ 'auth.sign-in': auth.signIn, 'auth.callback': auth.callback, 'auth.sign-out': auth.signOut }) as AnyStep
  const send = (request: ServiceRequest): Promise<Driven> => drive([table], request)
  const begin = async (returnTo?: string): Promise<Begun> =>
    begunFrom(
      (
        await send(
          requestFor('GET', `/auth/sign-in${returnTo === undefined ? '' : `?return_to=${encodeURIComponent(returnTo)}`}`, {
            'sec-fetch-site': 'same-origin',
          })
        )
      ).response
    )
  return {
    clock,
    idp,
    signedIn,
    auth,
    admissions,
    send,
    begin,
    signIn: async (returnTo?: string, query: Readonly<Record<string, string | readonly string[] | null>> = {}) =>
      send(idp.answer(await begin(returnTo), query)),
  }
}
