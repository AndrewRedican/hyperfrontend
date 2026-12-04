import type { ScheduleKit } from './__test-utils__/schedule-kit'
import type { TurnEvent } from './events'
import type { Schedule, ScheduleOptions, TurnContext } from './schedule-options'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { scheduleKit } from './__test-utils__/schedule-kit'
import { httpError } from './http-error'
import { startSchedule } from './schedule'

// note: The interval of every schedule here, five seconds.
const E = 5000

/**
 * Starts a schedule named `work` on a kit and runs the clock to its first turn.
 *
 * @param kit - The stand-ins the schedule runs on.
 * @param options - The options that differ from a schedule of five seconds with the kit's turn and nothing else.
 * @returns The running schedule, its first turn called.
 */
const start = async (kit: ScheduleKit, options: Partial<ScheduleOptions> = {}): Promise<Schedule> => {
  const schedule = startSchedule({ name: 'work', everyMs: E, turn: kit.turn, ...options }, kit.deps)
  await kit.clock.run(0)
  return schedule
}

/**
 * Runs one turn of a schedule and returns its event.
 *
 * @param turn - The turn to run.
 * @returns The one event the sink was given.
 */
const eventOf = async (turn: (context: TurnContext) => void | Promise<void>): Promise<TurnEvent> => {
  const kit = scheduleKit()
  await start(kit, { turn })
  return kit.turns()[0]
}

/**
 * Reads the reason a turn's signal aborted with.
 *
 * @param kit - The stand-ins, whose first turn was told to stop.
 * @returns Whether the reason is an error, its name and its message.
 */
const reasonOf = (kit: ScheduleKit): unknown[] => {
  const reason: unknown = kit.contexts[0].signal.reason
  return [reason instanceof Error, (reason as Error).name, (reason as Error).message]
}

describe('a turn of a schedule and its event', () => {
  it('reports a turn that returns as completed, with no failure counted', async () => {
    expect(await eventOf(() => undefined)).toEqual({
      type: 'turn',
      schedule: 'work',
      outcome: 'completed',
      durationMs: 0,
      failures: 0,
      sinceCompletionMs: null,
      annotations: {},
    })
  })

  it('measures a turn that resolves after 250 ms on the clock', async () => {
    const kit = scheduleKit()
    await start(kit)
    await kit.clock.run(250)
    kit.runs[0].resolve()
    await flushPromises()
    expect(kit.turns()[0].durationMs).toBe(250)
  })

  it('reports a turn that throws as failed, counts it, and names what it threw', async () => {
    const event = await eventOf(() => {
      throw new RangeError('the offset is past the end')
    })
    expect(event).toEqual({
      type: 'turn',
      schedule: 'work',
      outcome: 'failed',
      durationMs: 0,
      failures: 1,
      sinceCompletionMs: null,
      annotations: { failure: 'RangeError' },
    })
  })

  it('reports a turn that rejects the same way', async () => {
    const event = await eventOf(() => Promise.reject(new RangeError('the offset is past the end')))
    expect([event.outcome, event.failures, event.annotations]).toEqual(['failed', 1, { failure: 'RangeError' }])
  })

  it('names a thrown string unknown', async () => {
    const event = await eventOf(() => {
      throw 'a thrown string'
    })
    expect(event.annotations).toEqual({ failure: 'unknown' })
  })

  it('carries the code of an HttpError a turn rejected with as its failure', async () => {
    const event = await eventOf(() => Promise.reject(httpError(503, 'store-busy')))
    expect(event.annotations).toEqual({ failure: 'store-busy' })
  })

  it('never puts the message of what a turn threw in its event', async () => {
    const event = await eventOf(() => {
      throw new Error('marker-in-the-message')
    })
    expect(JSON.stringify(event)).not.toContain('marker-in-the-message')
  })

  it('keeps each annotation in the place of its first write, with its last value', async () => {
    const event = await eventOf(({ annotate }) => {
      annotate('first', 1)
      annotate('second', 'two')
      annotate('first', true)
    })
    expect(Object.entries(event.annotations)).toEqual([
      ['first', true],
      ['second', 'two'],
    ])
  })

  it('ignores an annotation named like a field every turn line has', async () => {
    const event = await eventOf(({ annotate }) => {
      for (const name of ['schedule', 'outcome', 'ms', 'failures', 'since']) annotate(name, 'chosen')
      annotate('result', 'idle')
    })
    expect(event.annotations).toEqual({ result: 'idle' })
  })

  it.each([
    ['a name with an upper-case letter', 'Result', 'idle'],
    ['an object as a value', 'result', { id: 7 } as unknown as string],
  ])('fails a turn that annotates %s, with a TypeError', async (_title, name, value) => {
    const event = await eventOf(({ annotate }) => annotate(name, value))
    expect([event.outcome, event.annotations]).toEqual(['failed', { failure: 'TypeError' }])
  })

  it('judges the name of a reserved annotation like any other', async () => {
    const event = await eventOf(({ annotate }) => annotate('since', Number.NaN))
    expect(event.outcome).toBe('failed')
  })

  it('ignores an annotation made after the event, and leaves the event as it was', async () => {
    const kit = scheduleKit()
    await start(kit)
    kit.runs[0].resolve()
    await flushPromises()
    kit.contexts[0].annotate('late', true)
    expect(kit.turns()[0].annotations).toEqual({})
  })

  it('still judges an annotation made after the event', async () => {
    const kit = scheduleKit()
    await start(kit)
    kit.runs[0].resolve()
    await flushPromises()
    expect(() => kit.contexts[0].annotate('Late', true)).toThrow(TypeError)
  })

  it('replaces a failure the turn annotated with the name of what it then threw', async () => {
    const event = await eventOf(({ annotate }) => {
      annotate('failure', 'mine')
      throw new SyntaxError('unexpected token')
    })
    expect(event.annotations).toEqual({ failure: 'SyntaxError' })
  })

  it('keeps a failure a completed turn annotated', async () => {
    const event = await eventOf(({ annotate }) => annotate('failure', 'partial'))
    expect([event.outcome, event.annotations]).toEqual(['completed', { failure: 'partial' }])
  })

  it('freezes the event and its annotations, which have no prototype', async () => {
    const event = await eventOf(({ annotate }) => annotate('result', 'idle'))
    expect([Object.isFrozen(event), Object.isFrozen(event.annotations), Object.getPrototypeOf(event.annotations)]).toEqual([
      true,
      true,
      null,
    ])
  })

  it('hands the turn a frozen context whose signal has not aborted', async () => {
    const kit = scheduleKit()
    await start(kit)
    expect([Object.isFrozen(kit.contexts[0]), kit.contexts[0].signal.aborted]).toEqual([true, false])
  })
})

describe('the turns of a schedule, one after another', () => {
  it('carries no time since a completion on the first turn', async () => {
    expect((await eventOf(() => undefined)).sinceCompletionMs).toBeNull()
  })

  it('carries the wall time between the start of a turn and the start of the completed turn before it', async () => {
    const kit = scheduleKit()
    await start(kit, { turn: () => undefined })
    await kit.clock.run(E)
    expect(kit.turns().map((event) => event.sinceCompletionMs)).toEqual([null, E])
  })

  it('carries on a failed turn the time since the start of the completed turn before it, fixed when the turn starts', async () => {
    const kit = scheduleKit()
    await start(kit)
    await kit.clock.run(300)
    kit.runs[0].resolve()
    await kit.clock.run(E)
    await kit.clock.run(700)
    kit.runs[1].reject(new Error('failed'))
    await flushPromises()
    expect(kit.turns().map((event) => [event.outcome, event.sinceCompletionMs])).toEqual([
      ['completed', null],
      ['failed', E + 300],
    ])
  })

  it('never carries a negative time since a completion, although the wall clock was set back', async () => {
    const kit = scheduleKit()
    await start(kit, { turn: () => undefined })
    kit.clock.shift(-86400000)
    await kit.clock.run(E)
    expect(kit.turns()[1].sinceCompletionMs).toBe(0)
  })

  it('carries the time since a completion it read from its memory', async () => {
    const kit = scheduleKit()
    kit.memory.record = kit.clock.now() - 7000
    await start(kit, { memory: kit.memory.memory, turn: () => undefined })
    expect(kit.turns()[0].sinceCompletionMs).toBe(7000)
  })

  it('counts failed turns in a row and starts again at a completed one', async () => {
    const kit = scheduleKit()
    let calls = 0
    await start(kit, {
      turn: () => {
        calls += 1
        if (calls < 3) throw new Error('failed')
      },
    })
    await kit.clock.run(2 * E)
    expect(kit.turns().map((event) => [event.outcome, event.failures])).toEqual([
      ['failed', 1],
      ['failed', 2],
      ['completed', 0],
    ])
  })

  it.each([
    [
      'throws',
      (): void => {
        throw new Error('the sink failed')
      },
    ],
    ['returns a promise that rejects', (): void => Promise.reject(new Error('the shipper failed')) as unknown as void],
  ])('still runs the next turn when its sink %s', async (_title, report) => {
    const kit = scheduleKit()
    startSchedule({ name: 'work', everyMs: E, turn: kit.turn }, { ...kit.deps, report })
    await kit.clock.run(0)
    kit.runs[0].resolve()
    await kit.clock.run(E)
    expect(kit.runs.length).toBe(2)
  })

  it('runs its turn and turns completed without a sink', async () => {
    const kit = scheduleKit()
    const schedule = startSchedule({ name: 'work', everyMs: E, turn: () => undefined }, { clock: kit.clock, now: kit.clock.now })
    const before = schedule.completed()
    await kit.clock.run(0)
    expect({ before, after: schedule.completed() }).toEqual({ before: false, after: true })
  })

  it('is already completed when its sink is handed the completed event of the turn that made it so', async () => {
    const kit = scheduleKit()
    const seen: boolean[] = []
    const schedule: Schedule = startSchedule(
      { name: 'work', everyMs: E, turn: () => undefined },
      { ...kit.deps, report: () => void seen.push(schedule.completed()) }
    )
    await kit.clock.run(0)
    expect(seen).toEqual([true])
  })
})

describe('a turn of a schedule and its deadline', () => {
  it('aborts the signal of a turn that passes its deadline and reports it as timed out, with a failure counted', async () => {
    const kit = scheduleKit()
    await start(kit, { maxTurnMs: 1000 })
    await kit.clock.run(1000)
    expect({ aborted: kit.contexts[0].signal.aborted, events: kit.events }).toEqual({
      aborted: true,
      events: [
        { type: 'turn', schedule: 'work', outcome: 'timed-out', durationMs: 1000, failures: 1, sinceCompletionMs: null, annotations: {} },
      ],
    })
  })

  it('reports nothing before the deadline', async () => {
    const kit = scheduleKit()
    await start(kit, { maxTurnMs: 1000 })
    await kit.clock.run(999)
    expect(kit.events).toEqual([])
  })

  it('reports nothing more and does not turn completed when a turn that timed out resolves', async () => {
    const kit = scheduleKit()
    const schedule = await start(kit, { maxTurnMs: 1000 })
    await kit.clock.run(1000)
    kit.runs[0].resolve()
    await flushPromises()
    expect({ log: kit.log, completed: schedule.completed() }).toEqual({ log: ['turn', 'turn:timed-out'], completed: false })
  })

  it('is stalled from the deadline of a turn until that turn settles', async () => {
    const kit = scheduleKit()
    const schedule = await start(kit, { maxTurnMs: 1000 })
    const before = schedule.stalled()
    await kit.clock.run(1000)
    const during = schedule.stalled()
    kit.runs[0].resolve()
    await flushPromises()
    expect({ before, during, after: schedule.stalled() }).toEqual({ before: false, during: true, after: false })
  })

  it('reports a turn that settles a millisecond before its deadline as completed, and nothing at the deadline', async () => {
    const kit = scheduleKit()
    await start(kit, { maxTurnMs: 1000 })
    await kit.clock.run(999)
    kit.runs[0].resolve()
    await kit.clock.run(1001)
    expect(kit.log).toEqual(['turn', 'turn:completed'])
  })

  it('takes the timer of the deadline back when the turn settles', async () => {
    const kit = scheduleKit()
    await start(kit, { maxTurnMs: 1000 })
    const before = kit.clock.pending()
    kit.runs[0].resolve()
    await flushPromises()
    expect({ before, after: kit.clock.pending() }).toEqual({ before: [1000], after: [E] })
  })

  it('lets a turn annotate while its signal aborts at the deadline, and carries it in the event', async () => {
    const kit = scheduleKit()
    await start(kit, { maxTurnMs: 1000 })
    kit.contexts[0].signal.addEventListener('abort', () => kit.contexts[0].annotate('cut', true))
    await kit.clock.run(1000)
    expect(kit.turns()[0].annotations).toEqual({ cut: true })
  })
})

describe('the reason a turn of a schedule is told to stop with', () => {
  it('is an AbortError that says schedule-ended after a close', async () => {
    const kit = scheduleKit()
    const schedule = await start(kit)
    void schedule.close()
    expect(reasonOf(kit)).toEqual([true, 'AbortError', 'schedule-ended'])
  })

  it('is an AbortError that says turn-timed-out after the deadline', async () => {
    const kit = scheduleKit()
    await start(kit, { maxTurnMs: 1000 })
    await kit.clock.run(1000)
    expect(reasonOf(kit)).toEqual([true, 'AbortError', 'turn-timed-out'])
  })

  it('is an AbortError that says lease-lost after the lease was lost', async () => {
    const kit = scheduleKit()
    kit.lease.renew = () => Promise.resolve(false)
    await start(kit, { memory: kit.memory.memory, lease: kit.lease.lease, maxTurnMs: 600000, everyMs: 3600000 })
    await kit.clock.run(10000)
    expect(reasonOf(kit)).toEqual([true, 'AbortError', 'lease-lost'])
  })

  it('stays turn-timed-out when the schedule is closed after the deadline: a signal aborts once', async () => {
    const kit = scheduleKit()
    const schedule = await start(kit, { maxTurnMs: 1000 })
    await kit.clock.run(1000)
    await schedule.close()
    expect(reasonOf(kit)).toEqual([true, 'AbortError', 'turn-timed-out'])
  })
})
