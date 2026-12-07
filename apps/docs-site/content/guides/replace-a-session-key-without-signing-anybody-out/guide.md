# How to replace a session key without signing anybody out

You will replace the key a service seals its session cookies under while every signed-in person stays signed in. You will also know which tool ends sessions when that is what you want: a revocation for one session or one person, the key ring for everybody.

The sessions of [`@hyperfrontend/server`](/docs/libraries/server/identity) live in their cookies, sealed under a key ring: the first key of the ring seals, and every key in it opens. Swap the one key for another and every cookie in every browser stops opening at once. Deploy a ring with a new first key to replicas one at a time and a person whose cookie is sealed under the new key is refused by each replica that has not got it yet. Three deploys avoid both.

The examples come from a reports service that reads its ring from the variable `SESSION_KEYS`, holds one key named `k1`, and runs as replicas that a deploy replaces one at a time.

## 1. Generate the new key

Give the new key an id the ring has not used and a secret of its own:

```bash
node -e "console.log('k2:' + require('node:crypto').randomBytes(32).toString('base64url'))"
```

An entry is `id:secret`. The id is a lower-case letter or a digit, then up to 15 lower-case letters, digits or hyphens. The secret is 32 to 64 random bytes in base64url. A ring is one to four entries separated by commas, with no whitespace anywhere and no id and no secret twice. [`asKeyRing`](/docs/libraries/server/identity#api-asKeyRing) refuses any other text, and the service stops before it starts, with exit code 78:

```text
fatal cause=environment
  - SESSION_KEYS (auth) is malformed; expected a key ring: one to four comma-separated id:secret entries, each secret 32 to 64 random bytes in base64url.
```

## 2. Add the new key behind the current one, and deploy

```sh
SESSION_KEYS=k1:<current secret>,k2:<new secret>
```

Deploy this value and wait until no replica runs the old one. Nothing changes for anyone yet: every replica still seals under `k1`, and every replica can now open a cookie sealed under `k2`.

The other two deploys rest on this one. A replica that receives a cookie sealed under a key its ring lacks treats the request as one without a session: a route behind [`requireIdentity`](/docs/libraries/server/identity#api-requireIdentity) answers 401, and the line of the request shows `session=unknown-key`. The replica leaves the cookie in the browser, because another replica may hold the key.

## 3. Move the new key first, and deploy

```sh
SESSION_KEYS=k2:<new secret>,k1:<current secret>
```

A replica on this ring seals every new session under `k2`. A cookie under `k1` still opens, and [`sessionCookie`](/docs/libraries/server/identity#api-sessionCookie) seals it again under `k2` at that person's next request, whatever its age: the same session, with the id and the sign-in time it had, in a new cookie. The line of that request shows `session=rotated`.

While the deploy is in progress, a replica still on the ring of step 2 does the reverse and seals a `k2` cookie back under `k1`. Both rings open both keys, so nobody is refused, but cookies under `k1` are written until the last replica runs the new order. Note the time at which it does.

A sign-in that is under way when the ring changes completes too. The cookie that carries it from the redirect to the callback is sealed under the [`keys`](/docs/libraries/server/identity#api-IdentityProviderOptions-prop-keys) of [`createIdentityProvider`](/docs/libraries/server/identity#api-createIdentityProvider), so hand the provider the same ring as the sessions.

## 4. Remove the old key once its cookies have expired

Wait until the absolute lifetime of a session has passed since step 3 was complete on every replica: the [`absoluteMs`](/docs/libraries/server/identity#api-SessionsOptions-prop-absoluteMs) of [`createSessions`](/docs/libraries/server/identity#api-createSessions), twelve hours unless you set it. By then no cookie sealed under `k1` is still good. Deploy the ring without the old entry:

```sh
SESSION_KEYS=k2:<new secret>
```

Remove the entry sooner and a person whose cookie is still under `k1` is refused as in step 2, and signs in again.

## When a session has to end

The three deploys end nobody's session, and that includes a session you want gone: a cookie copied out of someone's browser is sealed again under the new key like any other. Ending sessions is another operation, chosen by whose they are:

| To end                                                                         | Do                                                                                                                        | It takes                                |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| One session: a sign-out, a lost device                                         | [`revoke`](/docs/libraries/server/identity#api-Sessions) with [`{ id }`](/docs/libraries/server/identity#api-SessionById) | A store shared by every replica         |
| Every session of one person: someone who left, an account taken over           | `revoke` with [`{ issuer, subject }`](/docs/libraries/server/identity#api-SessionsOfCaller)                               | A store shared by every replica         |
| Every session of everybody: the key is known to someone who should not have it | Deploy a ring that holds a new key and no other                                                                           | One deploy, and everyone signs in again |

A revocation needs sessions built with a [`store`](/docs/libraries/server/identity#api-SessionsOptions-prop-store): [`tenantTextStore`](/docs/libraries/server/store#api-tenantTextStore) over a key-value store that every replica opens. The sign-out route of [`sessionRoutes`](/docs/libraries/server/identity#api-sessionRoutes) then revokes the session a request carries. A route of your own ends every session of the person who calls it:

```ts
import { chain, guard, route } from '@hyperfrontend/server'
import { ambientOrigin, createSessions, requireIdentity, sessionCookie } from '@hyperfrontend/server/identity'
import { tenantTextStore } from '@hyperfrontend/server/store'

const store = tenantTextStore(stores.keyValue, 'reports')
const sessions = createSessions({ keys: values.auth.SESSION_KEYS, store })
const people = requireIdentity([sessionCookie(sessions, { refresh: 'keep' })], { challenge: null })
const fromThisSite = chain(people.step, ambientOrigin([PUBLIC_ORIGIN]))

const signOutEverywhere = route(
  'POST',
  '/sessions/sign-out-everywhere',
  guard(fromThisSite, async (_request, context) => {
    const { issuer, subject } = context.principal
    await sessions.revoke({ issuer, subject }, context)
    return {
      status: 303,
      headers: { Location: '/' },
      cookies: [...sessions.clear()],
      body: null,
    }
  })
)
```

[`ambientOrigin`](/docs/libraries/server/identity#api-ambientOrigin) keeps another site from posting to the route with the person's cookie. For someone who left, call `revoke` with their issuer and subject from an administrator's route or a job.

A revocation and a key differ in what they reach:

- **A revoked session is refused on every replica that shares the store**, whichever keys its ring holds and whichever key sealed the cookie: the answer is 401, it clears the cookie, and the line shows `session=revoked`. Replacing a key does not bring it back.
- **Every other session goes on.** Revoking a person ends the sessions issued to them so far, on every device, and a session they sign in to afterwards is accepted.
- **A revocation is kept for thirty days and one minute**, which is longer than any session lives.
- **A key that leaves the ring ends every session sealed under it at once**, with or without a store. The cookies stay in their browsers and open nothing. While that deploy replaces replicas, a session sealed under the new key is refused by each replica still on the old ring.

## Check it worked

After step 3, the next request of each signed-in person is answered as before and its line carries `session=rotated` once:

```text
request method=GET route=me status=200 outcome=sent ms=19 session=rotated auth=session
request method=GET route=me status=200 outcome=sent ms=3 auth=session
```

No line shows `session=unknown-key` at any step done in order. After step 4, such a line is a cookie that was still sealed under the key you removed:

```text
request method=GET route=me status=401 outcome=sent ms=2 session=unknown-key failure=unauthenticated
```

If they come in numbers, the wait of step 4 was too short. Put the old entry back behind the new one: those cookies were left in their browsers, and each opens again at its next request.

For a revocation, copy the session cookie from the browser's developer tools, post to the route above from a page of the service, and send the copied cookie again:

```sh
curl -s -o /dev/null -w '%{http_code}\n' \
  -H 'Cookie: __Host-session=<the copied value>' https://reports.example/me
```

```text
401
```

```text
request method=POST route=sessions.sign-out-everywhere status=303 outcome=sent ms=4 auth=session
request method=GET route=me status=401 outcome=sent ms=2 session=revoked failure=session-revoked
```

No line holds a key, a key id or a cookie. The [identity annotations](/docs/libraries/server/architecture#identity-annotations-and-reports) list every value of `session`.
