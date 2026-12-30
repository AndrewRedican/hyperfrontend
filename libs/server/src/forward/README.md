# forward

Sends a request on to another service and streams its answer back, with the upstream chosen by the request's host.

A gateway in front of private services usually means a proxy beside the service code, configured apart from it; these two steps make the gateway a service built on this package like any other, with its bounds, its events and its refusals, and every byte streamed both ways under backpressure.

```ts
import { startService } from '@hyperfrontend/server'
import { asSecret } from '@hyperfrontend/server/environment'
import { byHost, forward } from '@hyperfrontend/server/forward'

const key = asSecret({ minLength: 32 }).read(process.env['GATEWAY_KEY'] ?? '')
const runs = forward({
  origin: 'http://runs.svc.internal:8080',
  name: 'runs',
  plainHttpHosts: ['.svc.internal'],
  key,
  keyHeader: 'x-gateway-key',
})
const stats = forward({
  origin: 'http://stats.svc.internal:8080',
  name: 'stats',
  plainHttpHosts: ['.svc.internal'],
  key,
  keyHeader: 'x-gateway-key',
})

await startService({
  port: 8080,
  trustedProxyHops: 2,
  steps: [byHost({ 'runs.example': runs, 'stats.example': stats })],
})
```

A request for a host the table does not hold reaches the step after [`byHost`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-byHost), here the 404 a pipeline answers past its last step.

## What the upstream receives

The method and the target as the client sent them, the host header set to the origin's, and one `X-Forwarded-For` entry: the client's address as the gateway read it. The hop-by-hop headers are removed both ways, and every body is sent with `Expect: 100-continue`, so nothing is uploaded to an upstream that refuses the request first. The client's own credentials pass untouched; the key, when set, is written under its own header and replaces any copy the client sent.

The gateway writes one `X-Forwarded-For` entry, so an upstream that keeps the fixed count of hops its edge adds, two in the example below, reads every client as the gateway. Each upstream behind it trusts one hop for the gateway's key and its usual count for everyone else. [`trustedProxyHops`](https://www.hyperfrontend.dev/docs/libraries/server/#api-TrustedProxyHops) takes a function for that, which must decide on something the client cannot forge, compared in constant time:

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

Every member of [`Upstream`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream), with its default and its range, is in the API reference. [`idleCloseMs`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-idleCloseMs) is the one to think about: at its default of 0 every request has a connection of its own, because nothing is retried, and a request written to a pooled connection just as the upstream closes it is a 502.

A problem throws a `TypeError` that lists every issue at start, and never repeats a value that was given.

## Failures

A forward step must be the first step to read the body. A request whose client left while an earlier step ran is not sent.

| Answer | Code                   | When                                                                                                                       |
| ------ | ---------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 504    | `upstream-timeout`     | [`answerTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/forward/#api-Upstream-prop-answerTimeoutMs) passed |
| 502    | `upstream-unreachable` | No connection, or a failed TLS handshake                                                                                   |
| 502    | `upstream-closed`      | The upstream closed before its answer                                                                                      |
| 502    | `upstream-invalid`     | A malformed head, an upgrade, a status out of range, or a header allowed once that came with differing values              |
| 500    | `body-already-read`    | An earlier step read the body; nothing is sent upstream                                                                    |

Every request event names the upstream. When the upstream answered, the event also has `upstream-status` and `upstream-ms`, how long the answer took. A 502 has the network error's code as `upstream-error`. A transfer the upstream cut off midway is annotated `upstream-end=cut`, and an answer that came while the body was still being sent is annotated `upstream-early`.

An upstream that refuses an upload after it began to read the body reaches the client when it keeps its connection open while it answers, as a service built on this package does. Against any other upstream, the forwarder's write can meet the upstream's reset first, and the client then gets a 502 in a share of attempts that depends on timing.

## Limits

- **No WebSocket and no upgrade.** The upstream sees a plain request.
- **No retries**, not even for an idempotent method on a reset pooled connection.
- **No caching.** Caching headers pass for the edge and a CDN.
- **An upstream must answer `Expect: 100-continue`**, or every upload to it is a 504.
- **An upstream that closes idle connections sooner than the idle close** must say so in its keep-alive hint, as a service built on this package does, or a request sent on such a connection is a 502.
- **HTTP/1.1 to the upstream**, one request per connection at a time.
- **No whole-response bound.** An upstream that drips a byte per idle period holds its exchange: the upstreams are your own.
- **No cap on connections to an upstream.** A flood through the gateway is a flood of upstream connections, bounded by the gateway's own limits.
- **The upstream sees no public host or scheme.** `X-Forwarded-Host` and `X-Forwarded-Proto` are removed.
- **Connection headers and a chunked request's trailers are never passed.** `Set-Cookie` reaches the client one line per cookie.
- **An upstream that frames its answer by closing** cannot be told from one that died.
- **While an upstream is also reachable by a public name**, a caller that holds the gateway's key and calls it directly is read at the gateway's hop count.
