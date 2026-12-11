import type { ScheduleKit } from './__test-utils__/schedule-kit'
import type { Schedule, ScheduleOptions } from './schedule-options'
import { createDeferred, describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { never, pending, scheduleKit } from './__test-utils__/schedule-kit'
import { httpError } from './http-error'
import { startSchedule } from './schedule'

// note: The interval of every schedule here, one minute.
const E = 60000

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
 * Starts a schedule with the kit's memory and runs the clock to its first timer and through the first read.
 *
 * @param kit - The stand-ins, whose memory already answers what the spec wants.
 * @returns The running schedule, its first read settled.
 */
const startWithMemory = async (kit: ScheduleKit): Promise<Schedule> => {
  const schedule = start(kit, { memory: kit.memory.memory })
  await kit.clock.run(0)
  return schedule
}

/**
 * Completes the turn in flight and lets everything that follows it settle.
 *
 * @param kit - The stand-ins, whose last turn is in flight.
 */
const complete = async (kit: ScheduleKit): Promise<void> => {
  kit.runs[kit.runs.length - 1].resolve()
  await flushPromises()
}

describe('startSchedule at its start', () => {
  it('has called nothing and reported nothing before its one timer of 0 ms fires', () => {
    const kit = scheduleKit()
    start(kit)
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({ log: [], pending: [0] })
  })

  it('sets the same one timer with a memory, and reads nothing before it fires', () => {
    const kit = scheduleKit()
    start(kit, { memory: kit.memory.memory })
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({ log: [], pending: [0] })
  })

  it('is ended from birth on a signal that has already aborted', async () => {
    const kit = scheduleKit()
    const controller = new AbortController()
    controller.abort()
    const schedule = startSchedule(
      { name: 'work', everyMs: E, turn: kit.turn, memory: kit.memory.memory },
      { ...kit.deps, signal: controller.signal }
    )
    const pendingAtBirth = kit.clock.pending()
    await kit.clock.run(10 * E)
    const closed = await schedule.close().then(() => 'closed')
    expect({ pendingAtBirth, log: kit.log, completed: schedule.completed(), stalled: schedule.stalled(), closed }).toEqual({
      pendingAtBirth: [],
      log: [],
      completed: false,
      stalled: false,
      closed: 'closed',
    })
  })

  it('runs on the system clock, the wall clock and the platform random source when it is given no boundary', async () => {
    const called = createDeferred<number>()
    const before = Date.now()
    const schedule = startSchedule({ name: 'work', everyMs: E, turn: () => called.resolve(Date.now()) })
    const waited = (await called.promise) - before
    await schedule.close()
    // why: the first turn is on a timer of 0 ms and the next is one interval later, so the interval is the bound that tells them apart; a bound in milliseconds only measures how busy the machine is
    expect(waited).toBeLessThan(E)
  })

  it('calls the turn once when its first timer fires', async () => {
    const kit = scheduleKit()
    start(kit)
    await kit.clock.run(0)
    expect(kit.log).toEqual(['turn'])
  })

  it('returns a frozen schedule', () => {
    const kit = scheduleKit()
    expect(Object.isFrozen(start(kit))).toBe(true)
  })
})

describe('startSchedule and what its memory says', () => {
  it('calls the turn once the read has resolved no record, with no further timer', async () => {
    const kit = scheduleKit()
    await startWithMemory(kit)
    expect({ log: kit.log, pending: kit.clock.pending() }).toEqual({ log: ['read', 'turn'], pending: [] })
  })

  it('calls the turn at once for a record older than the interval', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() - E - 1
    await startWithMemory(kit)
    expect(kit.log).toEqual(['read', 'turn'])
  })

  it('does not call the turn before a record is an interval old', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() - 20000
    await startWithMemory(kit)
    await kit.clock.run(E - 20000 - 1)
    expect(kit.log).toEqual(['read'])
  })

  it('calls the turn when a record is an interval old', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() - 20000
    await startWithMemory(kit)
    await kit.clock.run(E - 20000)
    expect(kit.log).toEqual(['read', 'turn'])
  })

  it.each([
    ['one millisecond ahead', 1],
    ['a whole interval ahead', E],
  ])('counts a record %s as now, so the turn is not called before a whole interval', async (_title, ahead) => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() + ahead
    await startWithMemory(kit)
    await kit.clock.run(E - 1)
    expect(kit.log).toEqual(['read'])
  })

  it('calls the turn a whole interval after it read a record up to an interval ahead', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() + E
    await startWithMemory(kit)
    await kit.clock.run(E)
    expect(kit.log).toEqual(['read', 'turn'])
  })

  it('does not believe a record more than an interval ahead: the turn is called at once and the record is reported', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() + E + 1
    await startWithMemory(kit)
    expect({ log: kit.log, failures: kit.failures() }).toEqual({
      log: ['read', 'failure:schedule-memory-ahead', 'turn'],
      failures: [
        { type: 'failure', code: 'schedule-memory-ahead', name: 'RangeError', method: null, route: null, path: null, schedule: 'work' },
      ],
    })
  })

  it('reports a read that rejects, with the schedule it belongs to, and calls the turn', async () => {
    const kit = scheduleKit()
    kit.memory.read = () => Promise.reject(new SyntaxError('the record is no number'))
    await startWithMemory(kit)
    expect({ log: kit.log, failures: kit.failures() }).toEqual({
      log: ['read', 'failure:schedule-memory-read', 'turn'],
      failures: [
        { type: 'failure', code: 'schedule-memory-read', name: 'SyntaxError', method: null, route: null, path: null, schedule: 'work' },
      ],
    })
  })

  it('reports a read that throws before it returns a promise', async () => {
    const kit = scheduleKit()
    kit.memory.read = () => {
      throw new RangeError('no connection')
    }
    await startWithMemory(kit)
    expect(kit.failures().map((event) => [event.code, event.name])).toEqual([['schedule-memory-read', 'RangeError']])
  })

  it('freezes the failure event it reports', async () => {
    const kit = scheduleKit()
    kit.memory.read = () => Promise.reject(new Error('down'))
    await startWithMemory(kit)
    expect(Object.isFrozen(kit.failures()[0])).toBe(true)
  })

  it('gives a read that never settles ten seconds, then aborts its signal, reports it and calls the turn', async () => {
    const kit = scheduleKit()
    kit.memory.read = () => never()
    await startWithMemory(kit)
    const before = [...kit.log]
    await kit.clock.run(10000)
    expect({ before, aborted: kit.memory.reads[0][1].aborted, log: kit.log, name: kit.failures()[0].name }).toEqual({
      before: ['read'],
      aborted: true,
      log: ['read', 'failure:schedule-memory-read', 'turn'],
      name: 'TimeoutError',
    })
  })

  it.each([
    ['a negative number', -1],
    ['a fraction', 1.5],
    ['NaN', Number.NaN],
    ['a string', '1700000000000'],
    ['undefined', undefined],
  ])('reports a read that resolves %s as a failed read named TypeError, and calls the turn', async (_title, record) => {
    const kit = scheduleKit()
    kit.memory.record = record
    await startWithMemory(kit)
    expect({ log: kit.log, name: kit.failures()[0].name }).toEqual({
      log: ['read', 'failure:schedule-memory-read', 'turn'],
      name: 'TypeError',
    })
  })

  it('reads with its name and a signal that has not aborted', async () => {
    const kit = scheduleKit()
    await startWithMemory(kit)
    expect(kit.memory.reads.map(([name, signal]) => [name, signal.aborted])).toEqual([['work', false]])
  })

  it('is not completed before its read resolves', async () => {
    const kit = scheduleKit()
    kit.memory.read = () => never()
    const schedule = await startWithMemory(kit)
    expect(schedule.completed()).toBe(false)
  })

  it('is completed once it has read a record in the past', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() - 20000
    const schedule = await startWithMemory(kit)
    expect(schedule.completed()).toBe(true)
  })

  it('is completed once it has read a record that counts as now', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() + E
    const schedule = await startWithMemory(kit)
    expect(schedule.completed()).toBe(true)
  })

  it('is not completed by a record it does not believe', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() + E + 1
    const schedule = await startWithMemory(kit)
    expect(schedule.completed()).toBe(false)
  })

  it('reads its memory once, at its start, and never again without a lease', async () => {
    const kit = scheduleKit()
    start(kit, { memory: kit.memory.memory, turn: () => undefined })
    await kit.clock.run(3 * E)
    expect(kit.memory.reads.length).toBe(1)
  })
})

describe('startSchedule and the wait between two turns', () => {
  it('does not call the next turn before a whole interval has passed since the last one ended', async () => {
    const kit = scheduleKit()
    start(kit)
    await kit.clock.run(300)
    await complete(kit)
    await kit.clock.run(E - 1)
    expect(kit.runs.length).toBe(1)
  })

  it('calls the next turn a whole interval after the last one ended, however long that one took', async () => {
    const kit = scheduleKit()
    start(kit)
    await kit.clock.run(300)
    await complete(kit)
    await kit.clock.run(E)
    expect(kit.runs.length).toBe(2)
  })

  it('counts the interval from the start of a completed turn when it has a memory', async () => {
    const kit = scheduleKit()
    await startWithMemory(kit)
    await kit.clock.run(300)
    await complete(kit)
    const pendingAfter = kit.clock.pending()
    await kit.clock.run(E - 300)
    expect({ pendingAfter, turns: kit.runs.length }).toEqual({ pendingAfter: [E - 300], turns: 2 })
  })

  it('calls the next turn on one timer of 0 ms after a completed turn that took two intervals, with a memory', async () => {
    const kit = scheduleKit()
    await startWithMemory(kit)
    await kit.clock.run(2 * E)
    await complete(kit)
    const pendingAfter = kit.clock.pending()
    await kit.clock.run(0)
    expect({ pendingAfter, turns: kit.runs.length }).toEqual({ pendingAfter: [0], turns: 2 })
  })

  it.each([
    ['without a memory', false],
    ['with a memory', true],
  ])('waits a whole interval from the end of a failed turn, %s', async (_title, withMemory) => {
    const kit = scheduleKit()
    start(kit, withMemory ? { memory: kit.memory.memory } : {})
    await kit.clock.run(300)
    kit.runs[0].reject(new Error('failed'))
    await flushPromises()
    expect(kit.clock.pending()).toEqual([E])
  })

  it('runs one turn after a turn that took three intervals, and catches nothing up', async () => {
    const kit = scheduleKit()
    start(kit)
    await kit.clock.run(3 * E)
    await complete(kit)
    const pendingAfter = kit.clock.pending()
    await kit.clock.run(E)
    expect({ pendingAfter, turns: kit.runs.length }).toEqual({ pendingAfter: [E], turns: 2 })
  })

  it('chains an interval longer than one timer holds, and calls the turn when the last timer fires', async () => {
    const kit = scheduleKit()
    const timers: number[] = []
    const clock = { ...kit.clock, setTimeout: (callback: () => void, ms: number) => kit.clock.setTimeout(callback, timers.push(ms) && ms) }
    startSchedule({ name: 'work', everyMs: 5000000000, turn: kit.turn }, { ...kit.deps, clock })
    await kit.clock.run(0)
    await complete(kit)
    await kit.clock.run(4999999999)
    const before = kit.runs.length
    await kit.clock.run(1)
    expect({ timers: timers.slice(1), before, after: kit.runs.length }).toEqual({
      timers: [2147483647, 2147483647, 705032706],
      before: 1,
      after: 2,
    })
  })

  it('never starts a second turn while one is in flight', async () => {
    const kit = scheduleKit()
    start(kit)
    await kit.clock.run(10 * E)
    expect(kit.runs.length).toBe(1)
  })
})

describe('startSchedule and its memory after a turn', () => {
  it('reports a completed turn before it writes', async () => {
    const kit = scheduleKit()
    await startWithMemory(kit)
    await complete(kit)
    expect(kit.log).toEqual(['read', 'turn', 'turn:completed', 'write'])
  })

  it('writes the start of each completed turn, over the value it last read or wrote', async () => {
    const kit = scheduleKit()
    const first = kit.clock.now()
    await startWithMemory(kit)
    await kit.clock.run(300)
    await complete(kit)
    await kit.clock.run(E - 300)
    await complete(kit)
    expect(kit.memory.writes).toEqual([
      ['work', first, null],
      ['work', first + E, first],
    ])
  })

  it('reports a write that rejects, and stays completed', async () => {
    const kit = scheduleKit()
    kit.memory.write = () => Promise.reject(Object.assign(new Error('a store failure'), { name: 'StoreFailure' }))
    const schedule = await startWithMemory(kit)
    await complete(kit)
    expect({ failures: kit.failures(), completed: schedule.completed() }).toEqual({
      failures: [
        { type: 'failure', code: 'schedule-memory-write', name: 'StoreFailure', method: null, route: null, path: null, schedule: 'work' },
      ],
      completed: true,
    })
  })

  it('reports the code of an HttpError a write rejected with as the cause', async () => {
    const kit = scheduleKit()
    kit.memory.write = () => Promise.reject(httpError(503, 'store-busy'))
    await startWithMemory(kit)
    await complete(kit)
    expect(kit.failures()).toEqual([
      {
        type: 'failure',
        code: 'schedule-memory-write',
        name: 'HttpError',
        method: null,
        route: null,
        path: null,
        schedule: 'work',
        cause: 'store-busy',
      },
    ])
  })

  it('counts the interval from the start of a completed turn whose write rejected', async () => {
    const kit = scheduleKit()
    kit.memory.write = () => Promise.reject(new Error('down'))
    await startWithMemory(kit)
    await kit.clock.run(300)
    await complete(kit)
    expect(kit.clock.pending()).toEqual([E - 300])
  })

  it('hands the next write the value it last read when a write rejected', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() - E
    kit.memory.write = () => Promise.reject(new Error('down'))
    const read = kit.memory.record
    await startWithMemory(kit)
    await complete(kit)
    await kit.clock.run(E)
    await complete(kit)
    expect(kit.memory.writes.map(([, , replaces]) => replaces)).toEqual([read, read])
  })

  it('gives a write that never settles ten seconds, reports it, and starts the next wait', async () => {
    const kit = scheduleKit()
    kit.memory.write = () => never()
    await startWithMemory(kit)
    await complete(kit)
    const before = kit.clock.pending()
    await kit.clock.run(10000)
    expect({ before, name: kit.failures()[0].name, pending: kit.clock.pending() }).toEqual({
      before: [10000],
      name: 'TimeoutError',
      pending: [E - 10000],
    })
  })

  it('writes nothing after a turn that failed', async () => {
    const kit = scheduleKit()
    await startWithMemory(kit)
    kit.runs[0].reject(new Error('failed'))
    await flushPromises()
    expect(kit.log).toEqual(['read', 'turn', 'turn:failed'])
  })

  it('writes nothing after a turn that timed out, although it resolves later', async () => {
    const kit = scheduleKit()
    start(kit, { memory: kit.memory.memory, maxTurnMs: 1000 })
    await kit.clock.run(1000)
    await complete(kit)
    expect(kit.log).toEqual(['read', 'turn', 'turn:timed-out'])
  })

  it('writes nothing after a turn that was stopped', async () => {
    const kit = scheduleKit()
    const schedule = await startWithMemory(kit)
    const closing = schedule.close()
    kit.runs[0].reject(new Error('stopped'))
    await closing
    expect(kit.log).toEqual(['read', 'turn', 'turn:stopped'])
  })

  it('still calls the next turn an interval after the start of a turn whose write took time', async () => {
    const kit = scheduleKit()
    const write = pending<void>()
    kit.memory.write = () => write.promise
    await startWithMemory(kit)
    await complete(kit)
    await kit.clock.run(400)
    write.resolve()
    await flushPromises()
    expect(kit.clock.pending()).toEqual([E - 400])
  })

  it('writes over a record it read and did not believe', async () => {
    const kit = scheduleKit()
    const ahead = kit.clock.now() + E + 1
    kit.memory.record = ahead
    await startWithMemory(kit)
    await complete(kit)
    expect(kit.memory.writes).toEqual([['work', kit.clock.now(), ahead]])
  })

  it('writes over nothing after a read that rejected', async () => {
    const kit = scheduleKit()
    kit.memory.read = () => Promise.reject(new Error('down'))
    await startWithMemory(kit)
    await complete(kit)
    expect(kit.memory.writes).toEqual([['work', kit.clock.now(), null]])
  })
})
