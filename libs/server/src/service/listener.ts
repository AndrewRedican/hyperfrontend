import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import type { RequestCut } from './connections'
import type { Step, StepResult } from './contract'
import type { FailureEvent, RequestEvent } from './events'
import type { Exchange, ExchangeOptions } from './exchange'
import type { WriteLimits } from './response-writer'
import type { ServiceDeps } from './service'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { queueMicrotask } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { repeatsCredential, repeatsHost } from '../repeated-credential'
import { watchBody } from './body-idle'
import { systemClock } from './clock'
import { createConnections } from './connections'
import { emitEvent, errorName } from './events'
import { createExchange } from './exchange'
import { httpError } from './http-error'
import { runPipeline, settle } from './pipeline'
import { watchRequest } from './request-ceiling'
import { framingRefusal } from './request-framing'
import { writeResponse } from './response-writer'

/** The bounds of a service that one exchange reads: the body cap, the trusted hops, the request and stream bounds, and the write bound. */
export type ListenerOptions = ExchangeOptions & WriteLimits

/** The injectable boundaries a listener reads: the clock and the event sink. */
export type ListenerDeps = Pick<ServiceDeps, 'clock' | 'report'>

/** Everything a server needs wired to serve a pipeline: one function per event, and the shutdown of its connections. */
export interface ServiceListener {
  /**
   * Handles Node's `request` event: starts the exchange, runs the pipeline and writes its answer.
   *
   * @param req - Node's request.
   * @param res - Node's response.
   */
  request(req: IncomingMessage, res: ServerResponse): void
  /**
   * Handles Node's `checkContinue` event: the same as a request, whose first body read answers `100 Continue`.
   *
   * @param req - Node's request, which carries `Expect: 100-continue`.
   * @param res - Node's response.
   */
  checkContinue(req: IncomingMessage, res: ServerResponse): void
  /**
   * Handles Node's `checkExpectation` event, which HTTP/1.1 requests with an `Expect` value other than `100-continue` arrive through:
   * the exchange is started and answered 417 `expectation-failed` through the boundary and the writer, and no step runs.
   *
   * @param req - Node's request.
   * @param res - Node's response.
   */
  checkExpectation(req: IncomingMessage, res: ServerResponse): void
  /**
   * Handles Node's `connection` event: tracks the socket until it closes.
   *
   * @param socket - The socket of a connection the server just accepted.
   */
  connection(socket: Socket): void
  /**
   * Handles Node's `clientError` event: answers and reports a protocol error, drops a client that left, and closes the socket either way.
   *
   * @param error - The error as Node hands it over.
   * @param socket - The socket the error belongs to.
   */
  clientError(error: Error, socket: Socket): void
  /**
   * Handles an `error` event of the server itself after the bind: reports it as a `server-error` failure and does nothing else.
   *
   * @param error - What the server failed with; only its name reaches the event.
   */
  serverError(error: Error): void
  /**
   * Shuts the connections down: idle ones at once, busy ones when their last exchange ends, and whatever is left when the grace runs out.
   *
   * @param graceMs - How long exchanges in flight may run on, in milliseconds on the injected clock.
   * @returns A promise that resolves when every tracked socket has closed. It never rejects.
   */
  drain(graceMs: number): Promise<void>
}

/**
 * Stands in for the pipeline of a request whose target was refused, so that the refusal passes the same boundary and writer as any answer.
 *
 * @throws {HttpError} Always, the 400 of a malformed target.
 */
function refuseTarget(): never {
  throw httpError(400, 'malformed-target')
}

/**
 * Stands in for the pipeline of a request that carries `Authorization` or `Proxy-Authorization` more than once, so that the refusal passes the same boundary and writer as any answer.
 *
 * @throws {HttpError} Always, the 400 of a repeated credential.
 */
function refuseCredential(): never {
  throw httpError(400, 'repeated-credential')
}

/**
 * Stands in for the pipeline of a request whose expectation Node.js does not know, so that the refusal passes the same boundary and writer as any answer.
 *
 * @throws {HttpError} Always, the 417 of an unknown expectation.
 */
function refuseExpectation(): never {
  throw httpError(417, 'expectation-failed')
}

/**
 * Stands in for the pipeline of a request that carries `Host` more than once, so that the refusal passes the same boundary and writer as any answer.
 *
 * @throws {HttpError} Always, the 400 of a repeated host.
 */
function refuseHost(): never {
  throw httpError(400, 'repeated-host')
}

/**
 * Stands in for the pipeline of a request whose transfer coding is anything but plain chunked.
 *
 * @throws {HttpError} Always, the 501 of an unsupported transfer coding.
 */
function refuseCoding(): never {
  throw httpError(501, 'unsupported-transfer-coding')
}

/**
 * Stands in for the pipeline of an HTTP/1.0 request that sends `Transfer-Encoding`.
 *
 * @throws {HttpError} Always, the 400 of malformed framing.
 */
function refuseFraming(): never {
  throw httpError(400, 'malformed-framing')
}

/**
 * Stands in for the pipeline of a request whose hop function failed: no step may see an address the service could not read.
 *
 * @throws {HttpError} Always, the 500 of a failed hop function.
 */
function refuseHops(): never {
  throw httpError(500, 'trusted-hops-invalid')
}

// note: The least time between two failure events of a failing hop function, on the injected clock; how many failed is read from the request lines.
const HOPS_FAILURE_EVERY_MS = 60000

/** How a request reached the listener: Node's plain event, `checkContinue`, or `checkExpectation`. */
type Arrival = 'request' | 'continue' | 'expectation'

/**
 * Builds the listeners of a service: the flow of one exchange from Node's event to the written response, and the
 * registry of connections behind the shutdown. The exchange, its listeners and its bounds are made inside Node's event, and no step runs there:
 * the pipeline starts one microtask later, so that the boundary holds a stream a handler returns before any failure scheduled through
 * `process.nextTick`, a child's failure to spawn for one, can reach it. Nothing is written inside the event either: the answer goes out
 * when Node knows whether the request was received completely.
 * Each exchange is watched by the request ceiling and the body idle bound, on the injected clock; both cut through the registry with 408.
 * These requests are refused before any step runs, in this order: an HTTP/1.1 request with an `Expect` value Node.js does not know, with 417 and the failure code
 * `expectation-failed`, whatever else is wrong with it; one whose target is malformed, with 400 `malformed-target`;
 * one that carries `Authorization` or `Proxy-Authorization` more than once, with 400 `repeated-credential`; one that carries `Host` more than once,
 * with 400 `repeated-host`; one whose `Transfer-Encoding` is anything but plain `chunked`, with 501 `unsupported-transfer-coding`, and one that
 * sends `Transfer-Encoding` over HTTP/1.0, with 400 `malformed-framing`; and one whose hop function failed, with 500 `trusted-hops-invalid`,
 * reported by one failure event at most every 60000 ms of the injected clock.
 * Node hands a step only the first of two such headers, so a step would judge one credential or host where a proxy in front may have judged the other.
 * A request that arrives on a connection whose earlier head said `Connection: close` runs no step and is answered nothing: it ends as `client-closed`
 * with the annotation `failure=connection-closing` when the connection closes.
 *
 * @param steps - The pipeline, outermost first. A request no step answers gets 404.
 * @param options - The body cap, the trusted hops, the request and stream bounds and the write bound of the service.
 * @param deps - The clock, the system one when omitted, and the event sink, silence when omitted.
 * @returns The listeners, frozen, each a closure that can be handed to `server.on` unbound.
 *
 * @example Wiring a server by hand
 * ```typescript
 * const bounds = { requestTimeoutMs: 60000, readIdleTimeoutMs: 60000, streamIdleTimeoutMs: 60000, writeIdleTimeoutMs: 30000 }
 * const listener = createServiceListener(steps, { bodyBytes: 65536, trustedProxyHops: 0, ...bounds }, {})
 * const server = createServer({ requestTimeout: 0 }, listener.request)
 * server.on('checkContinue', listener.checkContinue)
 * server.on('checkExpectation', listener.checkExpectation)
 * server.on('connection', listener.connection)
 * server.on('clientError', listener.clientError)
 * server.listen(8080, () => server.on('error', listener.serverError))
 * // later: stop accepting, then let requests in flight finish within ten seconds
 * server.close()
 * await listener.drain(10000)
 * ```
 */
export function createServiceListener(steps: readonly Step[], options: ListenerOptions, deps: ListenerDeps): ServiceListener {
  const clock = deps.clock ?? systemClock
  const emit = (event: RequestEvent | FailureEvent): void => emitEvent(deps.report, event)
  const connections = createConnections(clock, emit)
  let hopsReported: number | null = null

  // why: a hop function that fails fails every request it sees, so its failure is told once a minute and counted by the request lines
  const reportHops = (exchange: Exchange, error: unknown): void => {
    const now = clock.now()
    if (hopsReported === null || now - hopsReported >= HOPS_FAILURE_EVERY_MS) {
      hopsReported = now
      exchange.failure('trusted-hops-invalid', error)
    }
  }

  const handle =
    (arrival: Arrival) =>
    (req: IncomingMessage, res: ServerResponse): void => {
      const exchange = createExchange(req, res, options, clock, emit, arrival === 'continue')
      connections.enter(exchange.socket, exchange)
      const cut = (code: RequestCut): void => connections.requestTimeout(exchange.socket, exchange, code)
      watchRequest(exchange, clock, cut)
      watchBody(exchange, clock, cut)
      const { request, context } = exchange
      const admitted = (): (() => StepResult) => {
        if (arrival === 'expectation') {
          return refuseExpectation
        }
        if (request === null) {
          return refuseTarget
        }
        if (repeatsCredential(req.rawHeaders)) {
          return refuseCredential
        }
        if (repeatsHost(req.rawHeaders)) {
          return refuseHost
        }
        const framing = framingRefusal(req)
        if (framing !== null) {
          return framing === 'malformed-framing' ? refuseFraming : refuseCoding
        }
        const { hops } = exchange
        if ('error' in hops) {
          reportHops(exchange, hops.error)
          return refuseHops
        }
        return (): StepResult => runPipeline(steps, request, context)
      }
      // why: Node dispatches a request pipelined behind an answer that closes the connection, and its steps would run for a request never answered
      if (connections.marked(exchange.socket)) {
        context.annotate('failure', 'connection-closing')
        exchange.settleOutcome('client-closed')
        return
      }
      const run = admitted()
      // why: a handler's synchronous part would run inside Node's event, where a spawn that fails reports through process.nextTick before the boundary holds the stream it fed
      queueMicrotask(() => {
        // why: inside Node's event the request never counts as complete, so an answer written there would close a connection it has no reason to close
        void settle(run, context).then((response) =>
          writeResponse(exchange, response, options, clock, () => connections.closing(exchange.socket, exchange), {
            mark: () => connections.mark(exchange.socket),
            hold: () => connections.hold(exchange.socket),
          })
        )
      })
    }

  return freeze({
    request: handle('request'),
    checkContinue: handle('continue'),
    checkExpectation: handle('expectation'),
    connection: connections.connection,
    clientError: connections.clientError,
    serverError: (error: Error): void =>
      emit(freeze({ type: 'failure', code: 'server-error', name: errorName(error), method: null, route: null, path: null })),
    drain: connections.drain,
  })
}
