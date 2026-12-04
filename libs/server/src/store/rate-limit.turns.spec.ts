import type { Step } from '../service/contract'
import type { Asked, WatchedStore } from './__test-utils__/rate-limit-kit'
import type { RateLimitOptions } from './rate-limit'
import { createDeferred, describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { recordingContext } from '../identity/__test-utils__/requests'
import { handClock } from '../service/__test-utils__/hand-clock'
import { textOf } from './__test-utils__/harness'
import { ask, byCaller, slowStore, watchedStore } from './__test-utils__/rate-limit-kit'
import { memoryKeyValueStore } from './kv-memory'
import { rateLimit } from './rate-limit'
import { sha256Hex } from './rules'
import { storeError } from './store-error'

const START = 1700000000000

/**
 * Builds a limit of 600 requests a minute per caller on a memory store whose calls are counted, as one process holds it.
 *
 * @param options - Options that replace the sound ones.
 * @returns The limit and the watched store.
 */
const counted = (options: Partial<RateLimitOptions> = {}): { step: Step; watched: WatchedStore } => {
  const clock = handClock()
  const watched = watchedStore(memoryKeyValueStore({}, { now: clock.now }))
  return {
    watched,
    step: rateLimit(
      { name: 'runs.write', store: watched.store, limit: 600, perMs: 60000, subject: byCaller, ...options },
      { now: clock.now }
    ),
  }
}

/**
 * Sends requests of one caller at one instant: every one of them has reached the limit before any is decided.
 *
 * @param step - The limit.
 * @param count - How many requests to send.
 * @param caller - Who sends them; `alice` when omitted.
 * @returns What each came to, in the order they were sent.
 */
const atOnce = (step: Step, count: number, caller = 'alice'): Promise<Asked[]> =>
  Promise.all(Array.from({ length: count }, () => ask(step, caller)))

/**
 * Counts what a burst came to.
 *
 * @param asked - What each request came to.
 * @returns How many were admitted and how many were refused as limited.
 */
const tally = (asked: readonly Asked[]): { admitted: number; refused: number } => ({
  admitted: asked.filter(({ status }) => status === 200).length,
  refused: asked.filter(({ status }) => status === 429).length,
})

describe('rateLimit, requests of one subject at one instant', () => {
  for (const count of [20, 200]) {
    it(`admits ${count} of ${count} against 600 tokens, with two store operations each`, async () => {
      const { step, watched } = counted()
      expect({ ...tally(await atOnce(step, count)), operations: watched.calls.length }).toEqual({
        admitted: count,
        refused: 0,
        operations: 2 * count,
      })
    })
  }

  it('admits 200 of 200 that were all released by one promise ahead of the limit', async () => {
    const { step, watched } = counted()
    const gate = createDeferred<void>()
    const asked = Promise.all(Array.from({ length: 200 }, () => gate.promise.then(() => ask(step))))
    gate.resolve()
    expect({ ...tally(await asked), operations: watched.calls.length }).toEqual({ admitted: 200, refused: 0, operations: 400 })
  })

  it('admits 10 of 200 against a bucket of 10, and reads once for each one it refuses', async () => {
    const { step, watched } = counted({ burst: 10 })
    expect({ ...tally(await atOnce(step, 200)), operations: watched.calls.length }).toEqual({ admitted: 10, refused: 190, operations: 210 })
  })

  it('admits 1000 of 1000 against a bucket of 600000', async () => {
    const { step, watched } = counted({ limit: 600000 })
    expect({ ...tally(await atOnce(step, 1000)), operations: watched.calls.length }).toEqual({
      admitted: 1000,
      refused: 0,
      operations: 2000,
    })
  })

  it('admits 1024 of 1500 and refuses the other 476 at once, without a store operation', async () => {
    const { step, watched } = counted({ limit: 600000 })
    expect({ ...tally(await atOnce(step, 1500)), operations: watched.calls.length }).toEqual({
      admitted: 1024,
      refused: 476,
      operations: 2048,
    })
  })

  it('refuses the 1025th request with a second to wait, annotated like any refusal', async () => {
    const { step } = counted({ limit: 600000 })
    const last = (await atOnce(step, 1025))[1024] as Asked
    expect({ status: last.status, retryAfter: last.retryAfter, annotations: last.context.annotations }).toEqual({
      status: 429,
      retryAfter: '1',
      annotations: [
        ['limit', 'runs.write'],
        ['failure', 'rate-limited'],
      ],
    })
  })

  it('holds nothing for a subject once its requests have decided', async () => {
    const { step } = counted({ limit: 600000 })
    await atOnce(step, 1500)
    expect(tally(await atOnce(step, 1024))).toEqual({ admitted: 1024, refused: 0 })
  })

  it('admits them in the order they arrived', async () => {
    const { step } = counted()
    const order: number[] = []
    await Promise.all(Array.from({ length: 20 }, (_, sent) => ask(step, 'alice', recordingContext(), () => order.push(sent))))
    expect(order).toEqual(Array.from({ length: 20 }, (_, sent) => sent))
  })

  it('spends one token for each request it admits', async () => {
    const { step, watched } = counted()
    await atOnce(step, 200)
    const entry = await watched.store.get('acme', `rate/runs.write/${sha256Hex('alice')}`)
    expect(entry === null ? null : textOf(entry.value)).toBe(`400 ${START}`)
  })

  it('does not hold the next request when one fails', async () => {
    const clock = handClock()
    const store = memoryKeyValueStore({}, { now: clock.now })
    let reads = 0
    const step = rateLimit(
      {
        name: 'runs.write',
        limit: 600,
        perMs: 60000,
        subject: byCaller,
        store: {
          ...store,
          get: (tenant, key) => {
            reads += 1
            return reads === 1 ? Promise.reject(storeError('store-corrupt')) : store.get(tenant, key)
          },
        },
      },
      { now: clock.now }
    )
    expect((await atOnce(step, 3)).map(({ status }) => status)).toEqual([500, 200, 200])
  })

  it('lets two limits on one store, as two processes hold them, admit every request while the bucket holds tokens', async () => {
    const clock = handClock()
    const store = memoryKeyValueStore({}, { now: clock.now })
    const [first, second] = [1, 2].map(() =>
      rateLimit({ name: 'runs.write', store, limit: 600, perMs: 60000, subject: byCaller }, { now: clock.now })
    )
    const asked = await Promise.all(Array.from({ length: 40 }, (_, sent) => ask((sent % 2 === 0 ? first : second) as Step)))
    const entry = await store.get('acme', `rate/runs.write/${sha256Hex('alice')}`)
    expect({ ...tally(asked), state: entry === null ? null : textOf(entry.value) }).toEqual({
      admitted: 40,
      refused: 0,
      state: `560 ${START}`,
    })
  })
})

describe('rateLimit, a store with a round trip', () => {
  /**
   * Builds a limit on a store whose every call takes five milliseconds of a hand clock.
   *
   * @param options - Options that replace the sound ones.
   * @returns The limit, the clock, and the watched store behind the delay.
   */
  const distant = (options: Partial<RateLimitOptions> = {}): { step: Step; clock: ReturnType<typeof handClock>; watched: WatchedStore } => {
    const clock = handClock()
    const watched = watchedStore(memoryKeyValueStore({}, { now: clock.now }))
    return {
      clock,
      watched,
      step: rateLimit(
        {
          name: 'runs.write',
          store: slowStore(watched.store, clock, 5),
          limit: 60,
          perMs: 60000,
          burst: 600,
          subject: byCaller,
          ...options,
        },
        { now: clock.now }
      ),
    }
  }

  it('admits 20 of 20 one after the other, each two round trips after the one ahead of it', async () => {
    const { step, clock } = distant()
    const answeredAt: number[] = []
    const asked = Array.from({ length: 20 }, () => ask(step, 'alice', recordingContext(), () => answeredAt.push(clock.now() - START)))
    await clock.run(200)
    await Promise.all(asked)
    expect(answeredAt).toEqual(Array.from({ length: 20 }, (_, sent) => 10 * (sent + 1)))
  })

  it('admits them in the order they arrived', async () => {
    const { step, clock } = distant()
    const order: number[] = []
    const asked = Array.from({ length: 20 }, (_, sent) => ask(step, 'alice', recordingContext(), () => order.push(sent)))
    await clock.run(200)
    await Promise.all(asked)
    expect(order).toEqual(Array.from({ length: 20 }, (_, sent) => sent))
  })

  it('admits what the bucket holds and refuses the rest, in order', async () => {
    const { step, clock, watched } = distant({ burst: 3 })
    const asked = Array.from({ length: 5 }, () => ask(step))
    await clock.run(100)
    expect({ seen: (await Promise.all(asked)).map(({ status }) => status), operations: watched.calls.length }).toEqual({
      seen: [200, 200, 200, 429, 429],
      operations: 8,
    })
  })

  it('does not make one subject wait for another', async () => {
    const { step, clock } = distant()
    const answeredAt: [string, number][] = []
    const asked = ['alice', 'alice', 'alice', 'bob'].map((caller) =>
      ask(step, caller, recordingContext(), () => answeredAt.push([caller, clock.now() - START]))
    )
    await clock.run(30)
    await Promise.all(asked)
    expect(answeredAt).toEqual([
      ['alice', 10],
      ['bob', 10],
      ['alice', 20],
      ['alice', 30],
    ])
  })

  it('answers a waiting request whose signal aborts at once, with a 503 and no store operation, and lets the next proceed', async () => {
    const { step, clock, watched } = distant()
    const leaving = recordingContext()
    const [first, second, third] = [ask(step), ask(step, 'alice', leaving), ask(step)]
    leaving.abort()
    const left = await second
    await clock.run(20)
    expect({
      left: [left.status, left.retryAfter, left.context.annotations, left.context.reports],
      others: [(await first).status, (await third).status],
      operations: watched.calls.length,
    }).toEqual({ left: [503, '1', [['failure', 'rate-limit-unavailable']], []], others: [200, 200], operations: 4 })
  })

  it('spends no token for a request that left the line', async () => {
    const { step, clock, watched } = distant()
    const leaving = recordingContext()
    const asked = [ask(step), ask(step, 'alice', leaving), ask(step)]
    leaving.abort()
    await clock.run(20)
    await Promise.all(asked)
    expect(watched.written.map((state) => Math.floor(Number(state.split(' ')[0])))).toEqual([599, 598])
  })

  it('does not let a request that left the line through under whenUnavailable allow', async () => {
    const { step, clock } = distant({ whenUnavailable: 'allow' })
    const leaving = recordingContext()
    const reached: string[] = []
    const asked = [ask(step), ask(step, 'alice', leaving, () => reached.push('left'))]
    leaving.abort()
    await clock.run(10)
    expect({ seen: (await Promise.all(asked)).map(({ status }) => status), reached }).toEqual({ seen: [200, 503], reached: [] })
  })

  it('answers a request that arrives aborted behind another at once, with a 503', async () => {
    const { step, clock, watched } = distant()
    const gone = recordingContext()
    gone.abort()
    const first = ask(step)
    const second = await ask(step, 'alice', gone)
    await clock.run(10)
    expect({ seen: [(await first).status, second.status], operations: watched.calls.length }).toEqual({ seen: [200, 503], operations: 2 })
  })

  it('decides a request that arrives aborted with nobody ahead of it like any other', async () => {
    const { step, clock } = distant()
    const gone = recordingContext()
    gone.abort()
    const asked = ask(step, 'alice', gone)
    await clock.run(10)
    expect((await asked).status).toBe(200)
  })

  it('goes on deciding a request whose signal aborts after its turn has come', async () => {
    const { step, clock, watched } = distant()
    const late = recordingContext()
    const asked = [ask(step), ask(step, 'alice', late), ask(step)]
    await clock.run(10)
    late.abort()
    await clock.run(20)
    expect({ seen: (await Promise.all(asked)).map(({ status }) => status), operations: watched.calls.length }).toEqual({
      seen: [200, 200, 200],
      operations: 6,
    })
  })

  it('takes its listener off the signal of a request once its turn has come', async () => {
    const { step, clock } = distant()
    const listeners: string[] = []
    const signal = {
      aborted: false,
      addEventListener: () => void listeners.push('added'),
      removeEventListener: () => void listeners.push('removed'),
    } as unknown as AbortSignal
    const asked = [ask(step), ask(step, 'alice', { ...recordingContext(), signal }), ask(step, 'alice', { ...recordingContext(), signal })]
    const waiting = [...listeners]
    await clock.run(30)
    await Promise.all(asked)
    expect({ waiting, settled: listeners }).toEqual({ waiting: ['added', 'added'], settled: ['added', 'added', 'removed', 'removed'] })
  })

  it('keeps the place of the requests behind one that left', async () => {
    const { step, clock } = distant()
    const leaving = recordingContext()
    const order: string[] = []
    const asked = ['first', 'second', 'third', 'fourth'].map((label) =>
      ask(step, 'alice', label === 'second' ? leaving : recordingContext(), () => order.push(label))
    )
    await flushPromises()
    leaving.abort()
    await clock.run(30)
    await Promise.all(asked)
    expect(order).toEqual(['first', 'third', 'fourth'])
  })
})
