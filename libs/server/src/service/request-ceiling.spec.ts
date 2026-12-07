import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import type { RequestCut } from './connections'
import type { RouteBounds } from './route-bounds'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { handClock } from './__test-utils__/hand-clock'
import { SERVICE_BOUNDS } from './__test-utils__/service-bounds'
import { createConnections } from './connections'
import { createExchange } from './exchange'
import { watchRequest } from './request-ceiling'
import { sendRouteBounds } from './route-bounds'

/** A stand-in exchange whose state a spec sets by hand. */
interface FakeExchange {
  /** The fields the ceiling reads. */
  readonly state: { complete: boolean; outcome: string | null; spent: number; ceiling: number }
  /** Every cut the watcher asked for. */
  readonly cuts: RequestCut[]
  /** The hand clock the watcher runs on. */
  readonly clock: ReturnType<typeof handClock>
  /** How many times the watcher read the clock. */
  readonly reads: () => number
  /** Replaces the ceiling as a router's receiver would. */
  replace(bounds: RouteBounds): void
  /** Ends the exchange. */
  end(): void
}

/**
 * Starts the ceiling's watch over a stand-in exchange.
 *
 * @param complete - Whether the request is complete one microtask after the event.
 * @returns The stand-in and what the watcher did.
 */
const watching = (complete = false): FakeExchange => {
  const clock = handClock()
  let reads = 0
  const counted = { ...clock, now: () => ((reads += 1), clock.now()) }
  const state = { complete: false, outcome: null as string | null, spent: 0, ceiling: 60000 }
  const ends: (() => void)[] = []
  const replaced: ((changed: RouteBounds) => void)[] = []
  const cuts: RequestCut[] = []
  const exchange = {
    req: {
      get complete(): boolean {
        return state.complete
      },
    },
    get outcome(): string | null {
      return state.outcome
    },
    get bounds() {
      return { ...SERVICE_BOUNDS, requestTimeoutMs: state.ceiling }
    },
    spentMs: () => state.spent,
    onEnd: (callback: () => void) => (ends.push(callback), () => undefined),
    onBounds: (callback: (changed: RouteBounds) => void) => void replaced.push(callback),
  }
  watchRequest(exchange as never, counted, (code) => void cuts.push(code))
  state.complete = complete
  return {
    state,
    cuts,
    clock,
    reads: () => reads,
    replace: (bounds) => {
      state.ceiling = bounds.requestTimeoutMs ?? state.ceiling
      replaced.forEach((callback) => callback(bounds))
    },
    end: () => ends.forEach((callback) => callback()),
  }
}

describe('watchRequest arming', () => {
  it('starts no timer for a request complete one microtask after its event', async () => {
    const fake = watching(true)
    await flushPromises()
    expect(fake.clock.pending()).toEqual([])
  })

  it('starts one timer of the service ceiling for a request still unfinished then', async () => {
    const fake = watching()
    await flushPromises()
    expect(fake.clock.pending()).toEqual([60000])
  })

  it('starts it for the ceiling less the time already spent', async () => {
    const fake = watching()
    fake.state.spent = 250
    await flushPromises()
    expect(fake.clock.pending()).toEqual([59750])
  })

  it('starts no timer when the exchange ended inside that microtask', async () => {
    const fake = watching()
    fake.end()
    await flushPromises()
    expect(fake.clock.pending()).toEqual([])
  })

  it('cuts at once when the ceiling had passed by the time it would be armed', async () => {
    const fake = watching()
    fake.state.spent = 60000
    await flushPromises()
    expect({ cuts: fake.cuts, pending: fake.clock.pending() }).toEqual({ cuts: ['request-timeout'], pending: [] })
  })

  it('never reads the clock itself', async () => {
    const fake = watching()
    await flushPromises()
    fake.replace({ requestTimeoutMs: 1000 })
    fake.clock.advance(1000)
    expect(fake.reads()).toBe(0)
  })
})

describe('watchRequest firing', () => {
  it('cuts an unfinished request without an outcome, once, under request-timeout', async () => {
    const fake = watching()
    await flushPromises()
    fake.clock.advance(120000)
    expect(fake.cuts).toEqual(['request-timeout'])
  })

  it('fires into nothing when the request completed meanwhile', async () => {
    const fake = watching()
    await flushPromises()
    fake.state.complete = true
    fake.clock.advance(60000)
    expect(fake.cuts).toEqual([])
  })

  it('fires into nothing when the exchange has an outcome', async () => {
    const fake = watching()
    await flushPromises()
    fake.state.outcome = 'write-stalled'
    fake.clock.advance(60000)
    expect(fake.cuts).toEqual([])
  })

  it('clears its timer at the end of the exchange', async () => {
    const fake = watching()
    await flushPromises()
    fake.end()
    expect(fake.clock.pending()).toEqual([])
  })
})

describe('watchRequest replaced ceiling', () => {
  it('arms with a ceiling a route set before the timer was armed', async () => {
    const fake = watching()
    fake.replace({ requestTimeoutMs: 900000 })
    await flushPromises()
    expect(fake.clock.pending()).toEqual([900000])
  })

  it('cuts before the receiver returns when a ceiling set before the arming has already passed', () => {
    const fake = watching()
    fake.state.spent = 40
    fake.replace({ requestTimeoutMs: 40 })
    expect(fake.cuts).toEqual(['request-timeout'])
  })

  it('arms nothing after such a cut', async () => {
    const fake = watching()
    fake.state.spent = 40
    fake.replace({ requestTimeoutMs: 30 })
    await flushPromises()
    expect(fake.clock.pending()).toEqual([])
  })

  it.each([
    ['higher', 900000, 899000],
    ['lower', 30000, 29000],
  ])('sets the timer again for a %s ceiling, less the time spent', async (_kind, ceiling, left) => {
    const fake = watching()
    await flushPromises()
    fake.state.spent = 1000
    fake.replace({ requestTimeoutMs: ceiling })
    expect(fake.clock.pending()).toEqual([left])
  })

  it('cuts before the receiver returns when the new ceiling is at the time spent', async () => {
    const fake = watching()
    await flushPromises()
    fake.state.spent = 5000
    fake.replace({ requestTimeoutMs: 5000 })
    expect({ cuts: fake.cuts, pending: fake.clock.pending() }).toEqual({ cuts: ['request-timeout'], pending: [] })
  })

  it('checks the request as the timer does before cutting inside the receiver', async () => {
    const fake = watching()
    await flushPromises()
    fake.state.spent = 5000
    fake.state.complete = true
    fake.replace({ requestTimeoutMs: 10 })
    expect(fake.cuts).toEqual([])
  })

  it('ignores a replacement of another bound', async () => {
    const fake = watching()
    await flushPromises()
    fake.replace({ readIdleTimeoutMs: 10 })
    expect(fake.clock.pending()).toEqual([60000])
  })

  it('ignores a replacement after the timer fired into nothing', async () => {
    const fake = watching()
    await flushPromises()
    fake.state.complete = true
    fake.clock.advance(60000)
    fake.replace({ requestTimeoutMs: 900000 })
    expect(fake.clock.pending()).toEqual([])
  })

  it('ignores a replacement for a request found complete at the arming', async () => {
    const fake = watching(true)
    await flushPromises()
    fake.replace({ requestTimeoutMs: 1 })
    expect({ cuts: fake.cuts, pending: fake.clock.pending() }).toEqual({ cuts: [], pending: [] })
  })
})

/**
 * Starts a real exchange on a fake socket, entered in a registry and watched by the ceiling.
 *
 * @returns The exchange, its hand clock and the fake socket.
 */
const real = () => {
  const clock = handClock()
  const socket = Object.assign(new EventEmitter(), { writable: true, bytesRead: 12, write: () => true, destroy: () => undefined })
  const req = Object.assign(new PassThrough(), { method: 'POST', url: '/upload', headers: {}, complete: false, socket })
  const res = Object.assign(new EventEmitter(), { writableFinished: false, socket })
  const connections = createConnections(clock, () => undefined)
  const exchange = createExchange(
    req as unknown as IncomingMessage,
    res as unknown as ServerResponse,
    { bodyBytes: 65536, trustedProxyHops: 0, ...SERVICE_BOUNDS },
    clock,
    () => undefined,
    false
  )
  connections.enter(socket as unknown as Socket, exchange)
  watchRequest(exchange, clock, (code) => connections.requestTimeout(socket as unknown as Socket, exchange, code))
  return { clock, exchange }
}

describe('watchRequest on a real exchange', () => {
  it('hands the handler an aborted signal when a route ceiling had passed at dispatch', async () => {
    const { clock, exchange } = real()
    await flushPromises()
    clock.advance(3000)
    sendRouteBounds(exchange.context, { requestTimeoutMs: 2000 })
    expect({ aborted: exchange.context.signal.aborted, outcome: exchange.outcome }).toEqual({ aborted: true, outcome: 'request-timeout' })
  })

  it('gives the whole ceiling and no negative delay when the clock was set back before the route replaced it', async () => {
    const { clock, exchange } = real()
    await flushPromises()
    clock.shift(-5000)
    sendRouteBounds(exchange.context, { requestTimeoutMs: 30000 })
    expect(clock.pending()).toEqual([30000])
  })
})
