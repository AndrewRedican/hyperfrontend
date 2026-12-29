# How to put routes behind an identity check

You will make some or all of a service's routes answer only a verified caller, restrict some of them to a role, hand the caller to each handler as a typed field of its context, and decide what a refused request writes to your log.

The identity entry of [`@hyperfrontend/server`](/docs/libraries/server/identity), `@hyperfrontend/server/identity`, comes with the package and installs nothing else. It verifies the credential and builds the caller. You still choose where the check stands, and its position does the rest of the work. Where it stands decides which routes it covers, whether a platform's probes and a browser's preflights get past it, and whether a refusal is logged with the request's path or with a route's name.

The examples come from a small service with a public status route, one report route that needs a caller and an admin table that needs a caller with the role `admin`. Its callers are other programs that present a service key. If your callers present something else, use the authenticator for that credential in step 1; every later step stays the same.

The links marked "example" lead to services this project runs that check their callers this way.

## 1. Choose the authenticator for the credential your callers present

An identity step is built from a list of authenticators, each of which reads one kind of credential:

| Your callers present                                              | Authenticator                                                                  |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| A key you issued to another service, in `X-Api-Key`               | [`serviceKey`](/docs/libraries/server/identity#api-serviceKey)                 |
| A token signed by an issuer you trust, in `Authorization: Bearer` | [`bearerToken`](/docs/libraries/server/identity#api-bearerToken)               |
| A token your own service issued and keeps by digest               | [`registryToken`](/docs/libraries/server/identity#api-registryToken)           |
| A session cookie from a sign-in at an OpenID Connect provider     | [`sessionCookie`](/docs/libraries/server/identity#api-sessionCookie)           |
| A caller a gateway in front of this service has already verified  | [`forwardedPrincipal`](/docs/libraries/server/identity#api-forwardedPrincipal) |

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/run-state/src/run-state.ts#L195-L203)

List more than one when a route accepts more than one kind of credential. A credential that is presented and wrong ends the request with 401: it never falls through to the next authenticator.

## 2. Build the identity step where the keys are read

Declare each key with [`asSecret`](/docs/libraries/server/environment#api-asSecret) in the service's [environment](/docs/libraries/server/environment#api-defineEnvironment), at the 32 characters a service key needs, and build the step in the start function of [`defineService`](/docs/libraries/server#api-defineService), which receives the values once they have been checked. [`requireIdentity`](/docs/libraries/server/identity#api-requireIdentity) takes the authenticators and returns the step as [`step`](/docs/libraries/server/identity#api-IdentityStep-prop-step). The first imports already name what steps 4 to 7 add to this file:

```ts
// service.ts
import { chain, cors, defineService, guard, health, jsonResponse, readiness, route, router, startService } from '@hyperfrontend/server'
import { asPort, asSecret, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
import { requireIdentity, requireRole, serviceKey } from '@hyperfrontend/server/identity'

export const service = defineService({
  environment: defineEnvironment({
    http: { PORT: optional(asPort(), 8080) },
    keys: {
      REPORTER_KEY: required(asSecret({ minLength: 32 })),
      OPERATOR_KEY: required(asSecret({ minLength: 32 })),
    },
  }),
  start(values, context) {
    const callers = requireIdentity(
      [
        serviceKey({
          realm: 'reports',
          keys: {
            reporter: {
              secret: values.keys.REPORTER_KEY,
              tenant: 'reports',
              roles: ['reader'],
              scopes: null,
            },
            operator: {
              secret: values.keys.OPERATOR_KEY,
              tenant: 'reports',
              roles: ['reader', 'admin'],
              scopes: null,
            },
          },
        }),
      ],
      { challenge: null }
    )
    // the routers of steps 4 to 6, then the list of step 7
  },
})
```

Each entry of [`keys`](/docs/libraries/server/identity#api-ServiceKeyOptions-prop-keys) says who presenting that key makes the caller: its name becomes the caller's subject, and its tenant and roles come with it. The [`realm`](/docs/libraries/server/identity#api-ServiceKeyOptions-prop-realm) names this service's set of keys, so give every service its own. The step keeps a digest of each key and compares in constant time, so the text of a key is never held or logged.

Set [`challenge`](/docs/libraries/server/identity#api-IdentityOptions-prop-challenge) to the [`WWW-Authenticate`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/WWW-Authenticate) value a 401 should carry: `'Bearer'` for signed tokens, and `null` for a key or a cookie, which have no standard scheme.

Generate each key once and store it where the deployment reads its environment:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

A deployment that lacks a key, or carries one shorter than 32 characters, does not start. [`runService`](/docs/libraries/server#api-runService) prints every problem without the value and exits with [code 78](/docs/libraries/server/architecture#exit-codes), so the service never runs with its check unset:

```text
fatal cause=environment
  - REPORTER_KEY (keys) is malformed; expected a secret of at least 32 characters.
  - OPERATOR_KEY (keys) is missing; expected a secret of at least 32 characters.
```

## 3. Decide what the step stands in front of

The step can stand in front of a whole [`router`](/docs/libraries/server#api-router) or inside one [`route`](/docs/libraries/server#api-route). The two differ in more than coverage:

|                                                  | In front of a router                                         | Inside one route |
| ------------------------------------------------ | ------------------------------------------------------------ | ---------------- |
| Covers                                           | Every route of the table, and every path it has no route for | That route only  |
| A path no route knows, asked without credentials | 401                                                          | 404              |
| A refusal is logged with                         | The request's path                                           | The route's name |

Decide on the last row. The router names a route before the route's handler runs, and from then on the request's [event](/docs/libraries/server#api-RequestEvent) carries that name in place of the path. A step ahead of the router refuses a request no route has claimed yet, so its event carries the [path](/docs/libraries/server#api-RequestEvent-prop-path). The same holds for a role check. Two rules follow:

- A token, a signed link or any other capability goes in a header or in the body, never in a path.
- A check whose refusals must stay out of the log by path goes inside the route.

## 4. Put the step in front of a whole router

Compose the step and the router with [`chain`](/docs/libraries/server#api-chain), inside the start function. It carries what the step adds to the router in the types, so every handler of the table reads the caller from its context as [`principal`](/docs/libraries/server/identity#api-Identified-prop-principal), a frozen [`Principal`](/docs/libraries/server/identity#api-Principal):

```ts
const admin = chain(
  callers.step,
  router({
    'admin.whoami': route('GET', '/admin/whoami', (_request, { principal }) => {
      return jsonResponse(200, { subject: principal.subject, roles: principal.roles })
    }),
  })
)
```

## 5. Put the step in front of one route

In a table that is otherwise public, wrap the one handler with [`guard`](/docs/libraries/server#api-guard). The handler keeps the params typed from its pattern and gains the caller:

```ts
const open = router({
  status: route('GET', '/status', () => jsonResponse(200, { up: true })),
  'reports.read': route(
    'GET',
    '/reports/:id',
    guard(callers.step, (request, { principal }) => {
      return jsonResponse(200, { report: request.params.id, subject: principal.subject })
    })
  ),
})
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/statistics/src/sizes/routes.ts#L89-L106)

## 6. Restrict routes to a role

Add [`requireRole`](/docs/libraries/server/identity#api-requireRole) behind the identity step. It lets through a caller with at least one of the roles it names, and answers every other caller 403. In front of the admin table, it goes in the same chain:

```ts
const admin = chain(
  callers.step,
  requireRole('admin'),
  router({
    // the routes of step 4
  })
)
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/logs/src/routes/writers.ts#L85-L95)

To restrict one route, pass the same pair to `guard` as `chain(callers.step, requireRole('admin'))`. [`requireScope`](/docs/libraries/server/identity#api-requireScope) works the same way for a credential that was issued narrowed to a scope. It narrows only a credential that carries scopes: one whose scopes are `null`, as a session's always are, passes every scope, so a route that must keep sessions out also needs a role or a check of [`principal.credential.kind`](/docs/libraries/server/identity#api-Credential-prop-kind).

## 7. List the steps with the probes and the browser grant ahead

Steps run in the order they are listed, outermost first, so give [`startService`](/docs/libraries/server#api-startService) this order:

```ts
const fromSite = cors({ origins: ['https://site.example'], headers: ['X-Api-Key'] })

return startService(
  {
    port: values.http.PORT,
    steps: [health(), readiness(), fromSite, open, admin],
  },
  { report: context.report }
)
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/run-state/src/run-state.ts#L230-L239)

- **[`health`](/docs/libraries/server#api-health) and [`readiness`](/docs/libraries/server#api-readiness) come first.** A probe carries no credentials, and an identity step ahead of them answers it 401.
- **[`cors`](/docs/libraries/server#api-cors) comes ahead of the identity step.** A browser's [preflight](https://developer.mozilla.org/en-US/docs/Glossary/Preflight_request) carries no credentials, so an identity step ahead of `cors` refuses every one. List the header your credential travels in under [`headers`](/docs/libraries/server#api-CorsOptions-prop-headers). `cors` tells a browser what it may read; the identity step is what decides who may call.
- **The public table comes ahead of the chained one.** A chained step judges every request that reaches it, so list it after the routes that must stay open.

The [`report`](/docs/libraries/server#api-ServiceDeps-prop-report) function handed on from the runner's [context](/docs/libraries/server#api-RunContext-prop-report) writes one line per request, which is where step 3's choice shows.

## 8. Keep `strictFunctionTypes` on

With [`strictFunctionTypes`](https://www.typescriptlang.org/tsconfig/#strictFunctionTypes) on, which [`strict`](https://www.typescriptlang.org/tsconfig/#strict) turns on, a router whose handlers read `principal` cannot be listed without an identity step in front of it: the list of steps fails to compile with TS2322. The same holds for `requireRole` used without an identity step. Without the flag both compile, and the service answers those routes 500 at run time.

## Check it worked

Start the service with both keys in its environment and ask for a guarded route with no key:

```sh
curl -i localhost:8080/reports/7
```

```text
HTTP/1.1 401 Unauthorized
Content-Type: text/plain; charset=utf-8
Cache-Control: no-store
Vary: Origin
Content-Length: 12
Date: Sat, 05 Dec 2026 21:32:38 GMT
Connection: keep-alive
Keep-Alive: timeout=5

Unauthorized
```

Then the same route with a key, the admin table with a key that lacks the role and with one that has it, the admin table with no key, and a probe:

```sh
REPORTER="X-Api-Key: $REPORTER_KEY"
OPERATOR="X-Api-Key: $OPERATOR_KEY"
curl -s -w ' %{http_code}\n' -H "$REPORTER" localhost:8080/reports/7
curl -s -w ' %{http_code}\n' -H "$REPORTER" localhost:8080/admin/whoami
curl -s -w ' %{http_code}\n' -H "$OPERATOR" localhost:8080/admin/whoami
curl -s -w ' %{http_code}\n' localhost:8080/admin/whoami
curl -s -w ' %{http_code}\n' localhost:8080/healthz
```

```text
{"report":"7","subject":"reporter"} 200
Forbidden 403
{"subject":"operator","roles":["reader","admin"]} 200
Unauthorized 401
ok 200
```

The service's own output has one line for each of the six requests:

```text
started port=8080
request method=GET route=reports.read status=401 outcome=sent ms=5 failure=unauthenticated
request method=GET route=reports.read status=200 outcome=sent ms=1 auth=key
request method=GET path=/admin/whoami status=403 outcome=sent ms=1 auth=key failure=role-missing
request method=GET route=admin.whoami status=200 outcome=sent ms=1 auth=key
request method=GET path=/admin/whoami status=401 outcome=sent ms=0 failure=unauthenticated
request method=GET path=/healthz status=200 outcome=sent ms=0
```

`auth` names the authenticator that identified the caller, and `failure` the reason a request was refused; the [identity annotations](/docs/libraries/server/architecture#identity-annotations-and-reports) list every code. No line holds a key, a subject or a role. The first refusal names its route and holds no path: it came from inside the route. The other two hold the path: they came from steps ahead of the router. Read your own refusals the same way. If one shows a path you would not want kept, move that check into its route.
