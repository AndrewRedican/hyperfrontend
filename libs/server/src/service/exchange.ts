import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import type { ResolvedClient } from './client-address'
import type { ServiceClock } from './clock'
import type { BaseContext, RouteParams, ServiceRequest, TrustedProxyHops } from './contract'
import type { Annotation, FailureEvent, RequestEvent, RequestOutcome } from './events'
import type { BodyControl } from './request-body'
import type { RouteBounds } from './route-bounds'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { create, entries, freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { resolveHops } from './client-address'
import { checkAnnotation, copyAnnotations, duration, emitEvent, errorName, failureCause } from './events'
import { isFailureCode } from './http-error'
import { createRequestBody } from './request-body'
import { canonicalTarget, queryView } from './request-target'
import { ROUTE_BOUND_NAMES, ROUTE_BOUNDS, readRouteBounds } from './route-bounds'

/** The service options one exchange reads. */
export interface ExchangeOptions {
  /** The cap of the body's buffering readers when a call gives none, in bytes. */
  readonly bodyBytes: number
  /** How many forwarding hops are believed when the client's address is read: a number, or a function that chooses per request. */
  readonly trustedProxyHops: TrustedProxyHops
  /** The service's ceiling on receiving a whole request once its head has arrived, in milliseconds. */
  readonly requestTimeoutMs: number
  /** The service's bound on a silence of the client while the listener reads a body, in milliseconds. */
  readonly readIdleTimeoutMs: number
  /** The service's bound on a silence of a stream body while nothing else is waited on, in milliseconds. */
  readonly streamIdleTimeoutMs: number
}

/** The three bounds in force for one exchange: the service's, each replaced by its route's once a router dispatched. */
export type ExchangeBounds = Readonly<Required<RouteBounds>>

/** One request and its response, from Node's `request` event to the first `close` of the response or of its socket. */
export interface Exchange {
  /** Node's request, which the writer reads `method` and `complete` from. */
  readonly req: IncomingMessage
  /** Node's response, which the writer writes to. */
  readonly res: ServerResponse
  /** The connection's socket, taken from the request when the exchange started; the response has none while it is queued behind an earlier one. */
  readonly socket: Socket
  /** The request steps receive, or `null` when the target was refused and no step may run. */
  readonly request: ServiceRequest | null
  /** The base context steps receive. */
  readonly context: BaseContext
  /** Whether the request arrived with `Expect: 100-continue`, so that its first body read answers `100 Continue`. */
  readonly expectsContinue: boolean
  /** Whether the exchange has ended. It turns `true` before the callbacks of `onEnd` run. */
  readonly ended: boolean
  /** How the exchange ended, or `null` while nothing has decided it. */
  readonly outcome: RequestOutcome | null
  /** The status that was noted, or 0 while no head was written. */
  readonly status: number
  /** The bounds in force, read anew on each access, since a route replaces them at dispatch. */
  readonly bounds: ExchangeBounds
  /** The listener's control of the request body: whether it waits on the client, and the discard. A refused target has a body that is never taken. */
  readonly reading: BodyControl
  /** What the request's trusted hops resolved to: the address steps see, or the failure of the service's hop function, which the listener answers before any step. */
  readonly hops: ResolvedClient
  /**
   * Measures the time since the request event, on the injected clock.
   *
   * @returns Whole milliseconds, never negative.
   */
  spentMs(): number
  /**
   * Registers a callback for a route's bounds. It runs, with the bounds that changed, each time the receiver on the context replaces at least one bound by another value, and never once the exchange has ended. A callback must not throw.
   *
   * @param callback - What to run with the bounds that changed.
   */
  onBounds(callback: (changed: RouteBounds) => void): void
  /**
   * Decides how the exchange ended, once: the first cause wins and a later one changes nothing. Every cause but `sent` aborts the context's signal.
   *
   * @param outcome - What ended the exchange.
   * @returns `true` when this call decided the outcome, `false` when an earlier one had.
   */
  settleOutcome(outcome: RequestOutcome): boolean
  /**
   * Records the status of a head that was written for this exchange, for its request event.
   *
   * @param status - The status code on the wire.
   */
  noteStatus(status: number): void
  /**
   * Emits a failure event for a fault the listener met in this exchange: the code, the error's name, and the method with the route or the path.
   * It emits nothing once an outcome is settled, since the first cause wins and what follows it is not reported; so a fault is
   * reported before the outcome it leads to is settled. What a step reports through the context is emitted whenever it is called.
   *
   * @param code - One of the package's own failure codes.
   * @param error - What went wrong; only its name reaches the event.
   */
  failure(code: string, error: unknown): void
  /**
   * Registers a callback for the end of the exchange. Callbacks run once, in the order registered, after the outcome is
   * settled and before the request event is emitted. One registered after the end runs at once. A callback must not throw.
   *
   * @param callback - What to run when the exchange ends.
   * @returns A function that takes the callback back, for a wait that is over before the exchange is.
   */
  onEnd(callback: () => void): () => void
  /**
   * Ends the exchange as `sent` before its response closes: the writer's call once the answer's last byte went to the socket and the response's
   * own end is held back for a request still arriving. The outcome is settled, the duration taken, the callbacks of `onEnd` run and the request event
   * emitted now; the response's later close changes nothing. It does nothing to an exchange that has ended.
   */
  complete(): void
}

/**
 * Receives an error of the request or of the response and does nothing with it.
 *
 * @returns Nothing; the listener exists only so that the error has one.
 */
const ignoreError = (): undefined => undefined

// note: The control of a body that is never read: a refused target's, since no step runs for it.
const UNREAD: BodyControl = /*#__PURE__*/ freeze({
  waiting: false,
  waits: 0,
  continued: false,
  discard: () => undefined,
  watch: () => undefined,
})

/**
 * Copies Node's header object so that steps cannot pass state to each other through it.
 *
 * @param headers - The lower-cased headers of the request.
 * @returns A frozen copy without a prototype, the array of a repeated header copied and frozen too.
 */
function copyHeaders(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const copy = create(null) as IncomingHttpHeaders
  for (const [name, value] of entries(headers)) {
    copy[name] = isArray(value) ? (freeze([...value]) as string[]) : value
  }
  return freeze(copy)
}

/**
 * Starts the exchange of one request: copies the headers once, resolves the client's address from them, canonicalises the target, builds the frozen request and context steps receive,
 * gives the request and the response an error listener, and waits for the first `close` of the response or of its socket.
 * At that end, which is handled once, it removes both listeners, settles the outcome (`sent` when the response had finished,
 * else `client-closed`), runs the callbacks of `onEnd` and emits the one request event.
 * The context carries, under a registered symbol, the receiver a router hands its route's bounds to; the exchange then holds those in place of the service's.
 *
 * @param req - Node's request, as the `request` or `checkContinue` event hands it over.
 * @param res - Node's response of the same event.
 * @param options - The body cap, the trusted hops and the three request and stream bounds of the service. A hop function is called once, with the copy of the headers.
 * @param clock - The clock the duration is measured on.
 * @param emit - Where the exchange's events go. It is called through a guard, so a sink that throws or rejects is ignored.
 * @param expectsContinue - Whether the request arrived through `checkContinue`.
 * @returns The exchange, frozen.
 *
 * @example Starting an exchange and answering it behind the boundary
 * ```typescript
 * const bounds = { requestTimeoutMs: 60000, readIdleTimeoutMs: 60000, streamIdleTimeoutMs: 60000 }
 * const exchange = createExchange(req, res, { bodyBytes: 65536, trustedProxyHops: 0, ...bounds }, systemClock, deps.report ?? (() => undefined), false)
 * const run = (): StepResult => {
 *   if (exchange.request === null) throw httpError(400, 'malformed-target')
 *   return runPipeline(steps, exchange.request, exchange.context)
 * }
 * const response = await settle(run, exchange.context)
 * ```
 */
export function createExchange(
  req: IncomingMessage,
  res: ServerResponse,
  options: ExchangeOptions,
  clock: ServiceClock,
  emit: (event: RequestEvent | FailureEvent) => void,
  expectsContinue: boolean
): Exchange {
  const started = clock.now()
  // why: one frozen copy for every exchange, a refused one included, is what the hop function judges and what steps read, so the two cannot disagree
  const headers = copyHeaders(req.headers)
  const socket = req.socket
  const hops = resolveHops(options.trustedProxyHops, headers, socket.remoteAddress)
  const method = req.method as string
  const target = canonicalTarget(req.url as string)
  const controller = new AbortController()
  const annotations = createMap<string, Annotation>()
  const callbacks = createSet<() => void>()
  let route: string | null = null
  let outcome: RequestOutcome | null = null
  let status = 0
  let ended = false
  let emitted = false
  let request: ServiceRequest | null = null
  let reading = UNREAD
  const bounds: { -readonly [Name in keyof ExchangeBounds]: number } = {
    requestTimeoutMs: options.requestTimeoutMs,
    readIdleTimeoutMs: options.readIdleTimeoutMs,
    streamIdleTimeoutMs: options.streamIdleTimeoutMs,
  }
  const boundsCallbacks: ((changed: RouteBounds) => void)[] = []

  // how: the route name stands in for the path as soon as a route claimed the request, and a refused target has neither
  const place = (): Pick<RequestEvent, 'method' | 'route' | 'path'> => ({
    method,
    route,
    path: route === null && target !== null ? target.path : null,
  })

  const emitFailure = (code: string, error: unknown, cause: Pick<FailureEvent, 'cause'>): void =>
    emitEvent(emit, freeze({ type: 'failure', code, name: errorName(error), ...place(), ...cause }))

  const failure = (code: string, error: unknown): void => {
    // why: once something decided how the exchange ended, what the listener meets afterwards is a consequence of that end, not a fault to log
    if (outcome === null) {
      emitFailure(code, error, failureCause(error))
    }
  }

  const receive = (value: unknown): void => {
    if (ended) {
      return
    }
    const given = readRouteBounds(value)
    const changed: Record<string, number> = {}
    for (const name of ROUTE_BOUND_NAMES) {
      const bound = given[name]
      if (bound !== undefined && bound !== bounds[name]) {
        bounds[name] = bound
        changed[name] = bound
      }
    }
    if (keys(changed).length > 0) {
      const frozen = freeze(changed)
      boundsCallbacks.forEach((callback) => callback(frozen))
    }
  }

  const settleOutcome = (cause: RequestOutcome): boolean => {
    if (outcome !== null) {
      return false
    }
    outcome = cause
    if (cause !== 'sent') {
      controller.abort()
    }
    return true
  }

  const onEnd = (callback: () => void): (() => void) => {
    if (ended) {
      callback()
    } else {
      callbacks.add(callback)
    }
    return () => void callbacks.delete(callback)
  }

  const end = (): void => {
    // why: Node closes a response from its own listener on the socket, so the second close can arrive while the first is still being delivered
    if (ended) {
      return
    }
    // why: a kept-alive connection would otherwise gather one listener per request it carried
    res.removeListener('close', end)
    socket.removeListener('close', end)
    settleOutcome(res.writableFinished ? 'sent' : 'client-closed')
    ended = true
    callbacks.forEach((callback) => callback())
    callbacks.clear()
    emitted = true
    emitEvent(
      emit,
      freeze({
        type: 'request',
        ...place(),
        status,
        outcome: outcome as RequestOutcome,
        durationMs: duration(started, clock.now()),
        annotations: copyAnnotations(annotations),
      })
    )
  }

  const context: BaseContext = freeze({
    signal: controller.signal,
    client: freeze({ address: 'address' in hops ? hops.address : '' }),
    annotate: (name: string, value: Annotation): void => {
      checkAnnotation(name, value)
      if (emitted) {
        return
      }
      if (name === 'route') {
        route = `${value}`
      } else {
        annotations.set(name, value)
      }
    },
    report: (code: string, error: unknown): void => {
      if (!isFailureCode(code)) {
        throw createTypeError('report: the code must be lower-case words joined by hyphens.')
      }
      // why: every HttpError carries one name, so a reported one says which code it is, and a fault the listener met itself has none to say
      emitFailure(code, error, failureCause(error))
    },
    [ROUTE_BOUNDS]: receive,
  })

  const exchange: Exchange = freeze({
    req,
    res,
    socket,
    context,
    expectsContinue,
    hops,
    settleOutcome,
    failure,
    onEnd,
    complete: (): void => {
      settleOutcome('sent')
      end()
    },
    noteStatus: (written: number): void => {
      status = written
    },
    spentMs: (): number => duration(started, clock.now()),
    onBounds: (callback: (changed: RouteBounds) => void): void => void boundsCallbacks.push(callback),
    get bounds(): ExchangeBounds {
      return freeze({ ...bounds })
    },
    get reading(): BodyControl {
      return reading
    },
    get request(): ServiceRequest | null {
      return request
    },
    get ended(): boolean {
      return ended
    },
    get outcome(): RequestOutcome | null {
      return outcome
    },
    get status(): number {
      return status
    },
  })

  if (target !== null) {
    const parts = createRequestBody(req, res, exchange, options.bodyBytes)
    reading = parts.control
    request = freeze({
      method,
      url: req.url as string,
      headers,
      path: target.path,
      query: queryView(target.query),
      params: freeze(create(null) as RouteParams),
      body: parts.body,
    })
  }

  // why: an error of either with no listener would be an uncaught exception, and between a handler's return and the writer nothing else listens
  req.on('error', ignoreError)
  res.on('error', ignoreError)
  res.on('close', end)
  socket.on('close', end)
  return exchange
}
