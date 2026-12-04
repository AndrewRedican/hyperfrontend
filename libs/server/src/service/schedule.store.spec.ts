import type { KeyValueStore } from '../store/contract'
import type { HandClock } from './__test-utils__/hand-clock'
import type { Schedule } from './schedule-options'
import { describe, expect, it } from '@hyperfrontend/testing'
import { textOf } from '../store/__test-utils__/harness'
import { memoryKeyValueStore } from '../store/kv-memory'
import { storeLease } from '../store/lease'
import { storeMemory } from '../store/schedule-memory'
import { handClock } from './__test-utils__/hand-clock'
import { startSchedule } from './schedule'

/** Two replicas of one schedule on one key-value store and one hand clock, and what a spec reads of them. */
interface Replicas {
  /** The clock of the store and of both schedules' timers. */
  readonly clock: HandClock
  /** The wall time of that clock when the replicas were started. */
  readonly origin: number
  /** The store both replicas keep their lease and their record in. */
  readonly store: KeyValueStore
  /** The two schedules, the first on the store's wall time. */
  readonly schedules: readonly Schedule[]
  /** Every call of the turn, in order: the replica that ran it and the milliseconds since the replicas started. */
  readonly calls: [replica: string, at: number][]
  /** Every failure a replica reported, in order: the replica and the event's code. */
  readonly failures: [replica: string, code: string][]
  /**
   * Tells the most turns that were in flight at one moment.
   *
   * @returns 1 when no two turns ever overlapped.
   */
  atOnce(): number
  /**
   * Closes both schedules.
   *
   * @returns A promise that resolves once both have closed.
   */
  close(): Promise<void>
}

// note: The interval of every schedule here, one hour.
const E = 3600000

// note: How long every turn here takes.
const TURN_MS = 5000

// note: The lease time of every schedule here, the default, which is how long a replica that was refused the lease waits before it asks again.
const LEASE_MS = 30000

/**
 * Starts two schedules named `work`, each with a lease of its own holder and a memory on one memory key-value store under the tenant `svc`,
 * on one hand clock that the store reads too. A turn takes 5000 milliseconds of that clock.
 *
 * @param aheadMs - How far the wall time of the second replica runs ahead of the first's, which is the store's.
 * @returns The replicas, with nothing run yet.
 */
const replicas = (aheadMs = 0): Replicas => {
  const clock = handClock()
  const origin = clock.now()
  const store = memoryKeyValueStore({}, { now: clock.now })
  const calls: [string, number][] = []
  const failures: [string, string][] = []
  let inFlight = 0
  let most = 0
  const start = (holder: string, now: () => number): Schedule =>
    startSchedule(
      {
        name: 'work',
        everyMs: E,
        maxTurnMs: 600000,
        memory: storeMemory(store, 'svc'),
        lease: storeLease(store, 'svc', { holder }),
        turn: () =>
          new Promise<void>((resolve) => {
            calls.push([holder, clock.now() - origin])
            inFlight += 1
            most = Math.max(most, inFlight)
            clock.setTimeout(() => {
              inFlight -= 1
              resolve()
            }, TURN_MS)
          }),
      },
      { clock, now, report: (event) => void (event.type === 'failure' && failures.push([holder, event.code])) }
    )
  const schedules = [start('replica-a', clock.now), start('replica-b', () => clock.now() + aheadMs)]
  return {
    clock,
    origin,
    store,
    schedules,
    calls,
    failures,
    atOnce: () => most,
    close: async () => void (await Promise.all(schedules.map((schedule) => schedule.close()))),
  }
}

describe('two schedules of one name on one key-value store', () => {
  it('L23 call the turn three times in three intervals, each time it is due, and never twice at once', async () => {
    const pair = replicas()
    await pair.clock.run(3 * E - 1)
    await pair.close()
    expect({ at: pair.calls.map(([, at]) => at), atOnce: pair.atOnce() }).toEqual({ at: [0, E, 2 * E], atOnce: 1 })
  })
})

describe('two schedules of one name on one key-value store, the wall time of the second ten intervals ahead', () => {
  it('L32 call the turn at most twice in an interval: five times in four intervals, not once per turn', async () => {
    const pair = replicas(10 * E)
    await pair.clock.run(4 * E)
    await pair.close()
    expect(pair.calls).toEqual([
      ['replica-a', 0],
      ['replica-b', LEASE_MS],
      ['replica-b', E + LEASE_MS],
      ['replica-b', 2 * E + LEASE_MS],
      ['replica-b', 3 * E + LEASE_MS],
    ])
  })

  it('L32 report each record the first replica cannot believe once, and nothing from the second, to which a record is only old', async () => {
    const pair = replicas(10 * E)
    await pair.clock.run(4 * E)
    await pair.close()
    expect(pair.failures).toEqual([
      ['replica-a', 'schedule-memory-ahead'],
      ['replica-a', 'schedule-memory-ahead'],
      ['replica-a', 'schedule-memory-ahead'],
      ['replica-a', 'schedule-memory-ahead'],
    ])
  })

  it('L32 overrule the record of the second replica once it has gone and its record has stood for an interval, and write over it', async () => {
    const pair = replicas(10 * E)
    await pair.clock.run(LEASE_MS + TURN_MS)
    await pair.schedules[1].close()
    await pair.clock.run(4 * E - 1 - LEASE_MS - TURN_MS)
    await pair.close()
    const record = await pair.store.get('svc', 'schedule/work')
    expect({ calls: pair.calls, record: record === null ? null : textOf(record.value), failures: pair.failures }).toEqual({
      calls: [
        ['replica-a', 0],
        ['replica-b', LEASE_MS],
        ['replica-a', 2 * E],
        ['replica-a', 3 * E],
      ],
      record: `${pair.origin + 3 * E}`,
      failures: [['replica-a', 'schedule-memory-ahead']],
    })
  })
})
