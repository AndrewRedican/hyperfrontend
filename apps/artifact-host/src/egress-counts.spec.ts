import type { ServiceEvent } from '@hyperfrontend/server'
import type { KeyValueStore } from '@hyperfrontend/server/store'
import type { EgressCounts } from './egress-counts'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { promiseReject } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { memoryKeyValueStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createEgressCounts, readWindow } from './egress-counts'

/** The time every spec's clock starts at: 2026-12-07 00:00:00 UTC, the start of a day. */
const NOW = 1796601600000

/** A minute and a day, in milliseconds, and the minute the clock starts in. */
const MINUTE_MS = 60000
const DAY_MS = 86400000
const MINUTE = NOW / MINUTE_MS

/** A mebibyte: an address's count is kept in the store only past it. */
const MEBIBYTE = 1048576

/** The key of the window, and of the day's count of the address every spec charges. */
const WINDOW_KEY = 'egress/window'
const ADDRESS = '203.0.113.7'
// note: The kernel keys an IPv4 address as its own /32.
const ADDRESS_KEY = `egress/address/${NOW / DAY_MS}/${ADDRESS}/32`

/** Counts on a store under a clock the spec moves, with what they reported. */
interface Kept {
  /** The clock, in milliseconds since the epoch. */
  now: number
  /** The store the counts are kept in. */
  readonly store: KeyValueStore
  /** The events the counts reported. */
  readonly events: ServiceEvent[]
  /** The keys the counts wrote, in order. */
  readonly written: string[]
  /** The next writes of the store that fail, each with what it throws. */
  readonly failures: unknown[]
  /** Builds counts on the store, as a start of the service does. */
  start(): EgressCounts
  /** Reads a value of the store as text, or `null`. */
  read(key: string): Promise<string | null>
}

/**
 * Builds a store whose writes a spec can fail, and what builds counts on it.
 *
 * @returns The store, its clock and what the counts reported and wrote.
 */
function keep(): Kept {
  const clock = { now: NOW }
  const memory = memoryKeyValueStore({}, { now: () => clock.now })
  const kept: Kept = {
    // how: the store reads the clock as it is built, before this object exists, so both read one that does
    get now(): number {
      return clock.now
    },
    set now(at: number) {
      clock.now = at
    },
    events: [],
    written: [],
    failures: [],
    store: {
      ...memory,
      set: (tenant, key, value, options) => {
        if (kept.failures.length > 0) return promiseReject(kept.failures.shift())
        kept.written.push(key)
        return memory.set(tenant, key, value, options)
      },
    },
    start: () => createEgressCounts({ store: kept.store, now: () => kept.now, report: (event) => kept.events.push(event) }),
    read: async (key) => {
      const entry = await memory.get('artifact-host', key)
      return entry === null ? null : Buffer.from(entry.value).toString('utf8')
    },
  }
  return kept
}

/**
 * Writes a value into the store as the counts would.
 *
 * @param kept - Whose store is written.
 * @param key - Where the value goes.
 * @param text - What a count or a window reads as.
 * @returns A promise that resolves once the store holds it.
 */
function put(kept: Kept, key: string, text: string): Promise<void> {
  return kept.store.set('artifact-host', key, Buffer.from(text))
}

describe('readWindow', () => {
  it.each([
    [
      'two minutes',
      `${MINUTE}:120 ${MINUTE + 1}:30`,
      [
        [MINUTE, 120],
        [MINUTE + 1, 30],
      ],
    ],
    ['nothing', '', []],
    ['a minute that is no number', `x:120 ${MINUTE}:30`, [[MINUTE, 30]]],
    ['a count that is no number', `${MINUTE}:y ${MINUTE + 1}:30`, [[MINUTE + 1, 30]]],
    ['a pair without a count', `${MINUTE} ${MINUTE + 1}:30`, [[MINUTE + 1, 30]]],
  ])('reads %s', (_name, text, pairs) => {
    expect(readWindow(text)).toEqual(pairs)
  })
})

describe('the window of the counts', () => {
  it('holds the bytes of the last sixty minutes', () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, 60)
    kept.now = NOW + 59 * MINUTE_MS
    counts.charge(ADDRESS, 40)
    expect(counts.inWindow(kept.now)).toBe(100)
  })

  it('lets go of a minute an hour after it', () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, 60)
    expect(counts.inWindow(NOW + 60 * MINUTE_MS)).toBe(0)
  })

  it('waits for the minute whose leaving takes the window under a budget', () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, 60)
    kept.now = NOW + 10 * MINUTE_MS
    counts.charge(ADDRESS, 60)
    expect(counts.secondsUntilUnder(NOW + 20 * MINUTE_MS, 100)).toBe(2400)
  })

  it('is read from the store before the service listens', async () => {
    const kept = keep()
    await put(kept, WINDOW_KEY, `${MINUTE - 5}:70 ${MINUTE}:20`)
    const counts = kept.start()
    await counts.load()
    expect(counts.inWindow(NOW)).toBe(90)
  })

  it('starts empty on a store that holds none', async () => {
    const kept = keep()
    const counts = kept.start()
    await counts.load()
    expect(counts.inWindow(NOW)).toBe(0)
  })

  it('is written as its minutes and their bytes', async () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, 60)
    kept.now = NOW + MINUTE_MS
    counts.charge(ADDRESS, 40)
    await counts.flush()
    expect(await kept.read(WINDOW_KEY)).toBe(`${MINUTE}:60 ${MINUTE + 1}:40`)
  })

  it('is written without the minutes that have left it', async () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, 60)
    kept.now = NOW + 60 * MINUTE_MS
    counts.charge(ADDRESS, 40)
    await counts.flush()
    expect(await kept.read(WINDOW_KEY)).toBe(`${MINUTE + 60}:40`)
  })

  it('is not written again while it has not changed', async () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, 60)
    await counts.flush()
    await counts.flush()
    expect(kept.written).toEqual([WINDOW_KEY])
  })

  it('survives a restart of the service', async () => {
    const kept = keep()
    const before = kept.start()
    before.charge(ADDRESS, 60)
    await before.flush()
    const after = kept.start()
    await after.load()
    expect(after.inWindow(NOW)).toBe(60)
  })
})

describe("an address's count", () => {
  it('is nothing for an address never answered', () => {
    expect(keep().start().ofAddress(ADDRESS, NOW)).toBe(0)
  })

  it('holds the bytes the address was answered with', () => {
    const counts = keep().start()
    counts.charge(ADDRESS, 60)
    counts.charge(ADDRESS, 40)
    expect(counts.ofAddress(ADDRESS, NOW)).toBe(100)
  })

  it('is kept apart from the count of another address', () => {
    const counts = keep().start()
    counts.charge(ADDRESS, 60)
    expect(counts.ofAddress('203.0.113.8', NOW)).toBe(0)
  })

  it('is shared by the addresses of one IPv6 /64', () => {
    const counts = keep().start()
    counts.charge('2001:db8:0:1::1', 60)
    expect(counts.ofAddress('2001:db8:0:1::2', NOW)).toBe(60)
  })

  it('starts again with the next UTC day', () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, 60)
    expect(counts.ofAddress(ADDRESS, NOW + DAY_MS)).toBe(0)
  })

  it('forgets the address unseen the longest past 65,536 of them', () => {
    const counts = keep().start()
    for (let index = 0; index <= 65536; index += 1) {
      counts.charge(`198.${18 + (index >> 16)}.${(index >> 8) & 255}.${index & 255}`, 1)
    }
    expect(counts.ofAddress('198.18.0.0', NOW)).toBe(0)
  })

  it('keeps an address that was seen again when another is forgotten', () => {
    const counts = keep().start()
    counts.charge('198.18.0.0', 1)
    counts.charge('198.18.0.1', 1)
    counts.charge('198.18.0.0', 1)
    for (let index = 2; index <= 65536; index += 1) {
      counts.charge(`198.${18 + (index >> 16)}.${(index >> 8) & 255}.${index & 255}`, 1)
    }
    expect({ seenAgain: counts.ofAddress('198.18.0.0', NOW), unseen: counts.ofAddress('198.18.0.1', NOW) }).toEqual({
      seenAgain: 2,
      unseen: 0,
    })
  })

  it('is not written while it holds a mebibyte or less', async () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, MEBIBYTE)
    await counts.flush()
    expect(await kept.read(ADDRESS_KEY)).toBeNull()
  })

  it('is written once it holds more than a mebibyte', async () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, MEBIBYTE + 1)
    await counts.flush()
    expect(await kept.read(ADDRESS_KEY)).toBe(`${MEBIBYTE + 1}`)
  })

  it('is not written again while it has not changed', async () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, MEBIBYTE + 1)
    await counts.flush()
    await counts.flush()
    expect(kept.written).toEqual([WINDOW_KEY, ADDRESS_KEY])
  })

  it('takes up what the store held of the day after a restart', async () => {
    const kept = keep()
    const before = kept.start()
    before.charge(ADDRESS, 5 * MEBIBYTE)
    await before.flush()
    const after = kept.start()
    after.charge(ADDRESS, MEBIBYTE + 1)
    await after.flush()
    expect(after.ofAddress(ADDRESS, NOW)).toBe(6 * MEBIBYTE + 1)
  })

  it('takes up what the store held only once', async () => {
    const kept = keep()
    await put(kept, ADDRESS_KEY, `${5 * MEBIBYTE}`)
    const counts = kept.start()
    counts.charge(ADDRESS, MEBIBYTE + 1)
    await counts.flush()
    counts.charge(ADDRESS, 1)
    await counts.flush()
    expect(await kept.read(ADDRESS_KEY)).toBe(`${6 * MEBIBYTE + 2}`)
  })

  it('takes a stored value that is no count for nothing', async () => {
    const kept = keep()
    await put(kept, ADDRESS_KEY, 'many')
    const counts = kept.start()
    counts.charge(ADDRESS, MEBIBYTE + 1)
    await counts.flush()
    expect(counts.ofAddress(ADDRESS, NOW)).toBe(MEBIBYTE + 1)
  })
})

describe('a store that refuses the counts', () => {
  it('is reported as a failure of the service', async () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, 60)
    kept.failures.push(createError('the volume is full'))
    await counts.flush()
    expect(kept.events).toEqual([{ type: 'failure', code: 'egress-store-failed', name: 'Error', method: null, route: null, path: null }])
  })

  it('is reported under no name when what it threw is no error', async () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, 60)
    kept.failures.push('full')
    await counts.flush()
    expect(kept.events).toEqual([expect.objectContaining({ name: 'unknown' })])
  })

  it('is reported once however many writes it refuses', async () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, MEBIBYTE + 1)
    kept.failures.push(createError('full'), createError('full'))
    await counts.flush()
    expect(kept.events).toHaveLength(1)
  })

  it('is reported again once a write has passed since', async () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, 60)
    kept.failures.push(createError('full'))
    await counts.flush()
    await counts.flush()
    counts.charge(ADDRESS, 60)
    kept.failures.push(createError('full'))
    await counts.flush()
    expect(kept.events).toHaveLength(2)
  })

  it('is given the window again at the next write', async () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, 60)
    kept.failures.push(createError('full'))
    await counts.flush()
    await counts.flush()
    expect(await kept.read(WINDOW_KEY)).toBe(`${MINUTE}:60`)
  })

  it("is given an address's count again at the next write", async () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, MEBIBYTE + 1)
    await counts.flush()
    counts.charge(ADDRESS, 1)
    kept.failures.push(createError('full'), createError('full'))
    await counts.flush()
    await counts.flush()
    expect(await kept.read(ADDRESS_KEY)).toBe(`${MEBIBYTE + 2}`)
  })

  it('leaves the counts in the process', async () => {
    const kept = keep()
    const counts = kept.start()
    counts.charge(ADDRESS, 60)
    kept.failures.push(createError('full'))
    await counts.flush()
    expect(counts.inWindow(NOW)).toBe(60)
  })

  it('is reported when it cannot be read at the start, and the window starts empty', async () => {
    const kept = keep()
    const counts = createEgressCounts({
      store: { ...kept.store, get: () => promiseReject(createError('the file is damaged')) },
      now: () => kept.now,
      report: (event) => kept.events.push(event),
    })
    await counts.load()
    expect({ window: counts.inWindow(NOW), events: kept.events }).toEqual({
      window: 0,
      events: [expect.objectContaining({ code: 'egress-store-failed' })],
    })
  })
})
