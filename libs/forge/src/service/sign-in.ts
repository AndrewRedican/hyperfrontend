/* lint-disable workspace/lib-require-jsdoc-example */
import type { Handler, Route } from '@hyperfrontend/server'
import type { Authenticator, RolesRefresh, SessionRoutes, Sessions } from '@hyperfrontend/server/identity'
import type { ForgeLimits } from './limits'
import type { RegistryCollections } from './registry/documents'
import type { ForgeRuntime } from './runtime'
import type { ForgeProvider } from './settings'
import type { Frame } from './web/html'
import { freeze, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { guard, route } from '@hyperfrontend/server'
import { createIdentityProvider, createSessions, sessionCookie, sessionRoutes } from '@hyperfrontend/server/identity'
import { tenantTextStore } from '@hyperfrontend/server/store'
import { requireLease } from './instance'
import { isListedIssuer } from './registry/access'
import { admitFor } from './registry/profiles'
import { isLoopbackHttp, parsedUrl } from './text'
import { escapeHtml, htmlResponse, layout } from './web/html'
import { preferencesOf } from './web/prefs'

/** The sign-in of an instance: its sessions, the authenticator that reads them, and its routes. */
export interface SignIn {
  /** The one set of sessions every provider issues into. */
  readonly sessions: Sessions
  /** The session cookie's authenticator, whose rotation ends a session of a provider no longer listed. */
  readonly cookie: Authenticator
  /** The chooser, each provider's sign-in and callback, and the one sign-out. */
  readonly routes: Readonly<Record<string, Route>>
}

/**
 * Builds the sign-in: one set of sessions, a relying party per provider with its own routes and flow cookie, a chooser and one sign-out.
 * Each provider's sign-in route alone is counted by the sign-in limit, and its callback, which writes a profile, needs the lease.
 *
 * @param runtime - The running instance.
 * @param collections - The registry's collections.
 * @param limits - The rate limits.
 * @param frame - What every page of the instance has in common.
 * @returns The sessions, their authenticator and the routes.
 */
export function createSignIn(runtime: ForgeRuntime, collections: RegistryCollections, limits: ForgeLimits, frame: Frame): SignIn {
  const { settings, values, tenant, stores } = runtime
  const origin = values.http.FORGE_ORIGIN
  const insecure = isLoopbackHttp(parsedUrl(origin) as URL)
  const store = tenantTextStore(stores.keyValue, tenant)
  const deps = runtime.options.identity ?? {}
  const keys = values.session.FORGE_SESSION_KEYS
  const sessions = createSessions(
    {
      keys,
      store,
      storePrefix: 'session',
      idleMs: values.session.FORGE_SESSION_IDLE,
      absoluteMs: values.session.FORGE_SESSION_LIFETIME,
      insecure,
    },
    deps
  )
  const listedIssuer: RolesRefresh = (session) => (isListedIssuer(settings, session.issuer) ? [] : null)
  const callsByProvider = settings.signIn.map((provider) => {
    const secret = provider.variable === undefined ? undefined : values.providers[provider.variable]
    const relyingParty = createIdentityProvider(
      {
        issuer: provider.issuer,
        clientId: provider.clientId,
        ...(secret === undefined ? {} : { clientSecret: secret }),
        redirectUri: `${origin}/-/auth/${provider.name}/callback`,
        scopes: provider.scopes,
        keys,
        store,
        storePrefix: `flow-${provider.name}`,
        cookieName: `sign-in-${provider.name}`,
        insecure,
      },
      deps
    )
    const routes = sessionRoutes({
      provider: relyingParty,
      sessions,
      origins: [origin],
      admit: admitFor({ collections, tenant, settings, limits: runtime.limits, audit: stores.audit, now: runtime.now, provider }),
      paths: { signIn: `/-/auth/${provider.name}/sign-in`, callback: `/-/auth/${provider.name}/callback`, signOut: '/-/auth/sign-out' },
      afterSignOut: '/',
    })
    return [provider.name, routes] as const
  })
  const wrapped = (row: Route, step: Parameters<typeof guard>[0]): Route =>
    route(row.method, row.pattern, guard(step, row.handler as Handler))
  const chooser: Handler = (request) => {
    const back = request.query.get('return_to')
    const query = back === null ? '' : `?return_to=${encodeURIComponent(back)}`
    if (settings.signIn.length === 1)
      return {
        status: 303,
        headers: { Location: `/-/auth/${(settings.signIn[0] as ForgeProvider).name}/sign-in${query}`, 'Cache-Control': 'no-store' },
        body: null,
      }
    const items = settings.signIn
      .map(
        (provider) =>
          `<li class="row"><a class="name" href="/-/auth/${provider.name}/sign-in${escapeHtml(query)}"><span>${escapeHtml(provider.label)}</span></a></li>`
      )
      .join('')
    return htmlResponse(
      200,
      layout(frame, {
        title: 'Sign in',
        body: `<div class="intro"><h1>Sign in</h1></div><ul class="rows">${items}</ul>`,
        look: preferencesOf(request).look,
        caller: null,
        here: request.url,
      }),
      'private',
      { 'X-Robots-Tag': 'noindex' }
    )
  }
  return freeze({
    sessions,
    cookie: sessionCookie(sessions, { refresh: listedIssuer }),
    routes: freeze({
      'auth.choose': route('GET', '/-/auth/sign-in', chooser),
      ...fromEntries(
        callsByProvider.flatMap(([name, routes]) => [
          [`auth.${name}.sign-in`, wrapped(routes.signIn, limits.signIn)],
          [`auth.${name}.callback`, wrapped(routes.callback, requireLease(runtime.lease))],
        ])
      ),
      'auth.sign-out': (callsByProvider[0] as readonly [string, SessionRoutes])[1].signOut,
    }),
  })
}
