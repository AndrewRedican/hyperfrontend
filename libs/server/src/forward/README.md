# forward

Sends a request on to another service and streams its answer back, with the upstream chosen by the request's host. A gateway in front of private services usually means a proxy beside the service code, configured apart from it; these two steps make the gateway a kernel service like the rest, with its bounds, its events and its refusals, and every byte streamed both ways under backpressure.

```ts
import { startService } from '@hyperfrontend/server'
import { asSecret } from '@hyperfrontend/server/environment'
import { byHost, forward } from '@hyperfrontend/server/forward'

const key = asSecret({ minLength: 32 }).read(process.env['GATEWAY_KEY'] ?? '')
const runs = forward({
  origin: 'http://run-state.railway.internal:8080',
  name: 'runs',
  plainHttpHosts: ['.railway.internal'],
  key,
  keyHeader: 'x-gateway-key',
})
const stats = forward({
  origin: 'http://statistics.railway.internal:8080',
  name: 'stats',
  plainHttpHosts: ['.railway.internal'],
  key,
  keyHeader: 'x-gateway-key',
})

await startService({
  port: 8080,
  trustedProxyHops: 2,
  steps: [byHost({ 'runs.example': runs, 'stats.example': stats })],
})
```

A request for a host the table does not hold reaches the step after [`byHost`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-byHost), here the kernel's 404.

## What the upstream receives

The method and the target as the client sent them, the host header set to the origin's, and one `X-Forwarded-For` entry: the client's address as the gateway read it. The hop-by-hop headers are removed both ways, and every body is sent with `Expect: 100-continue`, so nothing is uploaded to an upstream that refuses the request first. The client's own credentials pass untouched; the key, when set, is written under its own header and replaces any copy the client sent.

The gateway writes one `X-Forwarded-For` entry, so an upstream that keeps a fixed count of two hops, as behind the host's edge, reads every client as the gateway. Each upstream behind it trusts one hop for the gateway's key and its usual count for everyone else. [`trustedProxyHops`](https://www.hyperfrontend.dev/docs/libraries/server/#api-TrustedProxyHops) takes a function for that, which must decide on something the client cannot forge, compared in constant time:

```ts
import type { TrustedProxyHops } from '@hyperfrontend/server'
import { createHash, timingSafeEqual } from 'node:crypto'
import { startService } from '@hyperfrontend/server'
import { asSecret } from '@hyperfrontend/server/environment'

const EDGE_HOPS = 2
const sha256 = (text: string): Buffer => createHash('sha256').update(text).digest()

const gatewayHops = (key: string | undefined): TrustedProxyHops => {
  // without a key, no request is believed at one hop: every one is read at the edge's count
  if (key === undefined) return EDGE_HOPS
  // a key shorter than 32 characters, the empty one included, stops the service before it starts
  const secret = asSecret({ minLength: 32 }).read(key)
  if (secret === undefined) throw new Error('GATEWAY_KEY must be a secret of at least 32 characters')
  const digest = sha256(secret.reveal())
  return (headers) => {
    const presented = headers['x-gateway-key']
    return typeof presented === 'string' && timingSafeEqual(sha256(presented), digest) ? 1 : EDGE_HOPS
  }
}

await startService({ port: 8080, steps: [], trustedProxyHops: gatewayHops(process.env['GATEWAY_KEY']) })
```

A function that throws or returns anything but an integer from 0 to 16 refuses the request with 500, and no step runs.

## Options

| Option                                                                                                                                                                                                                                                                                                                                                                      | Default       | Holds                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------- |
| [`origin`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-origin)                                                                                                                                                                                                                                                                           | required      | An `http:` or `https:` origin and nothing else. Plain `http` only to a loopback host or one the plain-http hosts admit     |
| [`name`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-name)                                                                                                                                                                                                                                                                               | required      | 1 to 32 characters of `a-z`, `0-9` and `-`: the upstream's name in each request event                                      |
| [`plainHttpHosts`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-plainHttpHosts)                                                                                                                                                                                                                                                           | none          | Up to 16 host names that may be reached over plain `http`; `.railway.internal` admits every host below it                  |
| [`key`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-key), [`keyHeader`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-keyHeader)                                                                                                                                                                        | none          | A secret of 32 to 512 characters, sent under the header on every request. Neither without the other                        |
| [`answerTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-answerTimeoutMs)                                                                                                                                                                                                                                                         | 60000         | How long the upstream may keep the gateway waiting for its next sign of life. Past it: 504                                 |
| [`requestTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-requestTimeoutMs), [`readIdleTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-readIdleTimeoutMs), [`streamIdleTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-streamIdleTimeoutMs) | the service's | The bounds of a forwarded request, as a route sets its own                                                                 |
| [`maxBodyBytes`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-maxBodyBytes)                                                                                                                                                                                                                                                               | 1048576       | The largest request body passed on, `Infinity` for no cap. A larger one is a 413                                           |
| [`idleCloseMs`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-idleCloseMs)                                                                                                                                                                                                                                                                 | 0             | How long a connection waits for the next request, shortened by the upstream's own keep-alive hint. 0 opens one per request |

A problem throws a `TypeError` that lists every issue at start, and never repeats a value that was given.

## Failures

An upstream that cannot be reached, closes before its answer or answers malformed is a 502; one that keeps the gateway waiting is a 504. A failed TLS handshake counts as unreachable. A forward step must be the first step to read the body: a request whose body an earlier step read gets 500 with the failure code `body-already-read` at once, and nothing is sent upstream. A request whose client left while an earlier step ran is not sent. Every request event names the upstream, its status and how long its answer took, and a failure carries the network error's code.

An upstream that refuses an upload after it began to read the body reaches the client when it keeps its connection open while it answers, as a kernel service of this release does. Against any other upstream, the forwarder's write can meet the upstream's reset first, and the client then gets a 502 in a share of attempts that depends on timing.

## Limits

- **No WebSocket and no upgrade.** The upstream sees a plain request.
- **No retries**, not even for an idempotent method on a reset pooled connection.
- **No caching.** Caching headers pass for the edge and a CDN.
- **An upstream must answer `Expect: 100-continue`**, or every upload to it is a 504.
- **An upstream that closes idle connections sooner than the idle close** must say so in its keep-alive hint, as a kernel service does, or a request sent on such a connection is a 502.
- **HTTP/1.1 to the upstream**, one request per connection at a time.
- **No whole-response bound.** An upstream that drips a byte per idle period holds its exchange: the upstreams are your own.
- **No cap on connections to an upstream.** A flood through the gateway is a flood of upstream connections, bounded by the gateway's own limits.
- **The upstream sees no public host or scheme.** `X-Forwarded-Host` and `X-Forwarded-Proto` are removed.
- **Connection headers and a chunked request's trailers are never passed.** `Set-Cookie` reaches the client one line per cookie.
- **An upstream that frames its answer by closing** cannot be told from one that died.
- **Until an upstream has no public name**, a caller that holds the gateway's key and calls it directly is read at the gateway's hop count.
