import type { Socket } from 'node:net'
import type { ServiceClock } from '../service/clock'
import { Agent as HttpAgent } from 'node:http'
import { Agent as HttpsAgent } from 'node:https'
import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createWeakMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/weak-map'
import { createWeakSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/weak-set'

/** The connections one forward step keeps to its upstream, each closed on the injected clock once it has idled long enough. */
export interface UpstreamPool {
  /** The agent every request of the step is made with. */
  readonly agent: HttpAgent
  /**
   * Notes the keep-alive hint of an answer read on a socket, for the idle close that follows it.
   *
   * @param socket - The socket the answer came on.
   * @param keepAlive - The answer's `Keep-Alive` header, if it has one.
   */
  hint(socket: Socket, keepAlive: string | undefined): void
  /**
   * Notes that a pooled socket was taken by a request, which stops its idle close.
   *
   * @param socket - The socket taken.
   */
  taken(socket: Socket): void
}

// note: The timeout of a `Keep-Alive` hint, in whole seconds.
const HINT = /(?:^|[\s,;])timeout\s*=\s*([0-9]{1,9})(?:$|[\s,;])/i

/**
 * Reads how long an upstream lets a connection idle by its `Keep-Alive: timeout=N` hint, a second less than it says, so the forwarder never
 * writes to a connection the upstream is closing.
 *
 * @param keepAlive - The answer's `Keep-Alive` header.
 * @returns `(N - 1) * 1000` milliseconds, or `null` without a hint.
 *
 * @example Reading a hint of five seconds
 * ```typescript
 * hintMs('timeout=5, max=100') // 4000
 * hintMs('max=100') // null
 * ```
 */
export function hintMs(keepAlive: string | undefined): number | null {
  const found = HINT.exec(keepAlive ?? '')
  return found === null ? null : (parseInt(found[1] as string, 10) - 1) * 1000
}

/**
 * Builds the pool of one forward step: an agent that keeps connections alive with no cap, and an idle close on the injected clock. When a
 * socket is freed a timer is set for it, of `idleCloseMs` or less when the upstream's own keep-alive hint is shorter, and the socket is
 * destroyed when it fires; a hint of one second or less destroys it at once. The timer is cleared when the socket is taken again and when it
 * closes. Node's agent lowers its idle time by such a hint only when its own timeout is set, which this one is not, so the hint is read here.
 *
 * @param secure - Whether the upstream is an `https` origin.
 * @param idleCloseMs - The longest a socket may idle, above 0.
 * @param clock - The clock the idle close runs on.
 * @returns The pool, frozen.
 *
 * @example Pooling connections to a private upstream for three seconds
 * ```typescript
 * const pool = createPool(false, 3000, systemClock)
 * const upstreamRequest = request({ ...target, agent: pool.agent }, (answer) => pool.hint(answer.socket, answer.headers['keep-alive']))
 * ```
 */
export function createPool(secure: boolean, idleCloseMs: number, clock: ServiceClock): UpstreamPool {
  const agent = secure ? new HttpsAgent({ keepAlive: true }) : new HttpAgent({ keepAlive: true })
  const hints = createWeakMap<Socket, number>()
  const timers = createWeakMap<Socket, unknown>()
  const watched = createWeakSet<Socket>()

  const stop = (socket: Socket): void => {
    clock.clearTimeout(timers.get(socket))
    timers.delete(socket)
  }

  agent.on('free', (socket: Socket) => {
    const delay = min(idleCloseMs, hints.get(socket) ?? idleCloseMs)
    hints.delete(socket)
    if (delay <= 0) {
      socket.destroy()
      return
    }
    timers.set(
      socket,
      clock.setTimeout(() => {
        timers.delete(socket)
        socket.destroy()
      }, delay)
    )
    // why: a socket is freed after every answer it carries, and one listener per socket is enough
    if (!watched.has(socket)) {
      watched.add(socket)
      socket.once('close', () => stop(socket))
    }
  })

  return freeze({
    agent,
    hint: (socket: Socket, keepAlive: string | undefined): void => {
      const ms = hintMs(keepAlive)
      if (ms !== null) {
        hints.set(socket, ms)
      }
    },
    taken: stop,
  })
}
