import type { RequestListener, Server, ServerOptions } from 'node:http'
import type { ClockDeps } from './clock'
import type { Step, TrustedProxyHops } from './contract'
import type { FailureEvent, RequestEvent } from './events'
import { createServer as createHttpServer } from 'node:http'
import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { closeServer, listen } from '../listen'
import { createServiceListener } from './listener'
import { resolveServiceOptions } from './service-options'

/** What a service listens on, runs, and is bounded by. Every bound has a default; none is switched off by omission. A member that is none of these options is refused. */
export interface ServiceOptions {
  /** The pipeline, outermost first. A request no step answers gets 404. */
  readonly steps: readonly Step[]
  /** The port to bind; 0 lets the operating system choose. */
  readonly port: number
  /** The interface to bind; every interface when omitted. */
  readonly host?: string
  /** Default cap of `body.bytes()` and `body.json()`, in bytes; 65536 when omitted. */
  readonly bodyBytes?: number
  /** Time allowed for a complete header block, then 408; 10000 when omitted. */
  readonly headersTimeoutMs?: number
  /** Time allowed to receive one whole request once its head has arrived, body included, then 408; 60000 when omitted. A route replaces it for its own requests with its `requestTimeoutMs`. */
  readonly requestTimeoutMs?: number
  /** How long the listener may wait on the client for the next byte of a request body it is reading; 60000 when omitted. Past it the client gets 408 and the connection is closed. It counts only while the listener asks for the body: not before a read, or the discard of a body nobody read once a stream answers, not while the reader holds the body back, not before a client that waits for `100 Continue` was answered. A route replaces it with its `readIdleTimeoutMs`. */
  readonly readIdleTimeoutMs?: number
  /** How long an idle kept-alive connection stays open; 5000 when omitted. */
  readonly keepAliveTimeoutMs?: number
  /** How long a response write may wait for the client to take bytes before the connection is cut; 30000 when omitted. The source of a stream body is bounded by `streamIdleTimeoutMs`. */
  readonly writeIdleTimeoutMs?: number
  /** How long a stream body may give no byte while the response waits for it, and the listener waits neither for the client to take bytes nor for it to send its request body; 60000 when omitted. Before the first byte the client then gets 503, after it a transfer cut short. The stream is destroyed either way. A route replaces it with its `streamIdleTimeoutMs`. */
  readonly streamIdleTimeoutMs?: number
  /** How long `close()` waits for requests in flight before cutting them; 10000 when omitted. */
  readonly graceMs?: number
  /**
   * How long the end of an answer to a request still arriving is held back, in milliseconds, from 0 to 60000; 5000 when omitted. The answer is
   * written whole, every unread byte of the request is read and dropped, and the connection closes when the request completes or this time
   * has passed since the answer's last byte, so a client that reads while it sends gets its answer and not a reset. The request's event is
   * emitted when the last byte is out, and the drain's grace still cuts a hold. 0 closes at once. A client that asked for `100 Continue` and
   * was refused before one is never held.
   */
  readonly lingerMs?: number
  /**
   * Proxies in front whose `X-Forwarded-For` entries are believed; 0, which believes none, when omitted. A function chooses per request from
   * its headers, on a value the client cannot forge; one that throws or returns anything but an integer from 0 to 16 refuses the request
   * with 500 `trusted-hops-invalid` before any step, and is reported at most once a minute.
   */
  readonly trustedProxyHops?: TrustedProxyHops
}

/** Injectable boundaries of a service, defaulted for production. */
export interface ServiceDeps extends ClockDeps {
  /** Creates the HTTP server from Node's options and the request handler; `http.createServer` when omitted. A seam for specs: the service speaks plain HTTP, and a TLS server is not supported. */
  readonly createServer?: (options: ServerOptions, handler: RequestListener) => Server
  /** Receives every event of the service: its requests and its failures. A sink that takes every `ServiceEvent`, as the runner's `report` does, fits. A sink that throws, or returns a promise that rejects, is ignored. No sink means silence. */
  readonly report?: (event: RequestEvent | FailureEvent) => void
}

/** A running service. Structurally a `StaticServerHandle`. */
export interface ServiceHandle {
  /** The port actually bound. */
  readonly port: number
  /**
   * The URL of the service's root, which ends in a slash, such as `http://localhost:8080/`: the bound interface, or `localhost` for a wildcard bind.
   * A path is resolved against it, as in `new URL('/healthz', handle.url)`, and never appended to it: `${handle.url}/healthz` asks for `//healthz`, which a service refuses with 400.
   */
  readonly url: string
  /** Stops accepting, lets requests in flight finish within the grace, then cuts what is left. Idempotent; never rejects. */
  close(): Promise<void>
}

/**
 * Names the host of the URL a service answers on.
 *
 * @param host - The interface the service was bound to, or `undefined` for every interface.
 * @returns A loopback name for a wildcard bind, an address that holds a colon in brackets, and any other host as it is.
 */
function urlHost(host: string | undefined): string {
  // why: an IPv4 wildcard bind does not answer on the IPv6 loopback, which is where `localhost` resolves first on many hosts
  if (host === '0.0.0.0') {
    return '127.0.0.1'
  }
  // why: these two binds are dual-stack, so the URL given is one a local client can open under either family
  if (host === undefined || host === '::') {
    return 'localhost'
  }
  return host.includes(':') ? `[${host}]` : host
}

/**
 * Binds and serves the steps. The request ceiling, the body idle bound and the stream idle bound run on the injected clock, and each is replaced
 * per route by a router's `route` options; Node.js keeps the head timeout and the idle kept-alive connection. Rejects once, before binding, with a `TypeError` naming every invalid option and every member that is no option, and with the bind error when the port cannot be taken.
 *
 * @param options - The pipeline, the address and the bounds of the service.
 * @param deps - The server factory, the clock and the event sink; Node's own server, the system clock and silence when omitted.
 * @returns A promise for the running service: its port, its URL and its shutdown.
 *
 * @example Serving one step and shutting down on a signal
 * ```typescript
 * import { formatEvent, jsonResponse, startService, waitForShutdown } from '@hyperfrontend/server'
 *
 * const handle = await startService(
 *   { port: 8080, steps: [() => jsonResponse(200, { message: 'hello' })] },
 *   { report: (event) => process.stdout.write(`${formatEvent(event)}\n`) }
 * )
 * await waitForShutdown()
 * await handle.close() // requests in flight get ten seconds, then they are cut
 * ```
 *
 * @example Every invalid option arrives in one rejection, before anything is bound
 * ```typescript
 * import { startService } from '@hyperfrontend/server'
 *
 * await startService({ port: 70000, steps: [], graceMs: -1 })
 * // rejects with a TypeError: Invalid service options:
 * //   - "port" must be an integer between 0 and 65535.
 * //   - "graceMs" must be a non-negative integer.
 * ```
 *
 * @example A bound written in another case is refused, where it would otherwise take its default
 * ```typescript
 * import { startService } from '@hyperfrontend/server'
 *
 * const tuning = { trustedProxyHop: 1 }
 * await startService({ port: 8080, steps: [], ...tuning })
 * // rejects with a TypeError: Invalid service options:
 * //   - "trustedProxyHop" is not an option.
 * ```
 */
export async function startService(options: ServiceOptions, deps?: ServiceDeps): Promise<ServiceHandle> {
  const resolved = resolveServiceOptions(options)
  const boundaries: ServiceDeps = deps ?? {}
  const listener = createServiceListener(resolved.steps, resolved, boundaries)
  const server = (boundaries.createServer ?? createHttpServer)(
    {
      headersTimeout: resolved.headersTimeoutMs,
      // why: the listener bounds a request on its injected clock and per route; Node's timer runs on the real clock and is one value for the whole server
      requestTimeout: 0,
      keepAliveTimeout: resolved.keepAliveTimeoutMs,
      // why: Node checks the head timeout on an interval, and a header time shorter than the interval would be noticed late
      connectionsCheckingInterval: min(5000, resolved.headersTimeoutMs),
    },
    listener.request
  )
  server.on('checkContinue', listener.checkContinue)
  // why: with Node's request timer off, the 417 Node writes itself would leave a connection whose announced body drips unbounded
  server.on('checkExpectation', listener.checkExpectation)
  server.on('connection', listener.connection)
  server.on('clientError', listener.clientError)
  const port = await listen(server, resolved.port, resolved.host)
  // why: the bind released its own error listener, and an accept error at run time with no listener would be an uncaught exception
  server.on('error', listener.serverError)
  let closing: Promise<void> | null = null
  return freeze({
    port,
    url: `http://${urlHost(resolved.host)}:${port}/`,
    close: (): Promise<void> => {
      if (closing === null) {
        // how: the server stops accepting first, so a connection that arrives during the drain is refused instead of tracked
        const closed = closeServer(server)
        closing = listener.drain(resolved.graceMs).then(() => closed)
      }
      return closing
    },
  })
}
