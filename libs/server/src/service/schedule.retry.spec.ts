import type { ScheduleKit } from './__test-utils__/schedule-kit'
import type { RetryPolicy } from './retry'
import type { Schedule, ScheduleOptions } from './schedule-options'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { scheduleKit } from './__test-utils__/schedule-kit'
import { startSchedule } from './schedule'

// note: The interval of every schedule here unless a test names another, one hour.
const E = 3600000

// note: Three attempts, waits of one and two seconds, no jitter.
const RETRY: RetryPolicy = { attempts: 3, baseMs: 1000, factor: 2, capMs: 60000, jitter: 0 }

/**
 * Starts a schedule named `work` with the retry policy, on a kit and with the kit's turn, and runs the clock to its first turn.
 *
 * @param kit - The stand-ins the schedule runs on.
 * @param options - The options that differ.
 * @returns The running schedule, its first turn in flight.
 */
const start = async (kit: ScheduleKit, options: Partial<ScheduleOptions> = {}): Promise<Schedule> => {
  const schedule = startSchedule({ name: 'work', everyMs: E, turn: kit.turn, retry: RETRY, ...options }, kit.deps)
  await kit.clock.run(0)
  return schedule
}

/**
 * Fails the turn in flight and lets what follows it settle.
 *
 * @param kit - The stand-ins, whose last turn is in flight.
 */
const fail = async (kit: ScheduleKit): Promise<void> => {
  kit.runs[kit.runs.length - 1].reject(new Error('failed'))
  await flushPromises()
}

/**
 * Fails the turn in flight, then runs the clock through the wait that follows it.
 *
 * @param kit - The stand-ins, whose last turn is in flight.
 * @returns The delay of the timer that was pending after the failure.
 */
const failAndWait = async (kit: ScheduleKit): Promise<number> => {
  await fail(kit)
  const [delay] = kit.clock.pending()
  await kit.clock.run(delay)
  return delay
}

describe('startSchedule with a retry', () => {
  it('calls the next turn 1000 ms after a turn that failed', async () => {
    const kit = scheduleKit()
    await start(kit)
    await fail(kit)
    const pendingAfter = kit.clock.pending()
    await kit.clock.run(1000)
    expect({ pendingAfter, turns: kit.runs.length }).toEqual({ pendingAfter: [1000], turns: 2 })
  })

  it('calls the third turn 2000 ms after the second failed', async () => {
    const kit = scheduleKit()
    await start(kit)
    await failAndWait(kit)
    await fail(kit)
    expect(kit.clock.pending()).toEqual([2000])
  })

  it('waits the whole interval after the third turn failed: the attempts are spent', async () => {
    const kit = scheduleKit()
    await start(kit)
    await failAndWait(kit)
    await failAndWait(kit)
    await fail(kit)
    expect(kit.clock.pending()).toEqual([E])
  })

  it('starts the sequence again after the whole interval: a fourth turn that fails is retried 1000 ms later', async () => {
    const kit = scheduleKit()
    await start(kit)
    expect([await failAndWait(kit), await failAndWait(kit), await failAndWait(kit), await failAndWait(kit)]).toEqual([1000, 2000, E, 1000])
  })

  it('counts every failed turn of a sequence and of the next in the failures of its events', async () => {
    const kit = scheduleKit()
    await start(kit)
    await failAndWait(kit)
    await failAndWait(kit)
    await failAndWait(kit)
    await fail(kit)
    expect(kit.turns().map((event) => event.failures)).toEqual([1, 2, 3, 4])
  })

  it('waits the whole interval after a retry that completed', async () => {
    const kit = scheduleKit()
    await start(kit)
    await failAndWait(kit)
    kit.runs[1].resolve()
    await flushPromises()
    expect(kit.clock.pending()).toEqual([E])
  })

  it('counts the interval from the start of a retry that completed when it has a memory', async () => {
    const kit = scheduleKit()
    await start(kit, { memory: kit.memory.memory })
    await failAndWait(kit)
    await kit.clock.run(300)
    kit.runs[1].resolve()
    await flushPromises()
    expect(kit.clock.pending()).toEqual([E - 300])
  })

  it('starts a new sequence after a completed turn: the next failure is retried 1000 ms later', async () => {
    const kit = scheduleKit()
    await start(kit)
    await failAndWait(kit)
    await failAndWait(kit)
    kit.runs[2].resolve()
    await flushPromises()
    await kit.clock.run(E)
    await fail(kit)
    expect(kit.clock.pending()).toEqual([1000])
  })

  it('never waits longer than the interval before a retry', async () => {
    const kit = scheduleKit()
    await start(kit, { everyMs: 500 })
    await fail(kit)
    expect(kit.clock.pending()).toEqual([500])
  })

  it('retries a turn that timed out 1000 ms after it settled, not after its deadline', async () => {
    const kit = scheduleKit()
    await start(kit, { maxTurnMs: 5000 })
    await kit.clock.run(5000)
    const atDeadline = kit.clock.pending()
    await kit.clock.run(200)
    await fail(kit)
    expect({ atDeadline, afterSettling: kit.clock.pending() }).toEqual({ atDeadline: [], afterSettling: [1000] })
  })

  it('does not retry a turn that was stopped', async () => {
    const kit = scheduleKit()
    const schedule = await start(kit)
    const closing = schedule.close()
    await fail(kit)
    await closing
    await kit.clock.run(E)
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({ log: ['turn', 'turn:stopped'], pending: [] })
  })

  it('removes the share of the wait that the random source draws: 750 ms for half of a jitter of a half', async () => {
    const kit = scheduleKit()
    const schedule = startSchedule(
      { name: 'work', everyMs: E, turn: kit.turn, retry: { ...RETRY, jitter: 0.5 } },
      { ...kit.deps, random: () => 0.5 }
    )
    await kit.clock.run(0)
    await fail(kit)
    const pendingAfter = kit.clock.pending()
    await schedule.close()
    expect(pendingAfter).toEqual([750])
  })

  it('draws from the random source once per retry, and never for a wait of the whole interval', async () => {
    const kit = scheduleKit()
    let draws = 0
    const random = (): number => {
      draws += 1
      return 0
    }
    startSchedule({ name: 'work', everyMs: E, turn: kit.turn, retry: RETRY }, { ...kit.deps, random })
    await kit.clock.run(0)
    const counts: number[] = [draws]
    while (counts.length < 4) {
      await failAndWait(kit)
      counts.push(draws)
    }
    expect(counts).toEqual([0, 1, 2, 2])
  })

  it('never draws from the random source without a retry', async () => {
    const kit = scheduleKit()
    let draws = 0
    const random = (): number => {
      draws += 1
      return 0
    }
    startSchedule({ name: 'work', everyMs: E, turn: kit.turn }, { ...kit.deps, random })
    await kit.clock.run(0)
    await failAndWait(kit)
    await fail(kit)
    expect(draws).toBe(0)
  })
})
