import type { ServiceClock } from './clock'
import type { RequestCut } from './connections'
import type { Exchange } from './exchange'
import type { RouteBounds } from './route-bounds'
import { queueMicrotask } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'

/** What the ceiling reads from its exchange. */
export type CeilingExchange = Pick<Exchange, 'req' | 'outcome' | 'bounds' | 'spentMs' | 'onEnd' | 'onBounds'>

/**
 * Bounds the receipt of a whole request on the injected clock, from the request event to the request's last byte.
 * One microtask after the event the timer is armed, and only for a request still unfinished then, so a bodiless request costs no timer.
 * When it fires it cuts only a request that is still unfinished and has no outcome. A route's ceiling replaces the service's at dispatch,
 * counted from the request event, and one already passed fires before the receiver returns, under the same checks. The end of the exchange clears the timer.
 *
 * @param exchange - The exchange whose request is bounded; it must have just been created, inside Node's event.
 * @param clock - The clock the timer runs on.
 * @param cut - Cuts the request, called at most once and only with `request-timeout`.
 *
 * @example Watching every exchange a listener starts
 * ```typescript
 * const exchange = createExchange(req, res, options, clock, emit, false)
 * connections.enter(exchange.socket, exchange)
 * watchRequest(exchange, clock, (code) => connections.requestTimeout(exchange.socket, exchange, code))
 * ```
 */
export function watchRequest(exchange: CeilingExchange, clock: ServiceClock, cut: (code: RequestCut) => void): void {
  let state: 'pending' | 'armed' | 'done' = 'pending'
  let timer: unknown

  const fire = (): void => {
    state = 'done'
    if (exchange.outcome === null && !exchange.req.complete) {
      cut('request-timeout')
    }
  }

  const arm = (ceiling: number): void => {
    const left = ceiling - exchange.spentMs()
    if (left <= 0) {
      fire()
      return
    }
    state = 'armed'
    timer = clock.setTimeout(fire, left)
  }

  queueMicrotask(() => {
    // how: an exchange that ended, or a ceiling a route made fire, left the state done
    if (state !== 'pending') {
      return
    }
    // why: a bodiless request is complete by now on every release, so the common request costs no timer
    if (exchange.req.complete) {
      state = 'done'
      return
    }
    arm(exchange.bounds.requestTimeoutMs)
  })

  exchange.onBounds((changed: RouteBounds) => {
    const ceiling = changed.requestTimeoutMs
    if (ceiling === undefined || state === 'done') {
      return
    }
    if (state === 'armed') {
      clock.clearTimeout(timer)
      arm(ceiling)
    } else if (ceiling - exchange.spentMs() <= 0) {
      // how: before the arming microtask only a ceiling already passed needs the clock; any other is read when the timer is armed
      fire()
    }
  })

  exchange.onEnd(() => {
    if (state === 'armed') {
      clock.clearTimeout(timer)
    }
    state = 'done'
  })
}
