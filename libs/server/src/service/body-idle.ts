import type { ServiceClock } from './clock'
import type { RequestCut } from './connections'
import type { Exchange } from './exchange'
import type { RouteBounds } from './route-bounds'
import { duration } from './events'

/** What the body idle bound reads from its exchange. */
export type BodyIdleExchange = Pick<Exchange, 'res' | 'reading' | 'bounds' | 'onEnd' | 'onBounds'>

/**
 * Bounds each silence of the client while the listener waits on it for the request body: the timer runs while the body's control says the
 * listener waits, starts again with every chunk that has a byte, and stops when the wait ends. A silence past the bound cuts the request,
 * unless the response had no socket when the timer started or has none now: Node stops reading a connection whose earlier response is
 * backed up, so that silence may be the server's, and the timer only starts again. A route's bound replaces the service's during a silence,
 * counted from the silence's start, and one already passed fires before the receiver returns, under the same checks.
 *
 * @param exchange - The exchange whose body is watched.
 * @param clock - The clock the timer runs on.
 * @param cut - Cuts the request, called only with `request-idle`.
 *
 * @example Watching every exchange a listener starts
 * ```typescript
 * const exchange = createExchange(req, res, options, clock, emit, false)
 * connections.enter(exchange.socket, exchange)
 * watchBody(exchange, clock, (code) => connections.requestTimeout(exchange.socket, exchange, code))
 * ```
 */
export function watchBody(exchange: BodyIdleExchange, clock: ServiceClock, cut: (code: RequestCut) => void): void {
  const { res, reading } = exchange
  let timer: unknown
  let running = false
  let since = 0
  let owned = false

  const stop = (): void => {
    if (running) {
      running = false
      clock.clearTimeout(timer)
    }
  }

  const set = (ms: number): void => {
    running = true
    timer = clock.setTimeout(fire, ms)
  }

  const start = (): void => {
    stop()
    since = clock.now()
    owned = res.socket !== null
    set(exchange.bounds.readIdleTimeoutMs)
  }

  /**
   * Ends a period: nothing once the wait is over, a new period for a response that was or is queued, else the cut.
   */
  function fire(): void {
    running = false
    if (!reading.waiting) {
      return
    }
    // why: a queued response waits for the server's own earlier one, and a connection Node stopped reading is no silence of the client's
    if (!owned || res.socket === null) {
      start()
      return
    }
    cut('request-idle')
  }

  reading.watch((chunk) => {
    if (!reading.waiting) {
      stop()
    } else if (chunk || !running) {
      start()
    }
  })

  exchange.onBounds((changed: RouteBounds) => {
    const bound = changed.readIdleTimeoutMs
    if (bound === undefined || !running) {
      return
    }
    stop()
    const left = bound - duration(since, clock.now())
    if (left <= 0) {
      fire()
    } else {
      set(left)
    }
  })

  exchange.onEnd(stop)
}
