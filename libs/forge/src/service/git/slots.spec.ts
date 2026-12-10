import type { ServiceClock } from '@hyperfrontend/server'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createAddressTransfers, createPool } from './slots'

/**
 * Builds a clock whose timers a spec fires by hand.
 *
 * @returns The clock, and the callbacks of the timers still set.
 */
function handClock(): { clock: ServiceClock; fire: () => void } {
  const timers = new Map<number, () => void>()
  let next = 0
  return {
    clock: {
      now: () => 0,
      setTimeout: (callback) => {
        next += 1
        timers.set(next, callback)
        return next
      },
      clearTimeout: (handle) => void timers.delete(handle as number),
    },
    fire: () => {
      const pending = [...timers.values()]
      timers.clear()
      pending.forEach((callback) => callback())
    },
  }
}

const OPEN = new AbortController().signal

describe('createPool', () => {
  it('keeps one slot from anonymous callers', async () => {
    const { clock, fire } = handClock()
    const pool = createPool(2, clock)
    await pool.acquire(true, 10000, OPEN)
    const second = pool.acquire(true, 10000, OPEN)
    fire()
    expect(await second).toBeNull()
  })

  it('gives the kept slot to a credential', async () => {
    const { clock } = handClock()
    const pool = createPool(2, clock)
    await pool.acquire(true, 10000, OPEN)
    expect(typeof (await pool.acquire(false, 10000, OPEN))).toBe('function')
  })

  it('hands a freed slot to the first caller who may take it', async () => {
    const { clock } = handClock()
    const pool = createPool(2, clock)
    const first = (await pool.acquire(false, 10000, OPEN)) as () => void
    await pool.acquire(false, 10000, OPEN)
    const anonymous = pool.acquire(true, 10000, OPEN)
    const credential = pool.acquire(false, 10000, OPEN)
    first()
    expect(typeof (await credential)).toBe('function')
    void anonymous
  })

  it('counts a release once', async () => {
    const { clock } = handClock()
    const pool = createPool(2, clock)
    const release = (await pool.acquire(false, 10000, OPEN)) as () => void
    release()
    release()
    expect(pool.inUse()).toBe(0)
  })

  it('ends a wait when its signal aborts', async () => {
    const { clock } = handClock()
    const pool = createPool(2, clock)
    await pool.acquire(false, 10000, OPEN)
    await pool.acquire(false, 10000, OPEN)
    const stop = new AbortController()
    const waiting = pool.acquire(false, 10000, stop.signal)
    stop.abort()
    expect(await waiting).toBeNull()
  })

  it('ends at once a wait whose signal has aborted', async () => {
    const { clock } = handClock()
    const pool = createPool(2, clock)
    await pool.acquire(false, 10000, OPEN)
    await pool.acquire(false, 10000, OPEN)
    const stop = new AbortController()
    stop.abort()
    expect(await pool.acquire(false, 10000, stop.signal)).toBeNull()
  })

  it('serves a waiter that may now take a slot', async () => {
    const { clock } = handClock()
    const pool = createPool(3, clock)
    const releases = [
      await pool.acquire(false, 10000, OPEN),
      await pool.acquire(false, 10000, OPEN),
      await pool.acquire(false, 10000, OPEN),
    ] as (() => void)[]
    const anonymous = pool.acquire(true, 10000, OPEN)
    releases[0]?.()
    const stillWaiting = pool.inUse()
    releases[1]?.()
    expect({ stillWaiting, granted: typeof (await anonymous), inUse: pool.inUse() }).toEqual({
      stillWaiting: 2,
      granted: 'function',
      inUse: 2,
    })
  })
})

describe('createAddressTransfers', () => {
  it('lets an address have two transfers in flight and refuses a third', () => {
    const transfers = createAddressTransfers()
    expect([transfers.take('a') !== null, transfers.take('a') !== null, transfers.take('a')]).toEqual([true, true, null])
  })

  it('counts each address apart', () => {
    const transfers = createAddressTransfers()
    transfers.take('a')
    transfers.take('a')
    expect(transfers.take('b')).not.toBeNull()
  })

  it('frees a place when a transfer ends, once', () => {
    const transfers = createAddressTransfers()
    const first = transfers.take('a') as () => void
    const second = transfers.take('a') as () => void
    first()
    first()
    second()
    expect([transfers.take('a') !== null, transfers.take('a') !== null, transfers.take('a')]).toEqual([true, true, null])
  })
})
