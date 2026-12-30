import type { ClientRequest, IncomingMessage, RequestOptions } from 'node:http'
import type { Socket } from 'node:net'
import type { Readable } from 'node:stream'
import type { ClockDeps, ServiceClock } from '../service/clock'
import type { BaseContext, NoContext, ServiceRequest, ServiceResponse, Step } from '../service/contract'
import type { RequestFunction } from '../service/request-function'
import type { RouteBounds } from '../service/route-bounds'
import type { ForwardKey, Framing } from './forward-headers'
import type { Upstream } from './upstream-check'
import type { UpstreamPool } from './upstream-pool'
import { request as plainRequest } from 'node:http'
import { request as tlsRequest } from 'node:https'
import { PassThrough, pipeline } from 'node:stream'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { isBodyUnread } from '../service/body-state'
import { systemClock } from '../service/clock'
import { duration } from '../service/events'
import { httpError, renderFailure } from '../service/http-error'
import { refuseOptions } from '../service/option-checks'
import { responseProblem } from '../service/response-check'
import { sendRouteBounds } from '../service/route-bounds'
import { requestHeaders, responseHeaders } from './forward-headers'
import { upstreamIssues } from './upstream-check'
import { createPool } from './upstream-pool'

/** The injectable boundary of a forward step. */
export type ForwardDeps = ClockDeps

/** How a forward step starts its requests: `request` of `node:http` for an `http` origin, of `node:https` for an `https` one. */
export interface ForwardTransport {
  /** Starts a request to an `http` origin. */
  readonly request: RequestFunction
  /** Starts a request to an `https` origin. */
  readonly secureRequest: RequestFunction
}

/** A request whose declared length Node holds its writes to, a member Node has had since 18.10 that the installed types do not declare. */
interface StrictRequest extends ClientRequest {
  /** Whether a write count that disagrees with `Content-Length` throws instead of sending a message framed wrongly. */
  strictContentLength: boolean
}

/** Everything one forward step settled when it was built. */
interface Target {
  /** The upstream's name, annotated on every request. */
  readonly name: string
  /** Starts a request to the upstream. */
  readonly start: RequestFunction
  /** Whether the origin is `https`, whose connection counts as made only once its handshake is done. */
  readonly secure: boolean
  /** What every request is started with: the scheme, the host to dial, the port and the agent. */
  readonly dial: RequestOptions
  /** The `Host` sent upstream. */
  readonly host: string
  /** The key and its header, or `null`. */
  readonly key: ForwardKey | null
  /** The bound on every wait on the upstream. */
  readonly answerTimeoutMs: number
  /** The cap on the forwarded body. */
  readonly maxBodyBytes: number
  /** The bounds sent to the listener. */
  readonly bounds: RouteBounds
  /** The pool, or `null` when nothing is pooled. */
  readonly pool: UpstreamPool | null
  /** The clock every bound runs on. */
  readonly clock: ServiceClock
}

// note: The defaults of an upstream's bounds: a request of a minute, and a body of 1 MiB, more than the default cap of a buffered body read since it streams.
const DEFAULT_ANSWER_TIMEOUT_MS = 60000
const DEFAULT_MAX_BODY_BYTES = 1048576

// note: The largest head the forwarder reads from an upstream, whatever the process's flags say.
const MAX_HEADER_SIZE = 16384

// note: An error code as Node's network and parser errors write one, which may go into an event bare.
const ERROR_CODE = /^[A-Z][A-Z0-9_]{1,31}$/

// note: The brackets a URL writes around an IPv6 address, which a socket is not given.
const ADDRESS_BRACKETS = /^\[|\]$/g

/**
 * Receives an error of a stream the forwarder holds and does nothing with it.
 *
 * @returns Nothing; the listener exists only so that the error has one.
 */
const ignoreError = (): undefined => undefined

/**
 * Builds what a forward answers once its exchange is over: it is released unwritten, and nothing is annotated.
 *
 * @returns A rendered 502 that no client receives.
 */
const released = (): ServiceResponse => renderFailure(httpError(502, 'upstream-closed'))

/**
 * Names a network or parser error for an event.
 *
 * @param error - What a request or an answer failed with.
 * @returns Its code when it reads as one, else `unknown`.
 */
function errorCode(error: NodeJS.ErrnoException): string {
  return ERROR_CODE.test(`${error.code}`) ? (error.code as string) : 'unknown'
}

/**
 * Reads how a request's body is framed, as the listener admitted it: a declared length above 0, chunked, or none.
 *
 * @param request - The client's request.
 * @returns The framing to send upstream.
 */
function framingOf(request: ServiceRequest): Framing {
  if (request.body.length !== null && request.body.length > 0) {
    return 'length'
  }
  return request.headers['transfer-encoding'] === undefined ? 'none' : 'chunked'
}

/**
 * Sends one request upstream and answers with what comes back. The request's head goes out with the forwarder's framing; a body waits for
 * the upstream's `100 Continue` and is then piped from the request's body stream. A final head becomes the response, its body streamed through a
 * `PassThrough`. Every wait on the upstream is bounded by `answerTimeoutMs`, and the context's abort destroys everything.
 *
 * @param target - What the step settled when it was built.
 * @param request - The client's request.
 * @param context - The exchange's context.
 * @returns A promise for the upstream's answer, or rejected with the 502, 504 or 413 the client gets.
 */
function relay(target: Target, request: ServiceRequest, context: BaseContext): Promise<ServiceResponse> {
  const { clock } = target
  const started = clock.now()
  const framing = framingOf(request)
  return createPromise<ServiceResponse>((resolve, reject) => {
    let timer: unknown = null
    let connected = false
    let done = false
    let uploaded = framing === 'none'
    let source: Readable | null = null
    let answer: IncomingMessage | null = null

    const disarm = (): void => clock.clearTimeout(timer)
    const arm = (): void => {
      disarm()
      timer = clock.setTimeout(() => fail(httpError(504, 'upstream-timeout')), target.answerTimeoutMs)
    }
    const settle = (outcome: () => void): void => {
      if (!done) {
        done = true
        disarm()
        outcome()
      }
    }
    const fail = (error: unknown): void =>
      settle(() => {
        upstream.destroy()
        reject(error)
      })
    const failUpstream = (error: Error): void => {
      if (done) {
        return
      }
      context.annotate('upstream-error', errorCode(error))
      const code = errorCode(error).startsWith('HPE_') ? 'upstream-invalid' : connected ? 'upstream-closed' : 'upstream-unreachable'
      fail(httpError(502, code))
    }
    const onUploaded = (): void => {
      uploaded = true
      arm()
    }
    // how: under pipe the forwarder never sees a write's return value; the source's pause is pipe reacting to it
    const onPause = (): void => {
      if (upstream.writableNeedDrain) {
        arm()
      }
    }

    const claim = (): void => {
      let claimed: Readable
      try {
        claimed = request.body.stream(target.maxBodyBytes)
      } catch {
        // why: the entry's check cannot see a body read after it, by a step that called next() and then read, nor judge one without the member the listener puts on a body; the throw would otherwise escape Node's parser callback, which calls this listener
        fail(httpError(500, 'body-already-read'))
        return
      }
      source = claimed
      // how: once an answer has settled the call, the rest of the upload is the client's to finish or abandon, and its failure changes nothing
      claimed.on('error', fail)
      claimed.on('pause', onPause)
      claimed.once('end', onUploaded)
      upstream.on('drain', disarm)
      upstream.once('close', () => claimed.unpipe(upstream))
      claimed.pipe(upstream)
    }

    const onAnswer = (response: IncomingMessage): void => {
      answer = response
      const status = response.statusCode as number
      disarm()
      source?.removeListener('end', onUploaded)
      source?.removeListener('pause', onPause)
      context.annotate('upstream-status', status)
      context.annotate('upstream-ms', duration(started, clock.now()))
      target.pool?.hint(response.socket, response.headers['keep-alive'] as string | undefined)
      response.on('error', ignoreError)
      response.once('close', () => context.signal.removeEventListener('abort', onAbort))
      if (!uploaded) {
        // why: a connection that carried an unfinished request is never pooled, so it is destroyed once its answer has been read
        response.once('close', () => upstream.destroy())
        if (source !== null) {
          context.annotate('upstream-early', true)
          source.unpipe(upstream)
          source.resume()
        }
      }
      const translated = responseHeaders(response.headersDistinct as Record<string, string[]>)
      const checked: ServiceResponse | null = translated === null ? null : { status, ...translated, body: null }
      if (checked === null || responseProblem(checked) !== null) {
        response.destroy()
        fail(httpError(502, 'upstream-invalid'))
        return
      }
      if (request.method === 'HEAD' || status === 204 || status === 304) {
        response.resume()
        settle(() => resolve(checked))
        return
      }
      const body = new PassThrough()
      // why: registered before the pipeline, so the client's failure is the forwarder's 502 and not the network error the pipeline would destroy the body with
      response.on('error', (error: Error) => {
        if (body.readableDidRead) {
          context.annotate('upstream-end', 'cut')
          context.annotate('upstream-error', errorCode(error))
        }
        body.destroy(httpError(502, 'upstream-closed'))
      })
      pipeline(response, body, ignoreError)
      settle(() => resolve({ ...checked, body }))
    }

    const onAbort = (): void => {
      upstream.destroy()
      answer?.destroy()
      settle(() => resolve(released()))
    }

    const upstream = target.start(
      {
        ...target.dial,
        method: request.method,
        path: request.url,
        headers: requestHeaders(request.headers, {
          method: request.method,
          host: target.host,
          client: context.client.address,
          key: target.key,
          framing,
          length: request.body.length ?? 0,
        }),
        setHost: false,
        insecureHTTPParser: false,
        maxHeaderSize: MAX_HEADER_SIZE,
      },
      onAnswer
    )
    // why: the request is destroyed in several places, some after the step returned, and an error with no listener would be uncaught
    upstream.on('error', failUpstream)
    upstream.on('socket', (socket: Socket) => {
      if (upstream.reusedSocket) {
        connected = true
        ;(target.pool as UpstreamPool).taken(socket)
      } else {
        // why: a connection whose TLS handshake fails never reached the upstream, so it is unreachable and not closed
        socket.once(target.secure ? 'secureConnect' : 'connect', () => {
          connected = true
        })
      }
    })
    upstream.on('upgrade', (_response: IncomingMessage, socket: Socket) => {
      socket.destroy()
      fail(httpError(502, 'upstream-invalid'))
    })
    context.signal.addEventListener('abort', onAbort, { once: true })
    arm()
    if (framing === 'none') {
      upstream.end()
      return
    }
    if (framing === 'length') {
      ;(upstream as StrictRequest).strictContentLength = true
    }
    upstream.once('continue', () => {
      disarm()
      claim()
    })
    upstream.flushHeaders()
  })
}

/**
 * Builds a forward step on an injected transport: the tests drive the requests it starts.
 *
 * @param upstream - The upstream and the bounds of the requests it is sent.
 * @param deps - The clock; the system clock when omitted.
 * @param transport - Starts the requests.
 * @returns The step.
 * @throws {TypeError} `Invalid forward options:` and one line per issue, none holding a value that was given.
 *
 * @example Forwarding through a transport that records each request
 * ```typescript
 * const seen: RequestOptions[] = []
 * const record: RequestFunction = (options, onResponse) => (seen.push(options), request(options, onResponse))
 * const step = createForward({ origin: 'http://127.0.0.1:9000', name: 'api' }, {}, { request: record, secureRequest: record })
 * ```
 */
export function createForward<Needs extends object = NoContext>(
  upstream: Upstream,
  deps: ForwardDeps | undefined,
  transport: ForwardTransport
): Step<Needs> {
  refuseOptions(
    'forward',
    upstreamIssues(upstream).map((found) => found.line)
  )
  const url = createURL(upstream.origin)
  const secure = url.protocol === 'https:'
  const clock = deps?.clock ?? systemClock
  const idleCloseMs = upstream.idleCloseMs ?? 0
  const pool = idleCloseMs > 0 ? createPool(secure, idleCloseMs, clock) : null
  const target: Target = freeze({
    name: upstream.name,
    secure,
    start: secure ? transport.secureRequest : transport.request,
    dial: freeze({
      protocol: url.protocol,
      hostname: url.hostname.replace(ADDRESS_BRACKETS, ''),
      port: url.port,
      agent: pool === null ? false : pool.agent,
    }),
    host: url.host,
    key: upstream.key === undefined ? null : freeze({ header: upstream.keyHeader as string, value: upstream.key.reveal() }),
    answerTimeoutMs: upstream.answerTimeoutMs ?? DEFAULT_ANSWER_TIMEOUT_MS,
    maxBodyBytes: upstream.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES,
    bounds: freeze({
      requestTimeoutMs: upstream.requestTimeoutMs,
      readIdleTimeoutMs: upstream.readIdleTimeoutMs,
      streamIdleTimeoutMs: upstream.streamIdleTimeoutMs,
    }),
    pool,
    clock,
  })
  return (request, context) => {
    context.annotate('upstream', target.name)
    // why: an abort before this step fires no event this step could hear; the exchange is over, so nothing is dialled
    if (context.signal.aborted) {
      return released()
    }
    // why: a body an earlier step took cannot be sent, and finding it only at the upstream's 100 Continue would let the upstream's answer, or its silence, decide what the client gets
    if (framingOf(request) !== 'none' && !isBodyUnread(request.body)) {
      throw httpError(500, 'body-already-read')
    }
    sendRouteBounds(context, target.bounds)
    if (request.body.length !== null && request.body.length > target.maxBodyBytes) {
      throw httpError(413, 'body-too-large')
    }
    return relay(target, request, context)
  }
}

/**
 * Builds a step that sends the request it is given to one upstream and answers with what comes back, bodies streamed both ways with
 * backpressure on both sides. The method and the target pass as received; the framing is always the forwarder's own, with `Expect: 100-continue`
 * for every body, which is claimed only on the upstream's `100 Continue`; the hop-by-hop headers are removed both ways, `Host` becomes the
 * origin's, and `X-Forwarded-For` is one entry, the client's address as this service read it. The upstream's bounds reach the listener as a
 * route's do. An upstream that cannot be reached, closes before a head or answers wrongly is a 502; one that keeps the forwarder waiting past
 * `answerTimeoutMs` is a 504; a body past `maxBodyBytes` is a 413. An upstream that refuses mid-body reaches the client when it holds its
 * connection open while it answers, as a service built on this package does; one that resets it may reach the client as a 502.
 * Nothing is retried and nothing is cached. Every request event is annotated `upstream` with the name, and with the status and the time of
 * the upstream's head when one arrived. The step must be the first to read a body: a request with a body an earlier step read is
 * answered 500 `body-already-read` at once, before any connection. A request whose client left before the step ran is not sent at all.
 *
 * @param upstream - The upstream and the bounds of the requests it is sent.
 * @param deps - The clock every bound and the pool's idle close run on; the system clock when omitted.
 * @returns The step, which never calls `next`.
 * @throws {TypeError} `Invalid forward options:` and one line per issue, none holding a value that was given.
 *
 * @example Forwarding to a service on the private network with a key of its own
 * ```typescript
 * import { asSecret } from '@hyperfrontend/server/environment'
 * import { forward } from '@hyperfrontend/server/forward'
 *
 * const runs = forward({
 *   origin: 'http://runs.svc.internal:8080',
 *   name: 'runs',
 *   plainHttpHosts: ['.svc.internal'],
 *   key: asSecret({ minLength: 32 }).read(process.env['GATEWAY_KEY'] ?? ''),
 *   keyHeader: 'x-gateway-key',
 *   maxBodyBytes: 8388608,
 * })
 * ```
 */
export function forward<Needs extends object = NoContext>(upstream: Upstream, deps?: ForwardDeps): Step<Needs> {
  return createForward(upstream, deps, { request: plainRequest, secureRequest: tlsRequest })
}
