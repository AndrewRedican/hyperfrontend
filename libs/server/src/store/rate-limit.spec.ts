import type { AnyStep } from '../identity/__test-utils__/steps'
import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { Step } from '../service/contract'
import type { KeyValueStore } from './contract'
import type { RateLimitOptions } from './rate-limit'
import { describe, expect, it } from '@hyperfrontend/testing'
import { recordingContext, requestFor } from '../identity/__test-utils__/requests'
import { drive } from '../identity/__test-utils__/steps'
import { handClock } from '../service/__test-utils__/hand-clock'
import { chain, guard } from '../service/pipeline'
import { jsonResponse } from '../service/responses'
import { route, router } from '../service/router'
import { bytesOf, textOf } from './__test-utils__/harness'
import { ask, byCaller, watchedStore } from './__test-utils__/rate-limit-kit'
import { memoryKeyValueStore } from './kv-memory'
import { rateLimit } from './rate-limit'
import { sha256Hex } from './rules'

/** A rate limit on a memory store and a hand clock. */
interface Bench {
  /** The clock the store and the limit read. */
  readonly clock: HandClock
  /** The store the buckets are kept in. */
  readonly store: KeyValueStore
  /** The limit under test. */
  readonly step: Step
}

/**
 * Builds a limit named `runs.write` of 600 requests a minute per caller, on a memory store and a hand clock.
 *
 * @param options - Options that replace the sound ones.
 * @returns The limit, its store and its clock.
 */
const bench = (options: Partial<RateLimitOptions> = {}): Bench => {
  const clock = handClock()
  const store = memoryKeyValueStore({}, { now: clock.now })
  return {
    clock,
    store,
    step: rateLimit({ name: 'runs.write', store, limit: 600, perMs: 60000, subject: byCaller, ...options }, { now: clock.now }),
  }
}

/**
 * Sends requests of one caller one after the other.
 *
 * @param step - The limit.
 * @param count - How many requests to send.
 * @param caller - Who sends them; `alice` when omitted.
 * @returns The status of each, in order.
 */
const statuses = async (step: Step, count: number, caller = 'alice'): Promise<number[]> => {
  const seen: number[] = []
  for (let sent = 0; sent < count; sent += 1) {
    seen.push((await ask(step, caller)).status)
  }
  return seen
}

/**
 * Reads the stored state of a caller's bucket.
 *
 * @param store - The store the buckets are kept in.
 * @param caller - Whose bucket; `alice` when omitted.
 * @param name - The limit's name; `runs.write` when omitted.
 * @returns The entry's text, or `null` for no entry.
 */
const stateOf = async (store: KeyValueStore, caller = 'alice', name = 'runs.write'): Promise<string | null> => {
  const entry = await store.get('acme', `rate/${name}/${sha256Hex(caller)}`)
  return entry === null ? null : textOf(entry.value)
}

describe('rateLimit, admitting', () => {
  it('lets a request through to what lies behind it', async () => {
    expect((await ask(bench().step)).status).toBe(200)
  })

  it('neither annotates nor adds a header to a request that passes', async () => {
    const { response, context } = await drive([bench().step as AnyStep], requestFor('GET', '/runs', { 'x-caller': 'alice' }))
    expect({ headers: response.headers, annotations: context.annotations, reports: context.reports }).toEqual({
      headers: {},
      annotations: [],
      reports: [],
    })
  })

  it('never refuses a request while the bucket holds a token', async () => {
    expect(await statuses(bench({ burst: 5 }).step, 5)).toEqual([200, 200, 200, 200, 200])
  })

  it('holds limit tokens when no burst is given', async () => {
    expect(await statuses(bench({ limit: 3 }).step, 4)).toEqual([200, 200, 200, 429])
  })

  it('holds burst tokens when the burst is larger than the limit', async () => {
    expect(await statuses(bench({ limit: 1, burst: 4 }).step, 5)).toEqual([200, 200, 200, 200, 429])
  })

  it('keeps the bucket as its tokens and the time of the count', async () => {
    const { step, store } = bench({ burst: 20 })
    await ask(step)
    expect(await stateOf(store)).toBe('19 1700000000000')
  })

  it('gives the entry the lifetime an empty bucket takes to fill', async () => {
    const { step, store } = bench({ burst: 20 })
    await ask(step)
    const entry = await store.get('acme', `rate/runs.write/${sha256Hex('alice')}`)
    expect((entry?.expiresAt ?? 0) - (entry?.createdAt ?? 0)).toBe(2000)
  })

  it('rounds the lifetime of the entry up to a whole millisecond', async () => {
    const { step, store } = bench({ limit: 7, perMs: 10, burst: 5 })
    await ask(step)
    const entry = await store.get('acme', `rate/runs.write/${sha256Hex('alice')}`)
    expect((entry?.expiresAt ?? 0) - (entry?.createdAt ?? 0)).toBe(8)
  })

  it('treats an entry that expired as a full bucket', async () => {
    const { step, clock } = bench({ burst: 2 })
    await statuses(step, 2)
    clock.shift(200)
    expect(await statuses(step, 3)).toEqual([200, 200, 429])
  })

  it('treats an entry of another shape as a full bucket and replaces it', async () => {
    const { step, store } = bench({ burst: 2 })
    await store.set('acme', `rate/runs.write/${sha256Hex('alice')}`, bytesOf('not a bucket'))
    const seen = await statuses(step, 3)
    expect({ seen, state: await stateOf(store) }).toEqual({ seen: [200, 200, 429], state: '0 1700000000000' })
  })

  for (const stored of [
    '',
    'five 1700000000000',
    '1.2.3 1700000000000',
    '-5 1700000000000',
    '5 soon',
    '5',
    '5 1700000000000 9',
    '5  1700000000000',
  ]) {
    it(`treats the stored text ${JSON.stringify(stored)} as a full bucket`, async () => {
      const { step, store } = bench({ burst: 2 })
      await store.set('acme', `rate/runs.write/${sha256Hex('alice')}`, bytesOf(stored))
      await ask(step)
      expect(await stateOf(store)).toBe('1 1700000000000')
    })
  }

  it('counts time in whole milliseconds on a clock that reads fractions', async () => {
    const store = memoryKeyValueStore()
    await ask(rateLimit({ name: 'runs.write', store, limit: 600, perMs: 60000, subject: byCaller }, { now: () => 1700000000000.75 }))
    expect(await stateOf(store)).toBe('599 1700000000000')
  })

  it('reads Date.now when it is given no clock', async () => {
    const store = memoryKeyValueStore()
    const before = Date.now()
    await ask(rateLimit({ name: 'runs.write', store, limit: 600, perMs: 60000, subject: byCaller }))
    const at = Number(((await stateOf(store)) ?? '').split(' ')[1])
    expect(at >= before && at <= Date.now()).toBe(true)
  })
})

describe('rateLimit, refusing', () => {
  it('answers 429 once the bucket is empty', async () => {
    expect(await statuses(bench({ burst: 2 }).step, 3)).toEqual([200, 200, 429])
  })

  it('annotates the name of the limit, and the kernel the code of the refusal', async () => {
    const { step } = bench({ burst: 1 })
    await ask(step)
    expect((await ask(step)).context.annotations).toEqual([
      ['limit', 'runs.write'],
      ['failure', 'rate-limited'],
    ])
  })

  it('reports nothing for a refusal', async () => {
    const { step } = bench({ burst: 1 })
    await ask(step)
    expect((await ask(step)).context.reports).toEqual([])
  })

  it('does not reach what lies behind it', async () => {
    const { step } = bench({ burst: 1 })
    const reached: string[] = []
    await ask(step, 'alice', recordingContext(), () => reached.push('first'))
    await ask(step, 'alice', recordingContext(), () => reached.push('second'))
    expect(reached).toEqual(['first'])
  })

  it('spends no token and writes nothing', async () => {
    const clock = handClock()
    const watched = watchedStore(memoryKeyValueStore({}, { now: clock.now }))
    const step = rateLimit(
      { name: 'runs.write', store: watched.store, limit: 600, perMs: 60000, burst: 1, subject: byCaller },
      { now: clock.now }
    )
    await ask(step)
    clock.shift(50)
    await ask(step)
    expect({ calls: watched.calls.map(([member]) => member), state: await stateOf(watched.store) }).toEqual({
      calls: ['get', 'compareAndSet', 'get'],
      state: '0 1700000000000',
    })
  })

  for (const [waited, retryAfter] of [
    [0, '60'],
    [1, '60'],
    [29000, '31'],
    [29001, '31'],
    [30000, '30'],
    [58999, '2'],
    [59000, '1'],
    [59999, '1'],
  ] as const) {
    it(`tells a caller of one request a minute to retry after ${retryAfter} seconds, ${waited} ms after its request`, async () => {
      const { step, clock } = bench({ limit: 1 })
      await ask(step)
      clock.shift(waited)
      expect((await ask(step)).retryAfter).toBe(retryAfter)
    })
  }

  it('never tells a caller to retry after less than a second', async () => {
    const { step } = bench({ limit: 1000000, perMs: 1, burst: 1 })
    await ask(step)
    expect((await ask(step)).retryAfter).toBe('1')
  })
})

describe('rateLimit, refilling', () => {
  it('admits one request per period of a token once the burst is spent', async () => {
    const { step, clock } = bench({ limit: 60, burst: 2 })
    const spent = await statuses(step, 3)
    clock.shift(999)
    const early = (await ask(step)).status
    clock.shift(1)
    expect({ spent, early, due: await statuses(step, 2) }).toEqual({ spent: [200, 200, 429], early: 429, due: [200, 429] })
  })

  it('refills to the burst and no further', async () => {
    const { step, clock } = bench({ limit: 60, burst: 2 })
    await statuses(step, 2)
    clock.shift(3600000)
    expect(await statuses(step, 3)).toEqual([200, 200, 429])
  })

  it('keeps the fraction of a token gained beyond the one a request spends', async () => {
    const { step, store, clock } = bench({ limit: 60, burst: 2 })
    await statuses(step, 3)
    clock.shift(1500)
    await ask(step)
    expect(await stateOf(store)).toBe('0.5 1700000001500')
  })

  it('refills nothing when the clock is set back', async () => {
    const { step, clock } = bench({ limit: 60, burst: 1 })
    await ask(step)
    clock.shift(-3600000)
    expect(await ask(step)).toEqual(expect.objectContaining({ status: 429, retryAfter: '1' }))
  })

  it('keeps the time of a bucket when a clock behind the one that wrote it spends a token', async () => {
    const { step, store, clock } = bench({ limit: 60, burst: 2 })
    await ask(step)
    clock.shift(-500)
    await ask(step)
    expect(await stateOf(store)).toBe('0 1700000000000')
  })

  it('refills from the stored time once a clock that was behind has passed it', async () => {
    const { step, store, clock } = bench({ limit: 60, burst: 2 })
    await ask(step)
    clock.shift(-500)
    await ask(step)
    clock.shift(1500)
    await ask(step)
    expect(await stateOf(store)).toBe('0 1700000001000')
  })

  it('admits from two processes whose clocks are two seconds apart no more than the limit allows one', async () => {
    const clock = handClock()
    const store = memoryKeyValueStore({}, { now: clock.now })
    const [behind, ahead] = [0, 2000].map((skew) =>
      rateLimit({ name: 'runs.write', store, limit: 600, perMs: 60000, burst: 20, subject: byCaller }, { now: () => clock.now() + skew })
    )
    let admitted = 0
    for (let sent = 0; sent < 1000; sent += 1) {
      clock.shift(10)
      admitted += (await ask((sent % 2 === 0 ? behind : ahead) as Step)).status === 200 ? 1 : 0
    }
    // note: A bucket of 20 and ten seconds at ten tokens a second.
    expect(admitted).toBe(120)
  })

  it('reads a fraction of a token written in exponent form', async () => {
    const { step, store, clock } = bench({ limit: 60, burst: 1 })
    await store.set('acme', `rate/runs.write/${sha256Hex('alice')}`, bytesOf('1e-7 1700000000000'))
    clock.shift(999)
    const early = (await ask(step)).status
    clock.shift(1)
    expect({ early, due: (await ask(step)).status }).toEqual({ early: 429, due: 200 })
  })
})

describe('rateLimit, the subject', () => {
  it('lets a request with no subject through without a call to the store', async () => {
    const watched = watchedStore(memoryKeyValueStore())
    const step = rateLimit({ name: 'runs.write', store: watched.store, limit: 1, perMs: 60000, subject: byCaller })
    const seen = [(await ask(step, null)).status, (await ask(step, null)).status]
    expect({ seen, calls: watched.calls }).toEqual({ seen: [200, 200], calls: [] })
  })

  it('counts two subjects apart', async () => {
    const { step } = bench({ burst: 1 })
    expect([...(await statuses(step, 2, 'alice')), ...(await statuses(step, 2, 'bob'))]).toEqual([200, 429, 200, 429])
  })

  it('counts one key in two tenants apart', async () => {
    const { store, clock } = bench()
    const step = rateLimit(
      {
        name: 'runs.write',
        store,
        limit: 1,
        perMs: 60000,
        subject: (request) => ({ tenant: request.headers['x-caller'] as string, key: 'shared' }),
      },
      { now: clock.now }
    )
    expect([...(await statuses(step, 2, 'acme')), ...(await statuses(step, 2, 'globex'))]).toEqual([200, 429, 200, 429])
  })

  it('counts two limits on one store apart, each under its own name', async () => {
    const { step, store, clock } = bench({ burst: 1 })
    const reads = rateLimit({ name: 'runs.read', store, limit: 600, perMs: 60000, burst: 1, subject: byCaller }, { now: clock.now })
    const seen = [...(await statuses(step, 2)), ...(await statuses(reads, 2))]
    expect({ seen, write: await stateOf(store), read: await stateOf(store, 'alice', 'runs.read') }).toEqual({
      seen: [200, 429, 200, 429],
      write: '0 1700000000000',
      read: '0 1700000000000',
    })
  })

  it('hashes the subject into the key and stores nothing of it', async () => {
    const watched = watchedStore(memoryKeyValueStore())
    const step = rateLimit({ name: 'runs.write', store: watched.store, limit: 600, perMs: 60000, subject: byCaller })
    await ask(step, 'jane.doe@example.com')
    expect({
      keys: watched.calls.map(([, tenant, key]) => [tenant, key]),
      raw: JSON.stringify([watched.calls, watched.written]).includes('jane'),
    }).toEqual({
      keys: [
        ['acme', `rate/runs.write/${sha256Hex('jane.doe@example.com')}`],
        ['acme', `rate/runs.write/${sha256Hex('jane.doe@example.com')}`],
      ],
      raw: false,
    })
  })

  it('annotates and reports nothing of the subject when it refuses', async () => {
    const { step } = bench({ burst: 1 })
    await ask(step, 'jane.doe@example.com')
    const { context } = await ask(step, 'jane.doe@example.com')
    expect(JSON.stringify([context.annotations, context.reports]).includes('jane')).toBe(false)
  })

  it('accepts a key of any characters, 1024 of them', async () => {
    expect((await ask(bench().step, 'é'.repeat(1024))).status).toBe(200)
  })

  it('counts every request without an address under one key the service chose', async () => {
    const store = memoryKeyValueStore()
    const step = rateLimit({
      name: 'anonymous',
      store,
      limit: 600,
      perMs: 60000,
      subject: (_request, { client }) => ({ tenant: 'acme', key: client.address === '' ? 'unknown' : client.address }),
    })
    await ask(step, null, { ...recordingContext(), client: { address: '' } })
    expect(await stateOf(store, 'unknown', 'anonymous')).toEqual(expect.stringMatching(/^599 /))
  })

  for (const [label, subject] of [
    ['undefined', undefined],
    ['a string', 'alice'],
    ['a tenant outside its rule', { tenant: 'my service', key: 'alice' }],
    ['no tenant', { key: 'alice' }],
    ['an empty key', { tenant: 'acme', key: '' }],
    ['a key of 1025 characters', { tenant: 'acme', key: 'k'.repeat(1025) }],
    ['a key that is no text', { tenant: 'acme', key: 7 }],
  ] as const) {
    it(`answers 500 and reports a TypeError for a subject that is ${label}`, async () => {
      const step = rateLimit({
        name: 'runs.write',
        store: memoryKeyValueStore(),
        limit: 600,
        perMs: 60000,
        subject: () => subject as never,
      })
      const { status, context } = await ask(step)
      expect({ status, reports: context.reports.map(([code, error]) => [code, (error as Error).name]) }).toEqual({
        status: 500,
        reports: [['step-failed', 'TypeError']],
      })
    })
  }

  it('keeps the subject out of the message of that TypeError', async () => {
    const step = rateLimit({
      name: 'runs.write',
      store: memoryKeyValueStore(),
      limit: 600,
      perMs: 60000,
      subject: () => 'jane.doe' as never,
    })
    const { context } = await ask(step)
    expect((context.reports[0]?.[1] as Error).message).toBe(
      'rateLimit: "subject" must return null, or a tenant of 1 to 128 characters from "!" to "~" and a key of 1 to 1024 characters.'
    )
  })
})

describe('rateLimit, where it stands', () => {
  it('guards one handler', async () => {
    const { step } = bench({ burst: 1 })
    const guarded = guard(step, () => jsonResponse(200, { runs: [] }))
    const request = requestFor('GET', '/runs', { 'x-caller': 'alice' })
    const seen = [(await drive([], request, guarded)).response.status, (await drive([], request, guarded)).response.status]
    expect(seen).toEqual([200, 429])
  })

  it('stands as a step ahead of a router', async () => {
    const { step } = bench({ burst: 1 })
    const table = router({ runs: route('GET', '/runs', () => jsonResponse(200, { runs: [] })) })
    const request = requestFor('GET', '/runs', { 'x-caller': 'alice' })
    const first = await drive([step as AnyStep, table as AnyStep], request)
    const second = await drive([step as AnyStep, table as AnyStep], request)
    expect([first.response.status, second.response.status, second.context.annotations]).toEqual([
      200,
      429,
      [
        ['limit', 'runs.write'],
        ['failure', 'rate-limited'],
      ],
    ])
  })

  it('reads what an earlier step added to the context', async () => {
    const { store, clock } = bench()
    const identify: Step<object, { readonly caller: string }> = (request, _context, next) =>
      next({ caller: `${request.headers['x-caller']}` })
    const perCaller = rateLimit<{ readonly caller: string }>(
      { name: 'runs.write', store, limit: 1, perMs: 60000, subject: (_request, { caller }) => ({ tenant: 'acme', key: caller }) },
      { now: clock.now }
    )
    const limited = chain(identify, perCaller)
    expect([...(await statuses(limited, 2, 'alice')), ...(await statuses(limited, 1, 'bob'))]).toEqual([200, 429, 200])
  })
})
