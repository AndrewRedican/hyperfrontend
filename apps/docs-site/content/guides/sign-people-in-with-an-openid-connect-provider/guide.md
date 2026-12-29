# How to sign people in with an OpenID Connect provider

You will let people sign in to a service at the OpenID Connect provider your organisation already runs, keep them signed in with a session cookie, restrict routes by who they are, and sign them out so that a copied cookie stops working too.

The identity entry of [`@hyperfrontend/server`](/docs/libraries/server/identity) does the protocol work: the authorization code flow with PKCE, a state and a nonce, verifying the id token, and sealing the session into an encrypted cookie. What is left to you are the decisions only your service can make: who a signed-in person is to it, where its state is kept and which routes they may use.

The examples come from a small reports service whose people sign in at a company provider, read their own details from `/me`, create reports with a `POST` from the service's own pages, and reach an audit route only when the provider puts them in the group `report-admins`.

The links marked "example" lead to the sign-in of the Forge instance this project runs.

## 1. Register the service as a client at the provider

At your provider, register a web application with the authorization code flow. Give it the redirect URI `<public origin>/auth/callback`, where the public origin is the address people reach the service at, such as `https://reports.example`. Keep the issuer URL, the client id and the client secret it gives you.

For local development, register a second redirect URI on a loopback host, such as `http://localhost:8080/auth/callback`: plain `http` is accepted there and nowhere else. If your roles come from the provider's groups, ask it to include a groups claim in the id token.

## 2. Declare the provider and the session keys in the environment

Read the issuer with [`asIssuer`](/docs/libraries/server/identity#api-asIssuer), which keeps it exactly as the provider's tokens spell it, the client secret with [`asSecret`](/docs/libraries/server/environment#api-asSecret), and the keys the cookies are sealed under with [`asKeyRing`](/docs/libraries/server/identity#api-asKeyRing):

```ts
// service.ts
import type { Admit } from '@hyperfrontend/server/identity'
import { chain, defineService, guard, health, jsonResponse, readiness, route, router, startService } from '@hyperfrontend/server'
import { asOrigin, asPort, asSecret, asText, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
import {
  ambientOrigin,
  asIssuer,
  asKeyRing,
  createIdentityProvider,
  createSessions,
  requireIdentity,
  requireRole,
  sessionCookie,
  sessionRoutes,
} from '@hyperfrontend/server/identity'
import { memoryKeyValueStore, tenantTextStore } from '@hyperfrontend/server/store'

const environment = defineEnvironment({
  http: { PORT: optional(asPort(), 8080) },
  site: { PUBLIC_ORIGIN: required(asOrigin()) },
  oidc: {
    OIDC_ISSUER: required(asIssuer()),
    OIDC_CLIENT_ID: required(asText()),
    OIDC_CLIENT_SECRET: required(asSecret()),
    SESSION_KEYS: required(asKeyRing()),
  },
})
```

A key ring is one variable of one to four `id:secret` entries separated by commas, the first being the key new cookies are sealed under. Generate the first entry once:

```bash
node -e "console.log('k1:' + require('node:crypto').randomBytes(32).toString('base64url'))"
```

Give every service a ring of its own: two services that seal under one ring accept each other's sessions. Replacing a key without signing anyone out takes three deploys, in the order [`asKeyRing`](/docs/libraries/server/identity#api-asKeyRing) gives.

## 3. Decide who a signed-in person is to the service

Write an [`Admit`](/docs/libraries/server/identity#api-Admit) function. It receives the verified claims of the id token and returns the person's subject, the tenant they act in and their roles, or `null` to refuse the sign-in with 403:

```ts
const admit: Admit = (claims) => {
  if (typeof claims['sub'] !== 'string') return null
  const groups = Array.isArray(claims['groups']) ? claims['groups'] : []
  return { subject: claims['sub'], tenant: 'reports', roles: groups.includes('report-admins') ? ['admin'] : [] }
}
```

Map the provider's groups to the few roles your routes check rather than copying them across. A role must be 1 to 64 visible ASCII characters, so a directory group such as `Domain Users` fails the sign-in with 500, and every role travels in the cookie, which has to stay under 4096 bytes. A service with no customers of its own writes one constant tenant, as here. The function may be `async`, for example to look the person up in your own records.

## 4. Choose where sign-outs are kept

A session lives in its cookie, so signing out only clears the browser's copy unless the service records the sign-out. Give the identity entry a key-value store, wrapped by [`tenantTextStore`](/docs/libraries/server/store#api-tenantTextStore), and a sign-out revokes the session on the server. The same store makes each sign-in flow single use. Choose the store by how the service runs:

| The service runs as                     | Store                                                                                                                         |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| One process, where a restart may forget | [`memoryKeyValueStore`](/docs/libraries/server/store#api-memoryKeyValueStore)                                                 |
| One or more processes on one machine    | The key-value store of [`openSqliteStores`](/docs/libraries/server/store/sqlite#api-openSqliteStores), on Node.js 24 or later |
| Replicas on more than one machine       | Your own implementation of [`KeyValueStore`](/docs/libraries/server/store#api-KeyValueStore) over a database they share       |

With the memory store, a session revoked before a restart is accepted again after it, until its cookie expires. The rest of this guide uses the memory store, and the SQLite variant follows at the end of this step.

Build the provider, the sessions and the store in the start function of [`defineService`](/docs/libraries/server#api-defineService):

```ts
export const service = defineService({
  environment,
  start(values, context) {
    const { PUBLIC_ORIGIN } = values.site
    const { oidc } = values
    // plain http is only accepted for a loopback origin, so this is true in local development alone
    const insecure = PUBLIC_ORIGIN.startsWith('http:')
    const store = tenantTextStore(memoryKeyValueStore(), 'reports')

    const provider = createIdentityProvider({
      issuer: oidc.OIDC_ISSUER,
      clientId: oidc.OIDC_CLIENT_ID,
      clientSecret: oidc.OIDC_CLIENT_SECRET,
      redirectUri: `${PUBLIC_ORIGIN}/auth/callback`,
      scopes: ['openid', 'profile'],
      keys: oidc.SESSION_KEYS,
      store,
      insecure,
    })
    const sessions = createSessions({
      keys: oidc.SESSION_KEYS,
      store,
      insecure,
    })
    // the routes of steps 5 and 6
  },
})
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/forge/src/service/sign-in.ts#L41-L75)

[`createIdentityProvider`](/docs/libraries/server/identity#api-createIdentityProvider) fetches nothing at start: the provider's discovery document and keys are fetched on first use and cached, so a provider that is down does not stop the service from starting. Its [`redirectUri`](/docs/libraries/server/identity#api-IdentityProviderOptions-prop-redirectUri) must be the one you registered in step 1. [`createSessions`](/docs/libraries/server/identity#api-createSessions) keeps a session for an hour without use and twelve hours at most. [`insecure`](/docs/libraries/server/identity#api-SessionsOptions-prop-insecure) drops `Secure` and the `__Host-` prefix from the cookies, which a browser would otherwise refuse over plain `http` on `localhost`. The provider refuses it unless its redirect address is `http` on a loopback host, and the sessions have no address to check it against, so derive both from the same value, as here.

For the SQLite store, add `data: { STORE_PATH: required(asText()) }` to the environment, make the start function `async`, and open the stores first, importing `openSqliteStores` from `@hyperfrontend/server/store/sqlite`. Set [`synchronous`](/docs/libraries/server/store/sqlite#api-SqliteOptions-prop-synchronous) to `'full'`, so that a revocation committed just before a power loss is not lost. Close the stores when the listener fails to start, and otherwise after it:

```ts
const stores = openSqliteStores({ path: values.data.STORE_PATH, synchronous: 'full' })
const store = tenantTextStore(stores.keyValue, 'reports')

// the provider, the sessions and the routes, as above and below
const handle = await startService(
  {
    port: values.http.PORT,
    steps: [health(), readiness(), table],
  },
  { report: context.report }
).catch(async (error: unknown) => {
  await stores.close()
  throw error
})
return {
  port: handle.port,
  close: async () => {
    await handle.close()
    await stores.close()
  },
}
```

## 5. Mount the sign-in routes and guard your own

[`sessionRoutes`](/docs/libraries/server/identity#api-sessionRoutes) returns the three routes of a sign-in: `GET /auth/sign-in`, `GET /auth/callback` and `POST /auth/sign-out`. Put them in your [`router`](/docs/libraries/server#api-router) beside your own routes, and guard yours with an identity step that reads the session cookie:

```ts
const auth = sessionRoutes({
  provider,
  sessions,
  origins: [PUBLIC_ORIGIN],
  admit,
})
const people = requireIdentity([sessionCookie(sessions, { refresh: 'keep' })], { challenge: null })

const table = router({
  'auth.sign-in': auth.signIn,
  'auth.callback': auth.callback,
  'auth.sign-out': auth.signOut,
  me: route(
    'GET',
    '/me',
    guard(people.step, (_request, { principal }) => jsonResponse(200, { subject: principal.subject, roles: principal.roles }))
  ),
  'admin.audit': route(
    'GET',
    '/admin/audit',
    guard(chain(people.step, requireRole('admin')), () => jsonResponse(200, { entries: [] }))
  ),
})

return startService(
  {
    port: values.http.PORT,
    steps: [health(), readiness(), table],
  },
  { report: context.report }
)
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/forge/src/service/sign-in.ts#L76-L84)

[`origins`](/docs/libraries/server/identity#api-SessionRoutesOptions-prop-origins) lists the pages a sign-out may be posted from. A cookie in use is renewed every five minutes, and [`refresh`](/docs/libraries/server/identity#api-SessionCookieOptions-prop-refresh) says what a renewal does with the roles: `'keep'` keeps the ones `admit` gave at sign-in, and a function receives the session and returns its roles afresh from your own records, or `null` to end it, so that a role taken away stops working within five minutes. [`requireRole`](/docs/libraries/server/identity#api-requireRole) restricts a route to people with a role; [How to put routes behind an identity check](/docs/guides/put-routes-behind-an-identity-check) covers where these steps stand and what they log.

## 6. Hold every state-changing route to your own origin

A browser sends the session cookie with a form another site posts to your service. Put [`ambientOrigin`](/docs/libraries/server/identity#api-ambientOrigin) behind the identity step of every route that changes something:

```ts
const fromThisSite = chain(people.step, ambientOrigin([PUBLIC_ORIGIN]))
const createReport = route(
  'POST',
  '/reports',
  guard(fromThisSite, (_request, { principal }) => jsonResponse(201, { by: principal.subject }))
)
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/forge/src/service/web/profile.ts#L206-L216)

List it in the table of step 5 as `'reports.create': createReport`. On every method but `GET`, `HEAD` and `OPTIONS`, a request whose `Origin` header is not one of the listed origins is answered 403. Keep changes off `GET`, which it does not hold.

## 7. Link to sign-in and post to sign-out

Send people to sign-in with a link, naming the path on this service to return to:

```html
<a href="/auth/sign-in?return_to=/reports">Sign in</a>
```

If you build the sessions with [`sameSite`](/docs/libraries/server/identity#api-SessionsOptions-prop-sameSite) set to `'strict'`, the route honours `return_to` only when the browser's `Sec-Fetch-Site` header is `same-origin` or `none`, as it is for this link and for a typed address. A sign-in begun from a link on another site then ends on `/`.

Sign them out with a form, since the route only accepts `POST`:

```html
<form method="post" action="/auth/sign-out">
  <button>Sign out</button>
</form>
```

Do not serve the page that holds this form with `Referrer-Policy: no-referrer`: under it a browser sends `Origin: null` with the form, and the route answers 403. The same holds for a page that posts to a route of step 6.

## Check it worked

Start the service with `PUBLIC_ORIGIN=http://localhost:8080` and the provider's values, open `http://localhost:8080/auth/sign-in?return_to=/me` in a browser and sign in at the provider. The browser comes back to `/me`:

```json
{ "subject": "ada", "roles": ["admin"] }
```

The service writes one line per request. Signing in, reading `/me` and the audit route, creating a report, a report posted from another site, a sign-out posted from another site and one from your own page look like this:

```text
started port=8080
request method=GET route=auth.sign-in status=302 outcome=sent ms=19
request method=GET route=auth.callback status=303 outcome=sent ms=11
request method=GET route=me status=200 outcome=sent ms=3 auth=session
request method=GET route=admin.audit status=200 outcome=sent ms=2 auth=session
request method=POST route=reports.create status=201 outcome=sent ms=2 auth=session
request method=POST route=reports.create status=403 outcome=sent ms=2 auth=session failure=origin-not-allowed
request method=POST route=auth.sign-out status=403 outcome=sent ms=1 failure=origin-not-allowed
request method=POST route=auth.sign-out status=303 outcome=sent ms=1
```

Before signing out, copy the session cookie from the browser's developer tools. After signing out, send it again:

```sh
curl -s -o /dev/null -w '%{http_code}\n' \
  -H 'Cookie: session=<the copied value>' localhost:8080/me
```

```text
401
```

The line it writes says why: the session was revoked on the server, not only cleared in the browser.

```text
request method=GET route=me status=401 outcome=sent ms=2 session=revoked failure=session-revoked
```

No line holds a code, a token, a cookie or anything of the person. A sign-in that fails at the callback is logged with a `failure` code; the [identity annotations](/docs/libraries/server/architecture#identity-annotations-and-reports) say what each one means.
