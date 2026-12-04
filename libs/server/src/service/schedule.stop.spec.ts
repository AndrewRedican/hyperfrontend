import type { ScheduleKit } from './__test-utils__/schedule-kit'
import type { Schedule, ScheduleOptions } from './schedule-options'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { never, pending, scheduleKit } from './__test-utils__/schedule-kit'
import { startSchedule } from './schedule'

// note: The interval of every schedule here, one minute.
const E = 60000

/** A schedule's close, and whether it has resolved. */
interface Closing {
  /** The promise `close()` returned. */
  readonly promise: Promise<void>
  /** Whether that promise has resolved. */
  resolved: boolean
}

/**
 * Starts a schedule named `work` on a kit, with the kit's turn unless the options name another.
 *
 * @param kit - The stand-ins the schedule runs on.
 * @param options - The options that differ from a schedule of one minute with nothing else.
 * @returns The running schedule.
 */
const start = (kit: ScheduleKit, options: Partial<ScheduleOptions> = {}): Schedule =>
  startSchedule({ name: 'work', everyMs: E, turn: kit.turn, ...options }, kit.deps)

/**
 * Closes a schedule and watches whether the close has resolved.
 *
 * @param schedule - The schedule to close.
 * @returns The close and its state.
 */
const close = (schedule: Schedule): Closing => {
  const closing: Closing = { promise: schedule.close(), resolved: false }
  void closing.promise.then(() => {
    closing.resolved = true
  })
  return closing
}

/**
 * Starts a schedule, runs its first turn to completion and leaves it waiting for the next.
 *
 * @param kit - The stand-ins the schedule runs on.
 * @param options - The options that differ.
 * @returns The schedule, between its first and its second turn.
 */
const startBetweenTurns = async (kit: ScheduleKit, options: Partial<ScheduleOptions> = {}): Promise<Schedule> => {
  const schedule = start(kit, options)
  await kit.clock.run(0)
  kit.runs[0].resolve()
  await flushPromises()
  return schedule
}

describe('startSchedule closed between two turns', () => {
  it('resolves its close, leaves no timer pending and starts no turn afterwards', async () => {
    const kit = scheduleKit()
    const schedule = await startBetweenTurns(kit)
    await schedule.close()
    const pendingAfter = kit.clock.pending()
    await kit.clock.run(10 * E)
    expect({ pendingAfter, turns: kit.runs.length }).toEqual({ pendingAfter: [], turns: 1 })
  })

  it('ends the same way when its signal aborts, and a close after it resolves', async () => {
    const kit = scheduleKit()
    const controller = new AbortController()
    const schedule = startSchedule({ name: 'work', everyMs: E, turn: kit.turn }, { ...kit.deps, signal: controller.signal })
    await kit.clock.run(0)
    kit.runs[0].resolve()
    await flushPromises()
    controller.abort()
    const pendingAfter = kit.clock.pending()
    await kit.clock.run(10 * E)
    const closed = await schedule.close().then(() => 'closed')
    expect({ pendingAfter, turns: kit.runs.length, closed }).toEqual({ pendingAfter: [], turns: 1, closed: 'closed' })
  })

  it('returns the same promise from every close', async () => {
    const kit = scheduleKit()
    const schedule = await startBetweenTurns(kit)
    expect(schedule.close()).toBe(schedule.close())
  })

  it('starts no turn when it is closed after its timer fired and before the turn was called', async () => {
    const kit = scheduleKit()
    const schedule = start(kit)
    kit.clock.advance(0)
    await schedule.close()
    expect(kit.log).toEqual([])
  })

  it('adds one listener to its signal and takes it back when it ends', async () => {
    const kit = scheduleKit()
    const controller = new AbortController()
    const listeners: string[] = []
    const signal = Object.assign(controller.signal, {
      addEventListener: (type: string) => void listeners.push(`add:${type}`),
      removeEventListener: (type: string) => void listeners.push(`remove:${type}`),
    })
    await startSchedule({ name: 'work', everyMs: E, turn: kit.turn }, { ...kit.deps, signal }).close()
    expect(listeners).toEqual(['add:abort', 'remove:abort'])
  })
})

describe('startSchedule closed during a turn', () => {
  it('aborts the signal of the turn in flight when it is closed, before the turn settles', async () => {
    const kit = scheduleKit()
    const schedule = start(kit)
    await kit.clock.run(0)
    void schedule.close()
    expect(kit.contexts[0].signal.aborted).toBe(true)
  })

  it('reports a turn that then rejects as stopped, with no failure and no failure counted', async () => {
    const kit = scheduleKit()
    const schedule = start(kit)
    await kit.clock.run(0)
    const closing = schedule.close()
    kit.runs[0].reject(new Error('aborted'))
    await closing
    expect(kit.events).toEqual([
      { type: 'turn', schedule: 'work', outcome: 'stopped', durationMs: 0, failures: 0, sinceCompletionMs: null, annotations: {} },
    ])
  })

  it('resolves its close only after the stopped turn has settled', async () => {
    const kit = scheduleKit()
    const schedule = start(kit)
    await kit.clock.run(0)
    const closing = close(schedule)
    await flushPromises()
    const before = closing.resolved
    kit.runs[0].reject(new Error('aborted'))
    await flushPromises()
    expect({ before, after: closing.resolved }).toEqual({ before: false, after: true })
  })

  it('reports a turn that then resolves as completed, writes it although the schedule has ended, and resolves after the write', async () => {
    const kit = scheduleKit()
    const write = pending<void>()
    kit.memory.write = () => write.promise
    const schedule = start(kit, { memory: kit.memory.memory })
    await kit.clock.run(0)
    const closing = close(schedule)
    kit.runs[0].resolve()
    await flushPromises()
    const before = { log: [...kit.log], resolved: closing.resolved }
    write.resolve()
    await flushPromises()
    expect({ before, after: closing.resolved }).toEqual({
      before: { log: ['read', 'turn', 'turn:completed', 'write'], resolved: false },
      after: true,
    })
  })

  it('never resolves its close while a turn without a deadline ignores its signal', async () => {
    const kit = scheduleKit()
    const schedule = start(kit)
    await kit.clock.run(0)
    const closing = close(schedule)
    await kit.clock.run(86400000)
    expect(closing.resolved).toBe(false)
  })

  it('gives up a turn that ignores its signal at its deadline: one stopped event, and the close resolves', async () => {
    const kit = scheduleKit()
    const schedule = start(kit, { maxTurnMs: 1000 })
    await kit.clock.run(0)
    const closing = close(schedule)
    await kit.clock.run(1000)
    expect({ events: kit.events, resolved: closing.resolved }).toEqual({
      events: [
        { type: 'turn', schedule: 'work', outcome: 'stopped', durationMs: 1000, failures: 0, sinceCompletionMs: null, annotations: {} },
      ],
      resolved: true,
    })
  })

  it('reports a turn that calls close without awaiting it and returns as completed, and resolves the promise it got', async () => {
    const kit = scheduleKit()
    const closes: Promise<void>[] = []
    const schedule: Schedule = start(kit, { turn: () => void closes.push(schedule.close()) })
    await kit.clock.run(0)
    await closes[0]
    expect(kit.log).toEqual(['turn:completed'])
  })

  it('tells a turn that closed the schedule in its own first part through its signal', async () => {
    const kit = scheduleKit()
    const aborted: boolean[] = []
    const schedule: Schedule = start(kit, {
      turn: async ({ signal }) => {
        void schedule.close()
        await flushPromises()
        aborted.push(signal.aborted)
      },
    })
    await kit.clock.run(0)
    await schedule.close()
    expect(aborted).toEqual([true])
  })

  it('still writes and resolves its close when the sink closes it on the completed event', async () => {
    const kit = scheduleKit()
    const closes: Promise<void>[] = []
    const schedule: Schedule = startSchedule(
      { name: 'work', everyMs: E, turn: () => undefined, memory: kit.memory.memory },
      { ...kit.deps, report: (event) => void (event.type === 'turn' && closes.push(schedule.close())) }
    )
    await kit.clock.run(0)
    await closes[0]
    expect(kit.memory.writes.length).toBe(1)
  })
})

describe('startSchedule closed during a call to its memory', () => {
  it('aborts the signal of the first read, resolves its close and never calls the turn', async () => {
    const kit = scheduleKit()
    kit.memory.read = () => never()
    const schedule = start(kit, { memory: kit.memory.memory })
    await kit.clock.run(0)
    await schedule.close()
    const pendingAfter = kit.clock.pending()
    await kit.clock.run(10 * E)
    expect({ aborted: kit.memory.reads[0][1].aborted, pendingAfter, log: kit.log }).toEqual({
      aborted: true,
      pendingAfter: [],
      log: ['read'],
    })
  })

  it('waits for a write that settles 300 ms later', async () => {
    const kit = scheduleKit()
    const write = pending<void>()
    kit.memory.write = () => write.promise
    const schedule = await startBetweenTurns(kit, { memory: kit.memory.memory })
    const closing = close(schedule)
    await kit.clock.run(299)
    const before = closing.resolved
    write.resolve()
    await flushPromises()
    expect({ before, after: closing.resolved, failures: kit.failures() }).toEqual({ before: false, after: true, failures: [] })
  })

  it('gives a write that never settles two more seconds, then reports it and resolves', async () => {
    const kit = scheduleKit()
    kit.memory.write = () => never()
    const schedule = await startBetweenTurns(kit, { memory: kit.memory.memory })
    const closing = close(schedule)
    await kit.clock.run(1999)
    const before = closing.resolved
    await kit.clock.run(1)
    expect({ before, after: closing.resolved, failures: kit.failures().map((event) => [event.code, event.name]) }).toEqual({
      before: false,
      after: true,
      failures: [['schedule-memory-write', 'TimeoutError']],
    })
  })

  it('lets the ten seconds of a write end first when they do: closed 9500 ms after the write was sent, it resolves 500 ms later', async () => {
    const kit = scheduleKit()
    kit.memory.write = () => never()
    const schedule = await startBetweenTurns(kit, { memory: kit.memory.memory })
    await kit.clock.run(9500)
    const closing = close(schedule)
    await kit.clock.run(499)
    const before = closing.resolved
    await kit.clock.run(1)
    expect({ before, after: closing.resolved, pending: kit.clock.pending() }).toEqual({ before: false, after: true, pending: [] })
  })

  it('gives a write sent after it ended two seconds', async () => {
    const kit = scheduleKit()
    kit.memory.write = () => never()
    const schedule = start(kit, { memory: kit.memory.memory })
    await kit.clock.run(0)
    const closing = close(schedule)
    kit.runs[0].resolve()
    await flushPromises()
    expect({ pending: kit.clock.pending(), resolved: closing.resolved }).toEqual({ pending: [2000], resolved: false })
  })

  it('resolves 4000 ms after the turn settled when neither the write nor the release ever settles', async () => {
    const kit = scheduleKit()
    kit.memory.write = () => never()
    kit.lease.release = () => never()
    const schedule = start(kit, { memory: kit.memory.memory, lease: kit.lease.lease, maxTurnMs: 30000 })
    await kit.clock.run(0)
    const closing = close(schedule)
    kit.runs[0].resolve()
    await kit.clock.run(3999)
    const before = closing.resolved
    await kit.clock.run(1)
    expect({ before, after: closing.resolved }).toEqual({ before: false, after: true })
  })
})

describe('startSchedule once its close has resolved', () => {
  it('reports nothing and calls nothing when a turn it gave up settles afterwards', async () => {
    const kit = scheduleKit()
    const schedule = start(kit, { memory: kit.memory.memory, lease: kit.lease.lease, maxTurnMs: 1000 })
    await kit.clock.run(0)
    const closing = schedule.close()
    await kit.clock.run(1000)
    await closing
    const log = [...kit.log]
    kit.runs[0].resolve()
    await kit.clock.run(10 * E)
    expect(kit.log).toEqual(log)
  })

  it('leaves no unhandled rejection when the read it abandoned rejects afterwards', async () => {
    const kit = scheduleKit()
    const read = pending<number | null>()
    kit.memory.read = () => read.promise
    const schedule = start(kit, { memory: kit.memory.memory })
    await kit.clock.run(0)
    await schedule.close()
    read.reject(new Error('store-closed'))
    // why: the runner fails this file on an unhandled rejection, so reaching the assertion is the proof
    expect(await flushPromises()).toBeUndefined()
  })

  it('leaves no unhandled rejection when a write that ran out of time rejects afterwards', async () => {
    const kit = scheduleKit()
    const write = pending<void>()
    kit.memory.write = () => write.promise
    const schedule = await startBetweenTurns(kit, { memory: kit.memory.memory })
    const closing = schedule.close()
    await kit.clock.run(2000)
    await closing
    write.reject(new Error('store-closed'))
    // why: the runner fails this file on an unhandled rejection, so reaching the assertion is the proof
    expect(await flushPromises()).toBeUndefined()
  })

  it('reports nothing when a write that ran out of time rejects afterwards', async () => {
    const kit = scheduleKit()
    const write = pending<void>()
    kit.memory.write = () => write.promise
    const schedule = await startBetweenTurns(kit, { memory: kit.memory.memory })
    const closing = schedule.close()
    await kit.clock.run(2000)
    await closing
    const log = [...kit.log]
    write.reject(new Error('store-closed'))
    await flushPromises()
    expect(kit.log).toEqual(log)
  })
})

describe('startSchedule and a turn past its deadline', () => {
  it('reports nothing more when a turn that timed out rejects, and calls the next turn an interval after that rejection', async () => {
    const kit = scheduleKit()
    start(kit, { maxTurnMs: 1000 })
    await kit.clock.run(1000)
    await kit.clock.run(200)
    kit.runs[0].reject(new Error('aborted'))
    await flushPromises()
    const pendingAfter = kit.clock.pending()
    await kit.clock.run(E)
    expect({ pendingAfter, log: kit.log }).toEqual({ pendingAfter: [E], log: ['turn', 'turn:timed-out', 'turn'] })
  })

  it('starts no further turn while a turn that timed out has not settled', async () => {
    const kit = scheduleKit()
    start(kit, { maxTurnMs: 1000 })
    await kit.clock.run(10 * E)
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({ log: ['turn', 'turn:timed-out'], pending: [] })
  })

  it('resolves a close after the deadline without the turn settling', async () => {
    const kit = scheduleKit()
    const schedule = start(kit, { maxTurnMs: 1000 })
    await kit.clock.run(1000)
    const closed = await schedule.close().then(() => 'closed')
    expect({ closed, log: kit.log, stalled: schedule.stalled() }).toEqual({
      closed: 'closed',
      log: ['turn', 'turn:timed-out'],
      stalled: true,
    })
  })
})
