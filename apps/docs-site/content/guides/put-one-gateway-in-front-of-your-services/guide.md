# How to put one gateway in front of your private services

You will give several services one public door: a gateway that tells them apart by the host a request names, counts every client once whichever service it calls, and forwards each request over your private network with a key that the service checks. Only the gateway faces the internet, so one place holds your public limits, and a service that is reached any other way refuses the request.

The gateway is a service on [`@hyperfrontend/server`](/docs/libraries/server) like the ones behind it, so it needs no proxy configured apart from your code. The [`/forward`](/docs/libraries/server/forward) entry streams each body both ways and writes one line per request that names the service it went to. The links marked "example" lead to the gateway this project runs in front of two of its own services.

## 1. Make a key for each service

Each service behind the gateway gets a key of its own, at least 32 characters long:

```bash
openssl rand -base64 48
```

Run it once per service. The gateway holds every key; each service holds only its own.

## 2. Let each service answer the gateway alone

Add a step to every service behind the gateway that refuses a request without its key. It compares digests with [`timingSafeEqual`](https://nodejs.org/api/crypto.html#cryptotimingsafeequala-b), so the comparison gives away neither where a guess differs nor how long the key is:

```ts
// gateway-only.ts, in each service behind the gateway
import type { Step } from '@hyperfrontend/server'
import type { Secret } from '@hyperfrontend/server/environment'
import { createHash, timingSafeEqual } from 'node:crypto'
import { httpError } from '@hyperfrontend/server'

const sha256 = (text: string): Buffer => createHash('sha256').update(text).digest()

export function gatewayOnly(key: Secret): Step {
  const expected = sha256(key.reveal())
  return (request, context, next) => {
    const presented = request.headers['x-gateway-key']
    if (typeof presented === 'string' && timingSafeEqual(sha256(presented), expected)) return next()
    context.annotate('refused', 'gateway-only')
    throw httpError(403, 'gateway-only')
  }
}
```

Put it after [`health`](/docs/libraries/server#api-health), which your platform calls without a key, and ahead of every step that reads or counts anything. Set [`trustedProxyHops`](/docs/libraries/server#api-ServiceOptions-prop-trustedProxyHops) to `1`: the gateway writes exactly one `X-Forwarded-For` entry, the client's address, so the service counts and logs the real client and not the gateway. [(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/run-state/src/run-state.ts#L225-L239)

```ts
// service.ts of a service behind the gateway
import { defineService, health, jsonResponse, route, router, startService } from '@hyperfrontend/server'
import { asPort, asSecret, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
import { gatewayOnly } from './gateway-only.js'

const whoAmI = route('GET', '/v1/who', (_request, { client }) => {
  return jsonResponse(200, { client: client.address })
})

export const service = defineService({
  environment: defineEnvironment({
    http: { PORT: optional(asPort(), 8081) },
    gateway: { GATEWAY_KEY: required(asSecret({ minLength: 32 })) },
  }),
  start: (values, context) =>
    startService(
      {
        port: values.http.PORT,
        trustedProxyHops: 1,
        steps: [health(), gatewayOnly(values.gateway.GATEWAY_KEY), router({ whoAmI })],
      },
      { report: context.report }
    ),
})
```

## 3. Write the gateway

Give each service a [`forward`](/docs/libraries/server/forward#api-forward) step with its origin and its key, and hand them to [`byHost`](/docs/libraries/server/forward#api-byHost) keyed by the host a client names. A [`rateLimit`](/docs/libraries/server/store#api-rateLimit) ahead of the host table counts every client once, whichever service it calls:

```ts
// service.ts of the gateway
import { defineService, health, startService } from '@hyperfrontend/server'
import { asOrigin, asPort, asSecret, asText, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
import { byHost, forward } from '@hyperfrontend/server/forward'
import { addressKey } from '@hyperfrontend/server/shield'
import { memoryKeyValueStore, rateLimit } from '@hyperfrontend/server/store'

const key = () => required(asSecret({ minLength: 32 }))

export const service = defineService({
  environment: defineEnvironment({
    http: { PORT: optional(asPort(), 8080) },
    orders: {
      ORDERS_ORIGIN: required(asOrigin()),
      ORDERS_HOST: required(asText()),
      ORDERS_KEY: key(),
    },
    billing: {
      BILLING_ORIGIN: required(asOrigin()),
      BILLING_HOST: required(asText()),
      BILLING_KEY: key(),
    },
  }),
  start: (values, context) => {
    const { orders, billing } = values
    const toOrders = forward({
      name: 'orders',
      origin: orders.ORDERS_ORIGIN,
      key: orders.ORDERS_KEY,
      keyHeader: 'x-gateway-key',
      plainHttpHosts: ['.internal'],
    })
    const toBilling = forward({
      name: 'billing',
      origin: billing.BILLING_ORIGIN,
      key: billing.BILLING_KEY,
      keyHeader: 'x-gateway-key',
      plainHttpHosts: ['.internal'],
    })
    const perAddress = rateLimit({
      name: 'per-address',
      store: memoryKeyValueStore(),
      limit: 600,
      perMs: 60_000,
      subject: (_request, { client }) => ({ tenant: 'gateway', key: addressKey(client.address) }),
    })
    const hosts = byHost({
      [orders.ORDERS_HOST]: toOrders,
      [billing.BILLING_HOST]: toBilling,
    })
    return startService(
      {
        port: values.http.PORT,
        trustedProxyHops: 1,
        steps: [health(), perAddress, hosts],
      },
      { report: context.report }
    )
  },
})
```

```ts
// main.ts
import { runService } from '@hyperfrontend/server'
import { service } from './service.js'

void runService(service)
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/gateway/src/gateway.ts#L76-L107)

- **[`plainHttpHosts`](/docs/libraries/server/forward#api-Upstream-prop-plainHttpHosts)** names your private network's host names, which may be reached over plain `http`; `.internal` admits every name below it. Any other origin must be `https`, and loopback is always allowed.
- **A request for a host the table does not hold** goes on to the next step, here the kernel's 404. To catch the scanners that try your gateway's address, add the shield's steps after the table, as in [running one shield for every service](/docs/guides/run-one-shield-for-every-service).
- **No step before the host table may read the body.** A forward step must be the first to read it, and otherwise answers 500 with `body-already-read`.
- **A body larger than 1 MiB is refused with 413** before the service is asked. Raise [`maxBodyBytes`](/docs/libraries/server/forward#api-Upstream-prop-maxBodyBytes) for a service that takes more.

## 4. Count the proxies in front of the gateway

Set the gateway's own `trustedProxyHops` to the number of proxies your platform puts in front of it that append to [`X-Forwarded-For`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Forwarded-For): `0` when clients reach it directly. Too few, and every client shares the proxy's address and one limit; too many, and a client picks its own address. The gateway passes the address it settled on to each service as the one entry the service believes.

## 5. Hold each service to a budget of answer bytes

Skip this step if your platform does not bill you for outbound traffic. If it does, a flood of reads can cost more than your compute, so wrap each forward step in a step of your own that counts the bytes of every answer as they pass, and refuses with 503 and a `Retry-After` once the last hour holds the budget. Let a write that carries a credential through even then, so your own jobs land during a flood. [(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/gateway/src/egress.ts#L77-L143)

## 6. Give the gateway alone a public name

Deploy every service on your private network with no public domain, and give only the gateway one, with each host of the table pointing at it. Set each service's `GATEWAY_KEY` to its own key, and give the gateway every origin, host and key. Where your platform lets one service read another's variables, reference the gateway's key from the service instead of copying it, so the secret lives in one place. [(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/.railway/railway.ts#L238-L239)

## Check it worked

Start two services and the gateway, each in its own terminal, with the keys you made:

```bash
PORT=8081 GATEWAY_KEY="$ORDERS_KEY" node orders/main.js
PORT=8082 GATEWAY_KEY="$BILLING_KEY" node billing/main.js

PORT=8080 \
  ORDERS_ORIGIN=http://127.0.0.1:8081 \
  ORDERS_HOST=orders.localhost \
  ORDERS_KEY="$ORDERS_KEY" \
  BILLING_ORIGIN=http://127.0.0.1:8082 \
  BILLING_HOST=billing.localhost \
  BILLING_KEY="$BILLING_KEY" \
  node gateway/main.js
```

Ask the gateway for each host, then ask a service directly:

```bash
curl -s -H 'Host: orders.localhost' localhost:8080/v1/who
curl -s -H 'Host: other.localhost' -o /dev/null -w '%{http_code}\n' \
  localhost:8080/v1/who
curl -s -w ' %{http_code}\n' localhost:8081/v1/who
```

```text
{"client":"::1"}
404
Forbidden 403
```

The service saw your address, not the gateway's. The gateway's line names the service it forwarded to and how long it took to answer, and the service's line says why it refused the direct call:

```text
request method=GET path=/v1/who status=200 outcome=sent ms=9 host=orders.localhost upstream=orders upstream-status=200 upstream-ms=8
request method=GET path=/v1/who status=403 outcome=sent ms=1 refused=gateway-only failure=gateway-only
```

A service that cannot be reached is a 502 from the gateway, and one that does not answer within a minute a 504.
