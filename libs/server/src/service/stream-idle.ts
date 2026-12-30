import type { ServiceClock } from './clock'
import type { Exchange } from './exchange'

/** What the stream idle bound reads from its exchange. */
export type StreamIdleExchange = Pick<Exchange, 'reading' | 'bounds'>

/** The timer on a stream body's silence, which the pump starts and stops. */
export interface StreamIdle {
  /** Starts a period of the exchange's stream bound, noting whether the listener waits on the client for the body and how many such waits began; a running period is stopped first. */
  start(): void
  /** Stops the running period, if any. */
  stop(): void
}

/**
 * Builds the timer on a stream body's silence. A period that passes cuts only when the listener waited on the client for the request body
 * neither at its start nor at its end and began no such wait during it; otherwise the period starts again. So the client's upload, which the
 * request ceiling and the body idle bound watch, never makes the source look silent, and a body the service's own reader holds back does not hide a stalled source.
 *
 * @param exchange - The exchange whose response the stream answers; its bound is read at the start of each period.
 * @param clock - The clock the periods run on.
 * @param idle - Called once a period cuts. It is not called again unless the timer is started again.
 * @returns The timer, stopped.
 *
 * @example Bounding the source of a pump
 * ```typescript
 * const silence = streamIdle(exchange, clock, () => settle({ error: createError('stream-idle'), code: 'stream-idle' }))
 * silence.start() // at the pump's start, and again after each chunk the response took
 * silence.stop() // while the writer waits for the client to take bytes
 * ```
 */
export function streamIdle(exchange: StreamIdleExchange, clock: ServiceClock, idle: () => void): StreamIdle {
  const { reading } = exchange
  let timer: unknown
  let running = false
  let waitedAtStart = false
  let waitsAtStart = 0

  const stop = (): void => {
    if (running) {
      running = false
      clock.clearTimeout(timer)
    }
  }

  const start = (): void => {
    stop()
    waitedAtStart = reading.waiting
    waitsAtStart = reading.waits
    running = true
    timer = clock.setTimeout(() => {
      running = false
      if (waitedAtStart || reading.waiting || reading.waits !== waitsAtStart) {
        start()
      } else {
        idle()
      }
    }, exchange.bounds.streamIdleTimeoutMs)
  }

  return { start, stop }
}
