/**
 * The service the identity suite runs, as source text: a definition module and a main that calls the runner, the two
 * files a generated service has. It is written into a consumer that holds nothing but the packed package, so every name
 * it uses comes from one of the three packed entries it imports.
 *
 * It signs people in at one OpenID Connect provider, keeps them in a sealed cookie session, accepts the provider's
 * workload tokens as bearer tokens, and gates one route by role.
 *
 * @module identity-service
 */

/** The variables the service declares, which the machine running the suite may not hand to it. */
export const IDENTITY_VARIABLES: readonly string[] = [
  'PORT',
  'HOST',
  'ORIGIN',
  'OIDC_ISSUER',
  'OIDC_CLIENT_ID',
  'OIDC_CLIENT_SECRET',
  'SESSION_KEYS',
  'SESSION_SAME_SITE',
  'CI_AUDIENCE',
]

/** The definition module: the environment the service reads and how it starts. */
const DEFINITION = [
  "import { chain, defineService, guard, health, jsonResponse, route, router, startService } from '@hyperfrontend/server'",
  "import { asOrigin, asPort, asSecret, asText, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'",
  'import {',
  '  asIssuer,',
  '  asKeyRing,',
  '  bearerToken,',
  '  createIdentityProvider,',
  '  createSessions,',
  '  createTokenVerifier,',
  '  requireIdentity,',
  '  requireRole,',
  '  sessionCookie,',
  '  sessionRoutes,',
  "} from '@hyperfrontend/server/identity'",
  '',
  '// why: a directory sends group names a role cannot hold and more groups than a caller may have roles, so both are dropped here and not refused later',
  'const ROLE = /^[!-~]{1,64}$/',
  "const rolesOf = (groups) => (Array.isArray(groups) ? groups : []).filter((group) => typeof group === 'string' && ROLE.test(group)).slice(0, 64)",
  '',
  "const asSameSite = { expected: 'lax or strict', secret: false, read: (raw) => (raw === 'lax' || raw === 'strict' ? raw : undefined) }",
  '',
  'export const environment = defineEnvironment({',
  "  http: { PORT: optional(asPort({ allowZero: true }), 8080), HOST: optional(asText(), '127.0.0.1'), ORIGIN: required(asOrigin()) },",
  '  oidc: { OIDC_ISSUER: required(asIssuer()), OIDC_CLIENT_ID: required(asText()), OIDC_CLIENT_SECRET: required(asSecret()) },',
  "  sessions: { SESSION_KEYS: required(asKeyRing()), SESSION_SAME_SITE: optional(asSameSite, 'lax') },",
  '  workloads: { CI_AUDIENCE: required(asText()) },',
  '})',
  '',
  'export const service = defineService({',
  '  environment,',
  '  start: (values, context) => {',
  '    // why: a second of cooldown lets a suite see a key rotation without waiting out the default of half a minute',
  '    const cache = { cooldownMs: 1000 }',
  '    const provider = createIdentityProvider({',
  '      issuer: values.oidc.OIDC_ISSUER,',
  '      clientId: values.oidc.OIDC_CLIENT_ID,',
  '      clientSecret: values.oidc.OIDC_CLIENT_SECRET,',
  '      redirectUri: `${values.http.ORIGIN}/auth/callback`,',
  '      keys: values.sessions.SESSION_KEYS,',
  '      insecure: true,',
  '      documents: cache,',
  '    })',
  '    const sessions = createSessions({ keys: values.sessions.SESSION_KEYS, insecure: true, sameSite: values.sessions.SESSION_SAME_SITE })',
  '    const auth = sessionRoutes({',
  '      provider,',
  '      sessions,',
  '      origins: [values.http.ORIGIN],',
  "      admit: (claims) => (typeof claims.sub === 'string' ? { subject: claims.sub, tenant: 'acme', roles: rolesOf(claims.groups) } : null),",
  '    })',
  '    const verifier = createTokenVerifier({',
  '      issuers: [',
  '        {',
  '          issuer: values.oidc.OIDC_ISSUER,',
  '          audience: values.workloads.CI_AUDIENCE,',
  '          jwksUri: `${values.oidc.OIDC_ISSUER}/jwks`,',
  '          mapClaims: (claims) =>',
  "            typeof claims.sub === 'string' ? { subject: claims.sub, tenant: 'acme', roles: rolesOf(claims.groups), scopes: null } : null,",
  '        },',
  '      ],',
  '      keySets: cache,',
  '    })',
  "    const callers = requireIdentity([sessionCookie(sessions, { refresh: 'keep' }), bearerToken(verifier)], { challenge: 'Bearer' })",
  "    const admins = chain(callers.step, requireRole('admin'))",
  '    const whoAmI = (_request, { principal }) => jsonResponse(200, { subject: principal.subject, roles: principal.roles })',
  '    const table = router({',
  "      'auth.sign-in': auth.signIn,",
  "      'auth.callback': auth.callback,",
  "      'auth.sign-out': auth.signOut,",
  "      me: route('GET', '/me', guard(callers.step, whoAmI)),",
  "      admin: route('GET', '/admin', guard(admins, whoAmI)),",
  '    })',
  '    return startService({ port: values.http.PORT, host: values.http.HOST, steps: [health(), table] }, { report: context.report })',
  '  },',
  '})',
  '',
].join('\n')

/** The main: one call of the runner around the definition, with no wrapper and no top-level `await`. */
const MAIN = [
  "import { runService } from '@hyperfrontend/server'",
  "import { service } from './service.mjs'",
  '',
  'void runService(service)',
  '',
].join('\n')

/** The two files of the service, by their path in the consumer. */
export const IDENTITY_SERVICE_FILES: Readonly<Record<string, string>> = {
  'identity/service.mjs': DEFINITION,
  'identity/main.mjs': MAIN,
}
