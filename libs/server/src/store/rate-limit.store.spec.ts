import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { Step } from '../service/contract'
import type { Asked } from './__test-utils__/rate-limit-kit'
import type { KeyValueStore } from './contract'
import type { RateLimitOptions } from './rate-limit'
import type { StoreErrorCode } from './store-error'
import { describe, expect, it } from '@hyperfrontend/testing'
import { recordingContext } from '../identity/__test-utils__/requests'
import { handClock } from '../service/__test-utils__/hand-clock'
import { ask, byCaller, slowStore, watchedStore } from './__test-utils__/rate-limit-kit'
import { memoryKeyValueStore } from './kv-memory'
import { rateLimit } from './rate-limit'
import { isStoreError, storeError } from './store-error'

/** Five requests of one caller in flight against a store that rejects every read. */
interface FiveAtOnce {
  /** The clock the store's round trip is counted on. */
  readonly clock: HandClock
  /** The limit under test. */
  readonly step: Step
  /** The key of every read the store was asked for, in order. */
  readonly reads: string[]
  /** The five requests, in the order they were sent. */
  readonly asked: Promise<Asked>[]
}

const OPTIONS = { name: 'runs.write', limit: 600, perMs: 60000, subject: byCaller }

/**
 * Builds a memory store one of whose members is replaced.
 *
 * @param members - The members that stand in for the store's own.
 * @returns A memory store that answers through those members and through its own for the rest.
 */
const storeWith = (members: Partial<KeyValueStore>): KeyValueStore => ({ ...memoryKeyValueStore(), ...members })

/**
 * Builds a store whose compare-and-set answers `false` a number of times, as it does while another process keeps moving the bucket, and then writes.
 *
 * @param losses - How many comparisons are lost before one holds.
 * @returns The store, with its calls counted.
 */
const contended = (losses: number): ReturnType<typeof watchedStore> => {
  const inner = memoryKeyValueStore()
  let lost = 0
  return watchedStore({
    ...inner,
    compareAndSet: async (...call) => {
      lost += 1
      return lost > losses ? inner.compareAndSet(...call) : false
    },
  })
}

/**
 * Reads what a spec asserts on of a request that met a store failure.
 *
 * @param asked - What the request came to.
 * @returns The status, the `Retry-After` header, the annotations and each report as its code and the error's message.
 */
const seenOf = (asked: Asked): unknown[] => [
  asked.status,
  asked.retryAfter,
  asked.context.annotations,
  asked.context.reports.map(([code, error]) => [code, (error as Error).message]),
]

/**
 * Lists the lines of the error the factory throws for its options.
 *
 * @param options - The options as a caller without types would write them.
 * @returns The lines of the thrown error's message, or an empty list when nothing was thrown.
 */
const refusedLines = (options: unknown): string[] => {
  try {
    rateLimit(options as RateLimitOptions)
  } catch (error) {
    return error instanceof TypeError ? error.message.split(/\r?\n/) : ['not a TypeError']
  }
  return []
}

describe('rateLimit, a race with another process', () => {
  it('reads the bucket again after a lost comparison, and admits the request', async () => {
    const watched = contended(1)
    const { status } = await ask(rateLimit({ ...OPTIONS, store: watched.store }))
    expect({ status, calls: watched.calls.map(([member]) => member) }).toEqual({
      status: 200,
      calls: ['get', 'compareAndSet', 'get', 'compareAndSet'],
    })
  })

  it('admits a request whose 32nd write holds', async () => {
    const watched = contended(31)
    const { status } = await ask(rateLimit({ ...OPTIONS, store: watched.store }))
    expect({ status, operations: watched.calls.length }).toEqual({ status: 200, operations: 64 })
  })

  it('refuses a request after 32 lost writes, with a second to wait', async () => {
    const watched = contended(32)
    const asked = await ask(rateLimit({ ...OPTIONS, store: watched.store }))
    expect({ seen: seenOf(asked), operations: watched.calls.length }).toEqual({
      seen: [
        429,
        '1',
        [
          ['limit', 'runs.write'],
          ['failure', 'rate-limited'],
        ],
        [],
      ],
      operations: 64,
    })
  })

  it('refuses a request whose bucket another process emptied meanwhile', async () => {
    const inner = memoryKeyValueStore()
    const other = rateLimit({ ...OPTIONS, burst: 1, store: inner })
    const store = storeWith({
      get: inner.get,
      compareAndSet: async (...call) => {
        await ask(other)
        return inner.compareAndSet(...call)
      },
    })
    expect((await ask(rateLimit({ ...OPTIONS, burst: 1, store }))).status).toBe(429)
  })
})

describe('rateLimit, a store that cannot answer', () => {
  const outages: [label: string, build: () => unknown, message: string][] = [
    ['a store error of status 503', () => storeError('store-unavailable'), 'store-unavailable'],
    ['a store error of status 503 without a header', () => storeError('store-closed'), 'store-closed'],
    ['a plain Error', () => new Error('socket hang up'), 'socket hang up'],
  ]
  const members: [member: 'get' | 'compareAndSet', fail: (error: unknown) => KeyValueStore][] = [
    ['get', (error) => storeWith({ get: () => Promise.reject(error) })],
    ['compareAndSet', (error) => storeWith({ compareAndSet: () => Promise.reject(error) })],
  ]

  for (const [member, fail] of members) {
    for (const [label, build, message] of outages) {
      it(`answers 503 with Retry-After 1 and reports the failure when ${member} rejects with ${label}`, async () => {
        expect(seenOf(await ask(rateLimit({ ...OPTIONS, store: fail(build()) })))).toEqual([
          503,
          '1',
          [['failure', 'rate-limit-unavailable']],
          [['rate-limit-store-failed', message]],
        ])
      })

      it(`lets the request through under allow, annotated and reported, when ${member} rejects with ${label}`, async () => {
        expect(seenOf(await ask(rateLimit({ ...OPTIONS, store: fail(build()), whenUnavailable: 'allow' })))).toEqual([
          200,
          undefined,
          [['limit-skipped', 'runs.write']],
          [['rate-limit-store-failed', message]],
        ])
      })
    }

    for (const whenUnavailable of ['refuse', 'allow'] as const) {
      it(`throws a store error of status 500 from ${member} on as it is under ${whenUnavailable}`, async () => {
        const reached: string[] = []
        const step = rateLimit({ ...OPTIONS, store: fail(storeError('store-corrupt')), whenUnavailable })
        const asked = await ask(step, 'alice', recordingContext(), () => reached.push('handler'))
        expect({ seen: seenOf(asked), reached }).toEqual({ seen: [500, undefined, [['failure', 'store-corrupt']], []], reached: [] })
      })

      it(`answers 503 with Retry-After 1 and reports the failure when ${member} rejects with store-full under ${whenUnavailable}`, async () => {
        const reached: string[] = []
        const step = rateLimit({ ...OPTIONS, store: fail(storeError('store-full')), whenUnavailable })
        const asked = await ask(step, 'alice', recordingContext(), () => reached.push('handler'))
        expect({ seen: seenOf(asked), reached }).toEqual({
          seen: [503, '1', [['failure', 'rate-limit-unavailable']], [['rate-limit-store-failed', 'store-full']]],
          reached: [],
        })
      })
    }
  }

  it('reports the error the store rejected with, so its code reaches the event', async () => {
    const failure = storeError('store-busy')
    const { context } = await ask(rateLimit({ ...OPTIONS, store: storeWith({ get: () => Promise.reject(failure) }) }))
    expect(context.reports[0]?.[1]).toBe(failure)
  })

  it('reads a store that throws in the call as an outage too', async () => {
    const store = storeWith({
      get: () => {
        throw new Error('not connected')
      },
    })
    expect((await ask(rateLimit({ ...OPTIONS, store }))).status).toBe(503)
  })

  for (const whenUnavailable of ['refuse', 'allow'] as const) {
    it(`answers a subject a memory store at its bound has no room for 503 under ${whenUnavailable}, reported as store-full`, async () => {
      const step = rateLimit({ ...OPTIONS, store: memoryKeyValueStore({ maxEntries: 1 }), whenUnavailable })
      const first = await ask(step, 'alice')
      const second = await ask(step, 'bob')
      expect({
        first: first.status,
        second: second.status,
        reported: second.context.reports.map(([code, error]) => [code, isStoreError(error) ? error.code : null]),
      }).toEqual({ first: 200, second: 503, reported: [['rate-limit-store-failed', 'store-full']] })
    })
  }

  it('admits nothing under allow of a subject whose bucket other subjects pushed out of a store they then filled', async () => {
    const clock = handClock()
    const store = memoryKeyValueStore({ maxEntries: 2 }, { now: clock.now })
    const step = rateLimit({ ...OPTIONS, limit: 60, burst: 1, store, whenUnavailable: 'allow' }, { now: clock.now })
    await ask(step, 'alice')
    clock.shift(1000)
    await ask(step, 'bob')
    await ask(step, 'carol')
    expect([(await ask(step, 'alice')).status, (await ask(step, 'alice')).status]).toEqual([503, 503])
  })

  it('goes on counting under allow a subject whose bucket a full store holds', async () => {
    const step = rateLimit({ ...OPTIONS, burst: 1, store: memoryKeyValueStore({ maxEntries: 1 }), whenUnavailable: 'allow' })
    await ask(step, 'alice')
    await ask(step, 'bob')
    expect((await ask(step, 'alice')).status).toBe(429)
  })

  it('asks the store again for the next request once an outage has been answered', async () => {
    let down = true
    const inner = memoryKeyValueStore()
    const step = rateLimit({
      ...OPTIONS,
      store: storeWith({ get: (tenant, key) => (down ? Promise.reject(storeError('store-unavailable')) : inner.get(tenant, key)) }),
    })
    const during = (await ask(step)).status
    down = false
    expect([during, (await ask(step)).status]).toEqual([503, 200])
  })
})

describe('rateLimit, an outage met while requests wait', () => {
  /**
   * Builds a limit on a store that rejects each read after twenty milliseconds of a hand clock, and sends five requests of one caller at one instant.
   *
   * @param whenUnavailable - What the limit does with an outage.
   * @param code - What the store rejects each read with; `store-unavailable` when omitted.
   * @returns The clock, the limit, the reads the store was asked for, and the five requests.
   */
  const fiveAtOnce = (whenUnavailable: 'refuse' | 'allow', code: StoreErrorCode = 'store-unavailable'): FiveAtOnce => {
    const clock = handClock()
    const reads: string[] = []
    const store = slowStore(
      storeWith({
        get: (_tenant, key) => {
          reads.push(key)
          return Promise.reject(storeError(code))
        },
      }),
      clock,
      20
    )
    const step: Step = rateLimit({ ...OPTIONS, store, whenUnavailable }, { now: clock.now })
    return { clock, step, reads, asked: Array.from({ length: 5 }, () => ask(step)) }
  }

  it('answers the request that met it and every request waiting on that subject 503, after one call', async () => {
    const { clock, reads, asked } = fiveAtOnce('refuse')
    await clock.run(20)
    const seen = await Promise.all(asked)
    expect({ seen: seen.map(({ status, retryAfter }) => [status, retryAfter]), reads: reads.length }).toEqual({
      seen: [
        [503, '1'],
        [503, '1'],
        [503, '1'],
        [503, '1'],
        [503, '1'],
      ],
      reads: 1,
    })
  })

  it('reports the outage once, from the request that met it', async () => {
    const { clock, asked } = fiveAtOnce('refuse')
    await clock.run(20)
    const seen = await Promise.all(asked)
    expect(seen.map(({ context }) => context.reports.map(([code]) => code))).toEqual([['rate-limit-store-failed'], [], [], [], []])
  })

  it('lets all of them through under allow, each annotated, after one call', async () => {
    const { clock, reads, asked } = fiveAtOnce('allow')
    await clock.run(20)
    const seen = await Promise.all(asked)
    expect({ seen: seen.map(({ status, context }) => [status, context.annotations]), reads: reads.length }).toEqual({
      seen: Array.from({ length: 5 }, () => [200, [['limit-skipped', 'runs.write']]]),
      reads: 1,
    })
  })

  it('answers all of them 503 under allow when what they met is a full store, after one call', async () => {
    const { clock, reads, asked } = fiveAtOnce('allow', 'store-full')
    await clock.run(20)
    const seen = await Promise.all(asked)
    expect({ seen: seen.map(({ status, context }) => [status, context.annotations]), reads: reads.length }).toEqual({
      seen: Array.from({ length: 5 }, () => [503, [['failure', 'rate-limit-unavailable']]]),
      reads: 1,
    })
  })

  it('reports a full store once, from the request that met it', async () => {
    const { clock, asked } = fiveAtOnce('allow', 'store-full')
    await clock.run(20)
    const seen = await Promise.all(asked)
    expect(seen.map(({ context }) => context.reports.map(([code]) => code))).toEqual([['rate-limit-store-failed'], [], [], [], []])
  })

  it('starts the line again with the next request, which asks the store', async () => {
    const { clock, reads, asked, step } = fiveAtOnce('refuse')
    await clock.run(20)
    await Promise.all(asked)
    const next = ask(step)
    await clock.run(20)
    expect({ status: (await next).status, reads: reads.length }).toEqual({ status: 503, reads: 2 })
  })
})

describe('rateLimit, its options', () => {
  const store = memoryKeyValueStore()

  it('throws one TypeError that names every problem, in the order of the options', () => {
    expect(
      refusedLines({ name: 'runs write', store: {}, limit: 0, perMs: 86400001, burst: 1.5, subject: 'alice', whenUnavailable: 'pass' })
    ).toEqual([
      'Invalid rateLimit options:',
      '  - "name" must be 1 to 64 characters of letters, digits, ".", "_", ":" or "-", starting with a letter or digit.',
      '  - "store" must be a key-value store with "get", "compareAndSet".',
      '  - "limit" must be an integer between 1 and 1000000.',
      '  - "perMs" must be an integer between 1 and 86400000.',
      '  - "burst" must be an integer between 1 and 1000000.',
      '  - "subject" must be a function.',
      '  - "whenUnavailable" must be "refuse" or "allow".',
    ])
  })

  it('refuses an option it does not know by its name, after the options it knows', () => {
    expect(refusedLines({ ...OPTIONS, store, burst: 0, whenUnavailble: 'allow' })).toEqual([
      'Invalid rateLimit options:',
      '  - "burst" must be an integer between 1 and 1000000.',
      '  - "whenUnavailble" is not an option.',
    ])
  })

  it('names every required option that is missing', () => {
    expect(refusedLines({})).toEqual([
      'Invalid rateLimit options:',
      '  - "name" must be 1 to 64 characters of letters, digits, ".", "_", ":" or "-", starting with a letter or digit.',
      '  - "store" must be a key-value store with "get", "compareAndSet".',
      '  - "limit" must be an integer between 1 and 1000000.',
      '  - "perMs" must be an integer between 1 and 86400000.',
      '  - "subject" must be a function.',
    ])
  })

  for (const [label, options, line] of [
    ['a limit above its range', { limit: 1000001 }, '  - "limit" must be an integer between 1 and 1000000.'],
    ['a limit that is no number', { limit: '600' }, '  - "limit" must be an integer between 1 and 1000000.'],
    ['a period of zero', { perMs: 0 }, '  - "perMs" must be an integer between 1 and 86400000.'],
    ['a burst of zero', { burst: 0 }, '  - "burst" must be an integer between 1 and 1000000.'],
    ['a burst above its range', { burst: 1000001 }, '  - "burst" must be an integer between 1 and 1000000.'],
    ['a store that is null', { store: null }, '  - "store" must be a key-value store with "get", "compareAndSet".'],
    ['a store without compareAndSet', { store: { get: store.get } }, '  - "store" must be a key-value store with "get", "compareAndSet".'],
    ['a name of 65 characters', { name: 'n'.repeat(65) }, expect.stringContaining('"name" must be')],
    ['a whenUnavailable of null', { whenUnavailable: null }, '  - "whenUnavailable" must be "refuse" or "allow".'],
  ] as const) {
    it(`refuses ${label}`, () => {
      expect(refusedLines({ ...OPTIONS, store, ...options })).toEqual(['Invalid rateLimit options:', line])
    })
  }

  it('refuses a bucket that would take more than ten years to fill, on a line of its own', () => {
    expect(refusedLines({ ...OPTIONS, store, limit: 1, perMs: 86400000, burst: 3651 })).toEqual([
      'Invalid rateLimit options:',
      '  - A bucket of "burst" at "limit" per "perMs" must fill within 315360000000 milliseconds.',
    ])
  })

  it('accepts a bucket that takes ten years to fill, and each number at the edges of its range', () => {
    expect([
      refusedLines({ ...OPTIONS, store, limit: 1, perMs: 86400000, burst: 3650 }),
      refusedLines({ ...OPTIONS, store, limit: 1000000, perMs: 1, burst: 1000000 }),
      refusedLines({ ...OPTIONS, store, name: 'n'.repeat(64), whenUnavailable: 'allow' }),
    ]).toEqual([[], [], []])
  })

  it('says nothing about the time to fill when a number it is counted from is refused', () => {
    expect(refusedLines({ ...OPTIONS, store, limit: 0.001, perMs: 86400000, burst: 1000000 })).toEqual([
      'Invalid rateLimit options:',
      '  - "limit" must be an integer between 1 and 1000000.',
    ])
  })

  it('reads its options once: changing the object afterwards changes nothing', async () => {
    const options = { ...OPTIONS, store, burst: 1 }
    const step = rateLimit(options)
    options.burst = 600
    options.name = 'other'
    await ask(step, 'reader')
    expect((await ask(step, 'reader')).context.annotations).toEqual([
      ['limit', 'runs.write'],
      ['failure', 'rate-limited'],
    ])
  })
})
