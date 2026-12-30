# How to run one shield for every service

You will run a central shield that keeps one list of excluded clients for all your services, so a scanner one service catches is refused by every other at their next refresh, every 30 seconds, and each exclusion is decided once, by one policy, with the reason it was made.

Each service on [`@hyperfrontend/server`](/docs/libraries/server) can keep a [shield](/docs/libraries/server/shield) of its own, but then a client refused by one service starts fresh at the next. With [`connectShield`](/docs/libraries/server/shield#api-connectShield), each service reports what it catches to the central shield and reads the list back from it. The central shield is a small service you write on the same package; the examples call the services that consult it `orders` and `accounts`.

The links marked "example" lead to the shield this project runs for its own services, and to one of the services that consult it.

## 1. Install the server package

In the central shield's project and in each service's:

```bash
npm install @hyperfrontend/server
```

## 2. Make a key for each service

The central shield files every offence under the name of the key it came with, so a service can never report under another's name. Make one key per service:

```bash
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/shield/service.config.ts#L12-L19)

Keep each where you keep your other secrets. The examples read them as `ORDERS_KEY` and `ACCOUNTS_KEY`.

## 3. Let the services in by their keys

Create `shield.mjs`. [`serviceKey`](/docs/libraries/server/identity#api-serviceKey) checks the `X-Api-Key` header against each key, which [`asSecret`](/docs/libraries/server/environment#api-asSecret) reads from the environment, and [`requireIdentity`](/docs/libraries/server/identity#api-requireIdentity) refuses a request without a known key with 401:

```js
import { asPort, asSecret, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
import { requireIdentity, serviceKey } from '@hyperfrontend/server/identity'

const environment = defineEnvironment({
  http: { PORT: optional(asPort(), 8080) },
  keys: {
    ORDERS_KEY: required(asSecret({ minLength: 32 })),
    ACCOUNTS_KEY: required(asSecret({ minLength: 32 })),
  },
})
const { http, keys } = environment.load(process.env)
const consumer = (secret) => ({
  secret,
  tenant: 'acme',
  roles: ['consumer'],
  scopes: null,
})
const callers = requireIdentity(
  [serviceKey({ realm: 'shield', keys: { orders: consumer(keys.ORDERS_KEY), accounts: consumer(keys.ACCOUNTS_KEY) } })],
  { challenge: null }
)
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/shield/src/shield.ts#L138-L152)

Each name in `keys` is the service's name, and the caller's [`subject`](/docs/libraries/server/identity#api-Principal-prop-subject) once its key is accepted. Add a line for each service that consults the shield.

## 4. Decide each offence by the kernel's policy

Add to `shield.mjs`:

```js
import { defineReasons, exclusionUntil, isPublicAddress, keepableText, subjectRange } from '@hyperfrontend/server/shield'

const catalog = defineReasons()
const exclusions = new Map()
const counts = new Map()
const inForce = (exclusion, at) => (exclusion !== undefined && (exclusion.until === null || exclusion.until > at) ? exclusion : null)

function decide(offence, service, at) {
  const reason = catalog.find(String(offence?.code))
  const address = String(offence?.address)
  const subject = subjectRange(address)
  if (reason?.kind !== 'exclude' || subject === null || !isPublicAddress(address)) return
  if (reason.after !== null) {
    const key = `${reason.code} ${subject.text}`
    const recent = [...(counts.get(key) ?? []).filter((seen) => seen > at - reason.after.withinMs), at]
    if (counts.size >= 10000) counts.clear()
    counts.set(key, recent)
    if (recent.length < reason.after.count) return
  }
  const standing = inForce(exclusions.get(subject.text), at)
  const evidence = {
    method: keepableText(String(offence.evidence?.method ?? ''), 16),
    path: keepableText(String(offence.evidence?.path ?? ''), 200),
    service,
  }
  const cause = { code: reason.code, at, evidence, note: null }
  exclusions.set(subject.text, {
    range: subject.text,
    reasons: [...(standing?.reasons ?? []).filter((kept) => kept.code !== reason.code), cause],
    since: standing?.since ?? at,
    until: exclusionUntil(reason, false, standing, at),
  })
}
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/shield/src/policy.ts#L182-L221)

[`defineReasons`](/docs/libraries/server/shield#api-defineReasons) is the catalog every service's shield reports from; pass the same reasons of your own here as each service passes to its shield. An offence whose code is not an exclusion, or whose address [`isPublicAddress`](/docs/libraries/server/shield#api-isPublicAddress) refuses, changes nothing: a private address stands for your own infrastructure. [`subjectRange`](/docs/libraries/server/shield#api-subjectRange) is the range an address is excluded by, its /64 for IPv6. A reason with [`after`](/docs/libraries/server/shield#api-ExclusionReason-prop-after), such as rate.exceeded, counts offences from every service and excludes once they reach its threshold. [`exclusionUntil`](/docs/libraries/server/shield#api-exclusionUntil) applies [the policy](/docs/libraries/server/shield#reasons-and-the-policy); its second argument is whether the address may be one of yours, which only ever gets the reason's window, so pass `true` for the ranges your own traffic comes from. Each entry is an [`Exclusion`](/docs/libraries/server/shield#api-Exclusion), the shape every service reads back, and [`keepableText`](/docs/libraries/server/shield#api-keepableText) bounds what a service sent before it is kept.

The list lives in the process, so a restart of the central shield starts it empty, and each service keeps refusing what it last read until its next refresh.

## 5. Serve the list and take the offences

Add the two routes a connected service calls, and start the shield:

```js
import { createHash } from 'node:crypto'
import {
  formatEvent,
  guard,
  health,
  httpError,
  jsonResponse,
  readiness,
  route,
  router,
  startService,
  waitForShutdown,
} from '@hyperfrontend/server'

const list = route(
  'GET',
  '/v1/exclusions',
  guard(callers.step, (request) => {
    const at = Date.now()
    for (const [range, exclusion] of exclusions) if (inForce(exclusion, at) === null) exclusions.delete(range)
    const snapshot = { schema: 1, exclusions: [...exclusions.values()] }
    const etag = `"${createHash('sha256').update(JSON.stringify(snapshot)).digest('base64url')}"`
    const headers = { ETag: etag, 'Cache-Control': 'no-store' }
    if (request.headers['if-none-match'] === etag) return { status: 304, headers, body: null }
    return jsonResponse(200, snapshot, headers)
  })
)

const offences = route(
  'POST',
  '/v1/offences',
  guard(callers.step, async (request, { principal }) => {
    const body = await request.body.json(65536)
    if (!Array.isArray(body?.offences) || body.offences.length === 0 || body.offences.length > 100) {
      throw httpError(400, 'offences-invalid')
    }
    const at = Date.now()
    for (const offence of body.offences) decide(offence, principal.subject, at)
    return jsonResponse(200, { received: body.offences.length })
  })
)

const service = await startService(
  {
    port: http.PORT,
    steps: [health(), readiness(), router({ list, offences })],
  },
  { report: (event) => console.log(formatEvent(event)) }
)
await waitForShutdown()
await service.close()
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/shield/src/routes/consumers.ts#L111-L142)

A service asks for `GET /v1/exclusions` with the [`ETag`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/ETag) it last read, and the shield answers 304 while the list is the same. It sends what it catches to `POST /v1/offences`, at most 100 offences a call. [`guard`](/docs/libraries/server#api-guard) puts each route behind the keys, and every offence is recorded under the caller's name and the shield's own clock, whatever the body says.

## 6. Connect each service

In each service, open its shield from two variables and put its steps around the router. Here is `orders.mjs`:

```js
import { formatEvent, health, jsonResponse, readiness, route, router, startService, waitForShutdown } from '@hyperfrontend/server'
import { asPort, defineEnvironment, optional } from '@hyperfrontend/server/environment'
import { excludedClients, openShield, shieldVariables, tripwire } from '@hyperfrontend/server/shield'

const environment = defineEnvironment({
  http: { PORT: optional(asPort(), 8080) },
  shield: shieldVariables(),
})
const values = environment.load(process.env)
const report = (event) => console.log(formatEvent(event))
const shield = openShield(
  {
    service: 'orders',
    origin: values.shield.SHIELD_ORIGIN,
    key: values.shield.SHIELD_KEY,
  },
  { report }
)
const listOrders = () => jsonResponse(200, { orders: [] })

const service = await startService(
  {
    port: values.http.PORT,
    trustedProxyHops: 1,
    steps: [
      health(),
      readiness(),
      excludedClients(shield),
      router({
        orders: route('GET', '/orders', listOrders),
      }),
      tripwire(shield),
    ],
  },
  { report }
)
await waitForShutdown()
await service.close()
await shield.close()
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/gateway/src/gateway.ts#L77-L105)

[`shieldVariables`](/docs/libraries/server/shield#api-shieldVariables) reads `SHIELD_ORIGIN` and `SHIELD_KEY`, and [`openShield`](/docs/libraries/server/shield#api-openShield) connects to the central shield when both are set and keeps a shield in the process when they are not, so the same code runs in development. Give `service` the name its key has in step 3: `accounts.mjs` is the same file with `'accounts'` and its own routes. [`excludedClients`](/docs/libraries/server/shield#api-excludedClients) answers an excluded client 403 before any other step, and [`tripwire`](/docs/libraries/server/shield#api-tripwire), after the router, reports a path only a scanner asks for. For a rate limit that counts clients by address, wrap it in [`reportRefusals`](/docs/libraries/server/shield#api-reportRefusals).

Set [`trustedProxyHops`](/docs/libraries/server#api-ServiceOptions-prop-trustedProxyHops) to the number of proxies your platform puts in front of the service. Fewer, and every request seems to come from the proxy, whose private address is never excluded; more, and a client picks its own address by sending `X-Forwarded-For`.

## 7. Start them

Start the central shield with every service's key, then each service with the shield's address on your private network and its own key:

```bash
PORT=4000 node shield.mjs &
PORT=4001 SHIELD_ORIGIN=http://127.0.0.1:4000 SHIELD_KEY=$ORDERS_KEY node orders.mjs &
PORT=4002 SHIELD_ORIGIN=http://127.0.0.1:4000 SHIELD_KEY=$ACCOUNTS_KEY node accounts.mjs &
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/.railway/railway.ts#L176-L180)

## Check it worked

On your machine, curl stands in for the proxy by sending `X-Forwarded-For`. Ask `orders` for a WordPress path from a public address:

```bash
curl -i -H 'X-Forwarded-For: 203.0.113.7' http://127.0.0.1:4001/wp-login.php
```

It answers 404, like any unknown path, and from then on `orders` answers that address 403. Ask `accounts`:

```bash
curl -i -H 'X-Forwarded-For: 203.0.113.7' http://127.0.0.1:4002/accounts
```

It answers 200 until its next refresh, which comes every 30 seconds, then 403; another address still gets 200. The central shield's list says why:

```bash
curl -H "X-Api-Key: $ORDERS_KEY" http://127.0.0.1:4000/v1/exclusions
```

```json
{
  "schema": 1,
  "exclusions": [
    {
      "range": "203.0.113.7/32",
      "reasons": [
        {
          "code": "scan.wordpress",
          "at": 1798311812020,
          "evidence": {
            "method": "GET",
            "path": "/wp-login.php",
            "service": "orders"
          },
          "note": null
        }
      ],
      "since": 1798311812020,
      "until": null
    }
  ]
}
```

Stop the central shield. Both services log `failure code=shield-unreachable` once, keep answering, and keep refusing `203.0.113.7` from the list they last read.
