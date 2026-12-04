import type { HandClock } from './__test-utils__/hand-clock'
import type { CallBounds, Settled } from './schedule-wait'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { handClock } from './__test-utils__/hand-clock'
import { never, pending } from './__test-utils__/schedule-kit'
import { believe, checkRecord, createCallBounds, laterRecord, startWait } from './schedule-wait'

/** The bounds of a schedule's calls on a hand clock, and what one call was answered. */
interface Bounded {
  /** The clock the bounds are timed on. */
  readonly clock: HandClock
  /** The bounds under test. */
  readonly calls: CallBounds
  /** How each call ended, in order. */
  readonly answers: Settled<unknown>[]
  /** The signal each call was handed, in order. */
  readonly signals: AbortSignal[]
  /**
   * Starts one call that settles as the promise given does.
   *
   * @param answer - What the call returns.
   * @returns The function that abandons the call.
   */
  call(answer: Promise<unknown>): () => void
}

/**
 * Builds call bounds on a hand clock, recording how every call ends.
 *
 * @returns The bounds and what they recorded.
 */
const bounded = (): Bounded => {
  const clock = handClock()
  const calls = createCallBounds(clock)
  const answers: Settled<unknown>[] = []
  const signals: AbortSignal[] = []
  return {
    clock,
    calls,
    answers,
    signals,
    call: (answer) =>
      calls.call(
        (signal) => {
          signals.push(signal)
          return answer
        },
        (settled) => void answers.push(settled)
      ),
  }
}

/**
 * Reads how a call that failed ended: the name of its error.
 *
 * @param answer - How the call ended.
 * @returns `ok` for a call that answered, else the name of what it failed with.
 */
const nameOf = (answer: Settled<unknown>): string => (answer.ok === false ? (answer.error as Error).name : 'ok')

describe('startWait', () => {
  it('waits on one timer of the whole time', () => {
    const clock = handClock()
    startWait(clock, 60000, () => undefined)
    expect(clock.pending()).toEqual([60000])
  })

  it('calls back when the time has passed, and not before', () => {
    const clock = handClock()
    const done: number[] = []
    startWait(clock, 60000, () => void done.push(clock.now()))
    clock.advance(59999)
    const before = done.length
    clock.advance(1)
    expect({ before, after: done.length }).toEqual({ before: 0, after: 1 })
  })

  it('waits 0 ms on a timer of 0', () => {
    const clock = handClock()
    startWait(clock, 0, () => undefined)
    expect(clock.pending()).toEqual([0])
  })

  it('chains a wait longer than one timer holds: 5000000000 ms is timers of 2147483647, 2147483647 and 705032706', () => {
    const clock = handClock()
    const timers: number[] = []
    const done: number[] = []
    startWait(
      { ...clock, setTimeout: (callback, ms) => clock.setTimeout(callback, timers.push(ms) && ms) },
      5000000000,
      () => void done.push(1)
    )
    clock.advance(4999999999)
    const before = done.length
    clock.advance(1)
    expect({ timers, before, after: done.length }).toEqual({ timers: [2147483647, 2147483647, 705032706], before: 0, after: 1 })
  })

  it('sets the same three timers when the wall clock is set back a day during the wait', () => {
    const clock = handClock()
    const timers: number[] = []
    startWait({ ...clock, setTimeout: (callback, ms) => clock.setTimeout(callback, timers.push(ms) && ms) }, 5000000000, () => undefined)
    clock.advance(2147483647)
    clock.shift(-86400000)
    clock.advance(5000000000)
    expect(timers).toEqual([2147483647, 2147483647, 705032706])
  })

  it('never reads the clock', () => {
    const clock = handClock()
    let reads = 0
    startWait({ ...clock, now: () => (reads += 1) }, 5000000000, () => undefined)
    clock.advance(5000000000)
    expect(reads).toBe(0)
  })

  it('is cut on its first timer: nothing is pending and it never calls back', () => {
    const clock = handClock()
    const done: number[] = []
    const cut = startWait(clock, 5000000000, () => void done.push(1))
    cut()
    const pendingAfter = clock.pending()
    clock.advance(5000000000)
    expect({ pendingAfter, done }).toEqual({ pendingAfter: [], done: [] })
  })

  it('is cut on its second timer: nothing is pending and it never calls back', () => {
    const clock = handClock()
    const done: number[] = []
    const cut = startWait(clock, 5000000000, () => void done.push(1))
    clock.advance(2147483647)
    cut()
    const pendingAfter = clock.pending()
    clock.advance(5000000000)
    expect({ pendingAfter, done }).toEqual({ pendingAfter: [], done: [] })
  })

  it('does nothing when it is cut after the wait is over', () => {
    const clock = handClock()
    const done: number[] = []
    const cut = startWait(clock, 1000, () => void done.push(1))
    clock.advance(1000)
    cut()
    expect(done).toEqual([1])
  })
})

describe('createCallBounds', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(createCallBounds(handClock()))).toBe(true)
  })

  it('answers with what a call resolved, and leaves no timer', async () => {
    const { clock, call, answers } = bounded()
    call(Promise.resolve(7))
    await flushPromises()
    expect({ answers, pending: clock.pending() }).toEqual({ answers: [{ ok: true, value: 7 }], pending: [] })
  })

  it('answers with what a call rejected with', async () => {
    const error = new RangeError('down')
    const { call, answers } = bounded()
    call(Promise.reject(error))
    await flushPromises()
    expect(answers).toEqual([{ ok: false, error }])
  })

  it('answers with what a call threw before it returned', async () => {
    const error = new RangeError('no connection')
    const { calls, answers } = bounded()
    calls.call(
      () => {
        throw error
      },
      (settled) => void answers.push(settled)
    )
    await flushPromises()
    expect(answers).toEqual([{ ok: false, error }])
  })

  it('takes a value a call returned without a promise', async () => {
    const { calls, answers } = bounded()
    calls.call(
      () => 7,
      (settled) => void answers.push(settled)
    )
    await flushPromises()
    expect(answers).toEqual([{ ok: true, value: 7 }])
  })

  it('gives a call ten seconds while the schedule runs', () => {
    const { clock, call } = bounded()
    call(never())
    expect(clock.pending()).toEqual([10000])
  })

  it('counts a call that ran out of time as rejected with an error named TimeoutError, and aborts its signal', () => {
    const { clock, call, answers, signals } = bounded()
    call(never())
    clock.advance(9999)
    const before = [answers.length, signals[0].aborted]
    clock.advance(1)
    expect({ before, after: [answers.map(nameOf), signals[0].aborted] }).toEqual({ before: [0, false], after: [['TimeoutError'], true] })
  })

  it('leaves the signal of a call that answered in time as it was', async () => {
    const { call, signals } = bounded()
    call(Promise.resolve(7))
    await flushPromises()
    expect(signals[0].aborted).toBe(false)
  })

  it('drops the answer of a call that settles after it ran out of time', async () => {
    const late = pending<unknown>()
    const { clock, call, answers } = bounded()
    call(late.promise)
    clock.advance(10000)
    late.resolve(7)
    await flushPromises()
    expect(answers.map(nameOf)).toEqual(['TimeoutError'])
  })

  it('leaves no unhandled rejection when a call rejects after it ran out of time', async () => {
    const late = pending<unknown>()
    const { clock, call } = bounded()
    call(late.promise)
    clock.advance(10000)
    late.reject(new Error('store-closed'))
    // why: the runner fails this file on an unhandled rejection, so reaching the assertion is the proof
    expect(await flushPromises()).toBeUndefined()
  })

  it('gives a call in flight two more seconds when the schedule ends', () => {
    const { clock, calls, call, answers } = bounded()
    call(never())
    clock.advance(1000)
    calls.end()
    clock.advance(1999)
    const before = answers.length
    clock.advance(1)
    expect({ before, after: answers.map(nameOf), pending: clock.pending() }).toEqual({ before: 0, after: ['TimeoutError'], pending: [] })
  })

  it('lets the ten seconds of a call end first when less than two are left at the end of the schedule', () => {
    const { clock, calls, call, answers } = bounded()
    call(never())
    clock.advance(9500)
    calls.end()
    clock.advance(499)
    const before = answers.length
    clock.advance(1)
    expect({ before, after: answers.map(nameOf), pending: clock.pending() }).toEqual({ before: 0, after: ['TimeoutError'], pending: [] })
  })

  it('gives a call two seconds once the schedule has ended', () => {
    const { clock, calls, call } = bounded()
    calls.end()
    call(never())
    expect(clock.pending()).toEqual([2000])
  })

  it('shortens nothing for a call that settled before the schedule ended', async () => {
    const { clock, calls, call } = bounded()
    call(Promise.resolve(7))
    await flushPromises()
    calls.end()
    expect(clock.pending()).toEqual([])
  })

  it('never answers a call that was abandoned, clears its timers and aborts its signal', async () => {
    const late = pending<unknown>()
    const { clock, call, answers, signals } = bounded()
    const abandon = call(late.promise)
    abandon()
    const pendingAfter = clock.pending()
    late.resolve(7)
    await flushPromises()
    expect({ pendingAfter, answers, aborted: signals[0].aborted }).toEqual({ pendingAfter: [], answers: [], aborted: true })
  })

  it('leaves no unhandled rejection when a call rejects after it was abandoned', async () => {
    const late = pending<unknown>()
    const { call } = bounded()
    call(late.promise)()
    late.reject(new Error('store-closed'))
    // why: the runner fails this file on an unhandled rejection, so reaching the assertion is the proof
    expect(await flushPromises()).toBeUndefined()
  })
})

describe('checkRecord', () => {
  it.each([null, 0, 1700000000000, Number.MAX_SAFE_INTEGER])('hands back %s', (value) => {
    expect(checkRecord(value)).toBe(value)
  })

  it.each([
    ['a negative number', -1],
    ['a fraction', 1.5],
    ['NaN', Number.NaN],
    ['infinity', Number.POSITIVE_INFINITY],
    ['a number past the safe integers', Number.MAX_SAFE_INTEGER + 1],
    ['a string', '1700000000000'],
    ['undefined', undefined],
    ['an object', {}],
  ])('throws a TypeError with a fixed message for %s', (_title, value) => {
    expect(() => checkRecord(value)).toThrow(new TypeError('schedule: a memory must answer null or a non-negative safe integer.'))
  })
})

describe('laterRecord', () => {
  it.each([
    ['neither is present', null, null, null],
    ['only the believed one is present', null, 5000, 5000],
    ['only its own is present', 7000, null, 7000],
    ['its own is the later', 7000, 5000, 7000],
    ['the believed one is the later', 5000, 7000, 7000],
  ])('picks the right record when %s', (_title, own, believed, expected) => {
    expect(laterRecord(own, believed)).toBe(expected)
  })
})

describe('believe', () => {
  const now = 1700000000000
  const E = 3600000

  it.each([
    ['without a lease', false],
    ['with a lease', true],
  ])('makes no record of null, %s', (_title, leased) => {
    expect(believe(null, now, E, leased, null, 500)).toEqual({ record: null, standing: null, news: false })
  })

  it.each([
    ['in the past, without a lease', now - 5000, false],
    ['in the past, with a lease', now - 5000, true],
    ['of this very millisecond', now, false],
  ])('believes a record %s', (_title, value, leased) => {
    expect(believe(value, now, E, leased, null, 500)).toEqual({ record: value, standing: null, news: false })
  })

  it.each([
    ['one millisecond ahead, without a lease', now + 1, false],
    ['a whole interval ahead, without a lease', now + E, false],
    ['a whole interval ahead, with a lease', now + E, true],
  ])('counts a record %s as now', (_title, value, leased) => {
    expect(believe(value, now, E, leased, null, 500)).toEqual({ record: now, standing: null, news: false })
  })

  it('forgets a record that was standing once it reads one it believes', () => {
    expect(believe(now, now, E, true, { value: now + 2 * E, since: 0 }, 500).standing).toBeNull()
  })

  it('makes no record at once, without a lease, of a record more than an interval ahead, and reports it', () => {
    expect(believe(now + E + 1, now, E, false, null, 500)).toEqual({
      record: null,
      standing: { value: now + E + 1, since: 500 },
      news: true,
    })
  })

  it('counts such a record as now, with a lease, when it first reads the value', () => {
    expect(believe(now + E + 1, now, E, true, null, 500)).toEqual({ record: now, standing: { value: now + E + 1, since: 500 }, news: true })
  })

  it('still counts it as now a millisecond short of an interval on the clock, and reports it no more', () => {
    const standing = { value: now + 3 * E, since: 500 }
    expect(believe(now + 3 * E, now + E - 1, E, true, standing, 500 + E - 1)).toEqual({ record: now + E - 1, standing, news: false })
  })

  it('makes no record of it once the same value has stood for a whole interval on the clock', () => {
    const standing = { value: now + 3 * E, since: 500 }
    expect(believe(now + 3 * E, now + E, E, true, standing, 500 + E)).toEqual({ record: null, standing, news: false })
  })

  it('starts the count again, and reports again, when the value changes', () => {
    const standing = { value: now + 3 * E, since: 500 }
    expect(believe(now + 4 * E, now + E, E, true, standing, 500 + E)).toEqual({
      record: now + E,
      standing: { value: now + 4 * E, since: 500 + E },
      news: true,
    })
  })

  it('counts the standing time on the clock it is given, not on wall time', () => {
    const standing = { value: now + 3 * E, since: 500 }
    expect(believe(now + 3 * E, now - 86400000, E, true, standing, 500 + E).record).toBeNull()
  })
})
