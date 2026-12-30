# identity

Tell a service who is calling, verified from a signed token, a session cookie, a service key, a registry token or a gateway's signature.

The caller reaches the handler as one frozen value, the principal, which a route can be restricted by: its role, its scope, its origin. It is not an identity provider: it keeps no users and no passwords.

A principal is who is calling, checked and frozen: an issuer, a subject, a tenant, roles and the credential that was presented. A handler reads it as [`context.principal`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-Identified). The tenant is the name of the customer or organisation a caller belongs to, and a service with no customers writes one constant.

People sign in at an OpenID Connect provider a service already has, and there is no sign-up. Not built: sign-out at the provider and back-channel logout. Microsoft Entra works one Entra tenant, which is one directory, at a time: an application that signs in people of any Entra tenant is not served.

This entry runs on Node.js only and installs nothing. By itself it keeps nothing between requests, so revoking a session and accepting a forwarded caller only once are off until a service hands it a store: a key-value store bound to one tenant, which [`tenantTextStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-tenantTextStore) builds.

A route that only the holder of a service key may call:

```ts
import { guard, jsonResponse, route } from '@hyperfrontend/server'
import { asSecret } from '@hyperfrontend/server/environment'
import { requireIdentity, serviceKey } from '@hyperfrontend/server/identity'

const secret = asSecret({ minLength: 32 }).read(process.env['CI_KEY'] ?? '')
if (secret === undefined) throw new Error('CI_KEY is not a secret of 32 characters or more.')

const pipeline = serviceKey({
  realm: 'reports',
  keys: { ci: { secret, tenant: 'acme', roles: ['publisher'], scopes: null } },
})
const callers = requireIdentity([pipeline], { challenge: null })

export const publish = route(
  'POST',
  '/releases',
  guard(callers.step, (_request, { principal }) => jsonResponse(201, { by: principal.subject }))
)
```

With no key the route answers 401, and the log line names the route and a failure code, never the caller.

## Usage

### Sign people in

[`createIdentityProvider`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-createIdentityProvider) is a relying party for one OpenID Connect provider, and [`sessionRoutes`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-sessionRoutes) returns three ready-made routes: sign-in, callback and sign-out. Nothing is fetched at boot, so a provider that is down does not stop a start.

```ts
import type { Secret } from '@hyperfrontend/server/environment'
import type { KeyRing } from '@hyperfrontend/server/identity'
import { guard, jsonResponse, route, router } from '@hyperfrontend/server'
import { createIdentityProvider, createSessions, requireIdentity, sessionCookie, sessionRoutes } from '@hyperfrontend/server/identity'

declare const keys: KeyRing // read from the environment with asKeyRing()
declare const clientSecret: Secret // read with asSecret()

const provider = createIdentityProvider({
  issuer: 'https://accounts.example',
  clientId: 'reports',
  clientSecret,
  redirectUri: 'https://app.example/auth/callback',
  keys,
})
const sessions = createSessions({ keys })
const auth = sessionRoutes({
  provider,
  sessions,
  origins: ['https://app.example'],
  admit: (claims) => (typeof claims['sub'] === 'string' ? { subject: claims['sub'], tenant: 'acme', roles: [] } : null),
})
const callers = requireIdentity([sessionCookie(sessions, { refresh: 'keep' })], { challenge: null })

export const table = router({
  'auth.sign-in': auth.signIn,
  'auth.callback': auth.callback,
  'auth.sign-out': auth.signOut,
  me: route(
    'GET',
    '/me',
    guard(callers.step, (_request, { principal }) => jsonResponse(200, { subject: principal.subject }))
  ),
})
```

The admit function decides who a signed-in person is to the service. It receives the verified claims of the id token and returns a subject, a tenant and roles, or nothing to refuse the sign-in with 403.

For plain `http` on a loopback host in development, set [`insecure`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-IdentityProviderOptions-prop-insecure) on the provider and on the sessions: it drops the Secure attribute and the `__Host-` prefix from their cookies. The provider refuses it unless its redirect address is `http` on a loopback host. Sessions have no address to check it against, so give both the same value.

### Keep a session

[`createSessions`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-createSessions) seals a session into one cookie, encrypted unless told otherwise, out of reach of scripts and sent over TLS only. A session lives an hour without use and twelve hours at most, and a cookie in use is renewed every five minutes.

[`sessionCookie`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-sessionCookie) reads it. Its one option, [`refresh`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-SessionCookieOptions-prop-refresh), says what a renewal does with the roles: `'keep'` keeps them, and a function looks them up again or ends the session.

A renewal does not retire the cookie it replaces. A stolen cookie is a session until the absolute lifetime ends or the session is revoked, and revoking needs a store: without one there is no sign-out that reaches a copy of the cookie.

With [`sameSite`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-SessionsOptions-prop-sameSite) set to `'strict'`, the sign-in route returns a person to the path a link asked for only when the browser sent `Sec-Fetch-Site: same-origin` or `Sec-Fetch-Site: none`: a link on a page of the service, a typed address, a bookmark. A sign-in begun from a link on another site, or by a client that sends no such header, ends on `/`.

### Accept tokens, keys and a gateway

An identity step takes a list of authenticators, each for one kind of credential:

| Authenticator                                                                                                | Reads                                                                                                                                                                     | Logged as        |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| [`bearerToken`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-bearerToken)               | A signed token (RS256 or ES256) in `Authorization: Bearer`                                                                                                                | `auth=bearer`    |
| [`sessionCookie`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-sessionCookie)           | The session cookie                                                                                                                                                        | `auth=session`   |
| [`serviceKey`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-serviceKey)                 | A key shared with one service, in `X-Api-Key`                                                                                                                             | `auth=key`       |
| [`registryToken`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-registryToken)           | A registry token: one the service's own registry holds by digest, such as a personal access token, in `Authorization: Bearer` or, as git sends it, `Authorization: Basic` | `auth=token`     |
| [`forwardedPrincipal`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-forwardedPrincipal) | A caller a gateway verified and signed, in `Forwarded-Principal`                                                                                                          | `auth=forwarded` |

A credential that is presented and wrong ends the request: it never falls through to another authenticator. Two credentials sent in headers on one request, such as a token and a key, are a 401. A request that repeats [`Authorization`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Authorization) or `Proxy-Authorization` never reaches a step: the listener answers it 400 `repeated-credential`. A signed token is verified under RS256 or ES256 only: any other algorithm, a shared-secret one included, is refused.

An answer to an identified caller that says nothing about caching leaves the step with `Cache-Control: private`, so a header rule outside the step gives it no lifetime in a shared cache. An answer that carries a `Cache-Control` keeps it as the handler wrote it, and an answer to nobody is left alone.

An id token is a signed token of the same issuer, and its audience is the client id of the application it was issued to. So the [`audience`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-TokenIssuer-prop-audience) of an API must never be the client id of an application whose id tokens leave a server, such as a single-page or a native application: such an id token would verify as an access token. An issuer that marks its access tokens `at+jwt`, as RFC 9068 has it, is listed with [`types`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-TokenIssuer-prop-types) set to `['at+jwt']`, and then a token of that issuer with another type, or with none, is refused.

A gateway that has verified a caller passes it on with [`createPrincipalForwarder`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-createPrincipalForwarder), and the private service behind it lists [`forwardedPrincipal`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-forwardedPrincipal).

A forwarded caller is good for one method, path and query of one receiving service, for thirty seconds. Given a store, the receiver accepts it once; without one it can be presented again for the same request until it expires. The body of the request is not bound either way. A gateway removes a `Forwarded-Principal` header a client sent from every request it passes on, signed or not.

### Admit the jobs of a CI host

A CI host signs a token for each job, and its claims say which repository, ref and workflow the job ran from. [`pinnedClaimMapper`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-pinnedClaimMapper) turns such claims into a caller: each grant pins claims to whole texts and names who a token that has them all is.

```ts
import { bearerToken, createTokenVerifier, pinnedClaimMapper, requireIdentity } from '@hyperfrontend/server/identity'

const releaseJob = {
  claims: [
    { claim: 'repository_id', value: '1137650466' },
    { claim: 'ref', value: 'refs/heads/main' },
    { claim: 'workflow_ref', value: 'acme/app/.github/workflows/release.yml@refs/heads/main' },
  ],
  subject: 'ci:1137650466:release',
  tenant: 'acme',
  roles: ['publisher'],
  scopes: [],
}

const jobs = createTokenVerifier({
  issuers: [
    {
      issuer: 'https://ci.example',
      audience: 'releases',
      jwksUri: 'https://ci.example/keys',
      mapClaims: pinnedClaimMapper({ maxLifetimeMs: 600000, grants: [releaseJob] }),
    },
  ],
})
const callers = requireIdentity([bearerToken(jobs)], { challenge: null })
```

A public CI host signs tokens for every repository it runs, so each grant pins the host's immutable id of the repository: a grant that pins the ref alone admits the main branch of anyone's. It pins the workflow definition as well, because a ref says which branch a job ran for and not which workflow it ran. On GitHub Actions a [`pull_request_target`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request_target) or [`issue_comment`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#issue_comment) workflow runs for the default branch and can be started by someone without write access, so without that pin any such workflow that can ask for a token is the release job.

GitLab writes the ref as a bare name, so a tag named main and a branch named main have the same one. A grant for its tokens pins [`ref_type`](https://docs.gitlab.com/ci/secrets/id_token_authentication/#token-payload) to the text branch and [`ref_protected`](https://docs.gitlab.com/ci/secrets/id_token_authentication/#token-payload) to the text true beside the project's id and the ref, and the pipeline definition by [`ci_config_ref_uri`](https://docs.gitlab.com/ci/secrets/id_token_authentication/#token-payload).

The first grant that holds decides. A pin has no wildcard, and it is compared with a text or a whole number only: a claim that is a boolean, a list, an object or null matches no pin, so a grant that pins one admits nobody. Taking the pin out is not the repair, since the grant then admits more than was meant. Pin a claim that says the same as text, or check it in a rule of the service's own. A service with such a rule, or one that reads a run's number off the token, calls the mapper first and adds to its answer, reading each further claim with [`claimText`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-claimText).

A token that does not say when it was issued, or that lives longer than [`maxLifetimeMs`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-PinnedClaimMapperOptions-prop-maxLifetimeMs), is nobody, and the log shows the same code for it as for a token no grant matches: `token-unmapped`. When a token with the right claims is refused, compare its lifetime first. The option is in **milliseconds**, where a token writes its times in seconds: 600000 is ten minutes, and 600 is refused when the service starts, but 3600 is taken and means 3.6 seconds. A host whose tokens live an hour, as GitLab's do when the job's timeout is an hour, needs 3600000.

### Refuse in a handler

[`requireIdentity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-requireIdentity) lets only an identified caller through. [`optionalIdentity`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-optionalIdentity) lets a request without a credential through as nobody, and a handler behind it turns a caller away with the refusal that belongs to its step, a [`Refuse`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-Refuse), which answers 401, 403 or 404 by who is calling and whether the thing must stay hidden.

### Hold a session to its origin

[`ambientOrigin`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-ambientOrigin) holds a session, the credential a browser attaches by itself, to the origins a service lists: on every method but GET, HEAD and OPTIONS the Origin header must be one of them. The SameSite attribute does not replace it, since sibling subdomains are same-site.

## Configuration

### Key rings

A key ring is one environment variable read by [`asKeyRing`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-asKeyRing): one to four `id:secret` entries separated by commas, the first being the current key, each secret 32 to 64 random bytes in base64url.

```bash
node -e "console.log('k1:' + require('node:crypto').randomBytes(32).toString('base64url'))"
```

A ring holds several keys so that a key is replaced without signing anyone out; the order is on [`asKeyRing`](https://www.hyperfrontend.dev/docs/libraries/server/identity/#api-asKeyRing).

A ring belongs to one service: two services that seal under one ring accept each other's sessions, with the other's tenant and roles. A forwarding ring is one per receiving service, and its key is symmetric: whoever can verify can also sign. It is never the ring a gateway or a service seals its own sessions under.

A ring a service builds itself, over a key service or a file, is held to the same rule by every function that takes one: one to four ids, each with a secret of its own of 32 to 64 bytes.

## Failures

Every function checks its options when it is called and throws one `TypeError` that names every problem and no value. A member it does not know is a problem too, so a mistyped option never falls back to its default in silence.

A refusal reaches the client as its status and reason phrase and reaches the log as a code. Nothing of a caller is logged: no subject, no tenant, no role, no token and no cookie.

A failure to reach what a credential is checked against is a 503, never a refusal and never a pass. That includes a function of your own that throws, and a provider answer too large to read.

### Codes by status

| Status | Codes                                                                                                                                                                                                     |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `sign-in-flow-missing`, `sign-in-answer-malformed`, `sign-in-state-mismatch`, `sign-in-issuer-mismatch`, `sign-in-flow-spent`                                                                             |
| 401    | unauthenticated, `credential-ambiguous`, `credential-unclaimed`, `key-unknown`, and the codes that start with `token-`, `registry-token-`, `session-` and `forwarded-`, one family per authenticator      |
| 403    | forbidden, `role-missing`, `scope-missing`, `origin-not-allowed`, `browser-credential`, `sign-in-denied`, `sign-in-not-admitted`                                                                          |
| 404    | hidden                                                                                                                                                                                                    |
| 405    | `method-not-allowed`                                                                                                                                                                                      |
| 500    | `identity-step-repeated`, `identity-step-missing`, `principal-invalid`, `authenticator-invalid`, `lookup-invalid`, `session-too-large`: a fault of the wiring, or of a value a function of yours returned |
| 502    | `sign-in-exchange-failed`, `sign-in-token-invalid`                                                                                                                                                        |
| 503    | `identity-unavailable`: a key set, the provider's metadata, its token endpoint, a store or a lookup of your own could not be reached                                                                      |

### Annotations

A request's log line can carry these:

| Annotation              | Says                                                                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth=<name>`           | Which authenticator identified the caller                                                                                                             |
| `failure=<code>`        | The code of a refusal, from the table above                                                                                                           |
| `session=<state>`       | What became of a session cookie: `session=expired`, `session=invalid`, `session=unknown-key`, `session=revoked`, `session=ended` or `session=rotated` |
| `provider_error=<code>` | The registered error code a provider answered a sign-in with, or `provider_error=other`; the provider's text is never echoed                          |
| `id_token=<code>`       | The check an id token failed                                                                                                                          |

A fault is also reported once as a failure event, with a code and the error's name:

- `principal-invalid`, `authenticator-invalid` and `lookup-invalid`: a function returned a value of the wrong shape.
- `jwks-fetch-failed`, `discovery-failed` and `token-exchange-failed`: the provider could not be reached, or its answer was refused.
- `identity-store-failed`: a call to the store rejected. The store's own code is the cause.
- `session-too-large`: a due rotation no longer fit in a cookie, so the session was ended.
- `claim-mapping-failed`, `registry-lookup-failed`, `session-refresh-failed` and `admission-failed`: that function of yours threw something other than an [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError).

### A caller's limits

A principal must fit these limits, and every string in it is visible ASCII with no spaces:

- an issuer and a subject of 1 to 255 characters;
- a tenant of 1 to 128;
- at most 64 roles, of 1 to 64 characters each;
- a credential id of 1 to 128;
- at most 64 scopes, of 1 to 128 characters each.

A caller outside them is a 500, not a refusal. So a group named "Domain Users", or a person in 80 groups, breaks sign-in. **The admit function, the claim mapping and the role refresh must filter and trim what a directory returns.**

### The provider's documents

The provider's metadata and key set are cached, and the provider's own cache headers are ignored.

- A copy younger than the refresh age is used as it is.
- An older copy is still used, while a fresh one is fetched in the background.
- With no copy, or one past its longest allowed age, the request waits for the fetch.
- Two fetches are at least one cooldown apart. A request that must wait for a fetch inside the cooldown gets 503.
- A key id missing from the key set causes at most one fetch per cooldown, however many requests carry it.

A revocation is kept for thirty days and one minute, by the store's clock: the longest a session can live, plus a margin. If replicas' clocks differ by more than that minute, a session of the full thirty days can outlive its revocation by the difference.
