import { afterEach, beforeEach } from 'node:test'
import {
  clearInterval as clearRepeating,
  clearTimeout as clearTimer,
  setInterval as setRepeating,
  setTimeout as setTimer,
} from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { LONGEST_TIMER_MS, startRepeat, startWait } from './long-wait'

jest.mock('@hyperfrontend/immutable-api-utils/built-in-copy/timers', () => ({
  setTimeout: jest.fn((callback: () => void, delay: number) => setTimeout(callback, delay)),
  clearTimeout: jest.fn((handle: NodeJS.Timeout) => clearTimeout(handle)),
  setInterval: jest.fn((callback: () => void, delay: number) => setInterval(callback, delay)),
  clearInterval: jest.fn((handle: NodeJS.Timeout) => clearInterval(handle)),
}))

/**
 * Lists the delays of the timers that were set.
 *
 * @returns The delays, in the order the timers were set
 */
const delaysSet = (): unknown[] => jest.mocked(setTimer).mock.calls.map(([, delay]) => delay)

/**
 * Lists the intervals that were handed to the runtime.
 *
 * @returns The intervals, in the order they were set
 */
const intervalsSet = (): unknown[] => jest.mocked(setRepeating).mock.calls.map(([, delay]) => delay)

/**
 * Lists which of the timers that were set have been cleared.
 *
 * @returns The place of each cleared timer among the timers set, in the order they were cleared
 */
const timersCleared = (): number[] => {
  const handles = jest.mocked(setTimer).mock.results.map((result) => result.value as unknown)
  return jest.mocked(clearTimer).mock.calls.map(([handle]) => handles.indexOf(handle))
}

beforeEach(() => {
  jest.useFakeTimers({ now: 0 })
  jest.mocked(setTimer).mockClear()
  jest.mocked(clearTimer).mockClear()
  jest.mocked(setRepeating).mockClear()
  jest.mocked(clearRepeating).mockClear()
})

afterEach(() => jest.useRealTimers())

describe('LONGEST_TIMER_MS', () => {
  it('is the largest 32-bit signed integer', () => {
    expect(LONGEST_TIMER_MS).toBe(2 ** 31 - 1)
  })
})

describe('startWait, for a time one timer holds', () => {
  it('sets one timer of the whole time', () => {
    startWait(LONGEST_TIMER_MS, jest.fn())
    expect(delaysSet()).toEqual([2147483647])
  })

  it('calls done at the millisecond the time has passed', () => {
    const done = jest.fn()
    startWait(100, done)
    jest.advanceTimersByTime(99)
    const before = done.mock.calls.length
    jest.advanceTimersByTime(1)
    expect({ before, after: done.mock.calls.length }).toEqual({ before: 0, after: 1 })
  })

  it('sets no second timer once the time has passed', () => {
    startWait(100, jest.fn())
    jest.advanceTimersByTime(100)
    expect(delaysSet()).toEqual([100])
  })

  it('never calls done once the wait is cut', () => {
    const done = jest.fn()
    startWait(100, done)()
    jest.advanceTimersByTime(100)
    expect(done).not.toHaveBeenCalled()
  })

  it('clears the timer it set when the wait is cut', () => {
    startWait(100, jest.fn())()
    expect(timersCleared()).toEqual([0])
  })

  it('calls done once when the wait is cut after it is over', () => {
    const done = jest.fn()
    const cut = startWait(100, done)
    jest.advanceTimersByTime(100)
    cut()
    jest.advanceTimersByTime(100)
    expect(done).toHaveBeenCalledTimes(1)
  })
})

describe('startWait, for a time that is none', () => {
  it.each([
    ['zero', 0],
    ['a negative number', -5],
    ['negative infinity', -Infinity],
    ['NaN', NaN],
  ])('sets one timer of zero for %s', (_name, milliseconds) => {
    startWait(milliseconds, jest.fn())
    expect(delaysSet()).toEqual([0])
  })

  it.each([
    ['zero', 0],
    ['a negative number', -5],
    ['negative infinity', -Infinity],
    ['NaN', NaN],
  ])('calls done on the next turn of the timers for %s', (_name, milliseconds) => {
    const done = jest.fn()
    startWait(milliseconds, done)
    jest.advanceTimersByTime(1)
    expect(done).toHaveBeenCalledTimes(1)
  })
})

describe('startWait, for a time longer than one timer holds', () => {
  it('sets a first timer of the longest one for a time one millisecond longer', () => {
    startWait(2147483648, jest.fn())
    expect(delaysSet()).toEqual([2147483647])
  })

  it('does not call done when the first timer fires', () => {
    const done = jest.fn()
    startWait(2147483648, done)
    jest.advanceTimersByTime(2147483647)
    expect(done).not.toHaveBeenCalled()
  })

  it('sets a timer of the millisecond that is left when the first timer fires', () => {
    startWait(2147483648, jest.fn())
    jest.advanceTimersByTime(2147483647)
    expect(delaysSet()).toEqual([2147483647, 1])
  })

  it('calls done when the last timer fires', () => {
    const done = jest.fn()
    startWait(2147483648, done)
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(1)
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('spends 5000000000 milliseconds on two timers of the longest one and a third of the rest', () => {
    startWait(5_000_000_000, jest.fn())
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(705032706)
    expect(delaysSet()).toEqual([2147483647, 2147483647, 705032706])
  })

  it('calls done at the millisecond 5000000000 of them have passed', () => {
    const done = jest.fn()
    startWait(5_000_000_000, done)
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(705032705)
    const before = done.mock.calls.length
    jest.advanceTimersByTime(1)
    expect({ before, after: done.mock.calls.length }).toEqual({ before: 0, after: 1 })
  })

  it('clears the timer of the link it is in when the wait is cut', () => {
    const cut = startWait(5_000_000_000, jest.fn())
    jest.advanceTimersByTime(2147483647)
    cut()
    expect(timersCleared()).toEqual([1])
  })

  it('sets no further timer and never calls done once the wait is cut', () => {
    const done = jest.fn()
    const cut = startWait(5_000_000_000, done)
    jest.advanceTimersByTime(2147483647)
    cut()
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(2147483647)
    expect({ delays: delaysSet(), done: done.mock.calls.length }).toEqual({ delays: [2147483647, 2147483647], done: 0 })
  })

  it('goes on setting timers of the longest one for infinity, and never calls done', () => {
    const done = jest.fn()
    startWait(Infinity, done)
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(2147483647)
    expect({ delays: delaysSet(), done: done.mock.calls.length }).toEqual({
      delays: [2147483647, 2147483647, 2147483647, 2147483647],
      done: 0,
    })
  })

  it('clears the pending timer of a wait of infinity that is cut', () => {
    const cut = startWait(Infinity, jest.fn())
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(2147483647)
    cut()
    expect(timersCleared()).toEqual([2])
  })
})

describe('startRepeat, for an interval one timer holds', () => {
  it('hands the interval to the runtime and sets no timer of its own', () => {
    startRepeat(LONGEST_TIMER_MS, jest.fn())()
    expect({ intervals: intervalsSet(), delays: delaysSet() }).toEqual({ intervals: [2147483647], delays: [] })
  })

  it('hands NaN to the runtime as it is', () => {
    startRepeat(NaN, jest.fn())()
    expect(intervalsSet()).toEqual([NaN])
  })

  it('ticks at every interval', () => {
    const tick = jest.fn()
    const stop = startRepeat(100, tick)
    jest.advanceTimersByTime(350)
    stop()
    expect(tick).toHaveBeenCalledTimes(3)
  })

  it('clears the interval the runtime gave it when it is stopped', () => {
    startRepeat(100, jest.fn())()
    expect(jest.mocked(clearRepeating).mock.calls).toEqual([[jest.mocked(setRepeating).mock.results[0]?.value]])
  })

  it('does not tick again once it is stopped', () => {
    const tick = jest.fn()
    const stop = startRepeat(100, tick)
    jest.advanceTimersByTime(350)
    stop()
    jest.advanceTimersByTime(200)
    expect(tick).toHaveBeenCalledTimes(3)
  })
})

describe('startRepeat, for an interval longer than one timer holds', () => {
  it('hands no interval to the runtime', () => {
    startRepeat(2147483648, jest.fn())()
    expect(intervalsSet()).toEqual([])
  })

  it('does not tick when the first timer of the interval fires', () => {
    const tick = jest.fn()
    const stop = startRepeat(2147483648, tick)
    jest.advanceTimersByTime(2147483647)
    stop()
    expect(tick).not.toHaveBeenCalled()
  })

  it('ticks once the whole interval has passed', () => {
    const tick = jest.fn()
    const stop = startRepeat(2147483648, tick)
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(1)
    stop()
    expect(tick).toHaveBeenCalledTimes(1)
  })

  it('ticks again after every further interval', () => {
    const tick = jest.fn()
    const stop = startRepeat(2147483648, tick)
    for (let interval = 0; interval < 3; interval += 1) {
      jest.advanceTimersByTime(2147483647)
      jest.advanceTimersByTime(1)
    }
    stop()
    expect(tick).toHaveBeenCalledTimes(3)
  })

  it('waits each interval on the same chain of timers', () => {
    const stop = startRepeat(2147483648, jest.fn())
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(1)
    jest.advanceTimersByTime(2147483647)
    stop()
    expect(delaysSet()).toEqual([2147483647, 1, 2147483647, 1])
  })

  it('does not tick again once it is stopped between two timers of an interval', () => {
    const tick = jest.fn()
    const stop = startRepeat(2147483648, tick)
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(1)
    jest.advanceTimersByTime(2147483647)
    stop()
    jest.advanceTimersByTime(2147483647)
    expect(tick).toHaveBeenCalledTimes(1)
  })

  it('clears the pending timer when it is stopped', () => {
    const stop = startRepeat(2147483648, jest.fn())
    jest.advanceTimersByTime(2147483647)
    stop()
    expect(timersCleared()).toEqual([1])
  })

  it('does not tick again when a tick stops it', () => {
    const tick = jest.fn(() => stop())
    const stop = startRepeat(2147483648, tick)
    for (let interval = 0; interval < 3; interval += 1) {
      jest.advanceTimersByTime(2147483647)
      jest.advanceTimersByTime(1)
    }
    expect(tick).toHaveBeenCalledTimes(1)
  })

  it('never ticks for an interval of infinity', () => {
    const tick = jest.fn()
    const stop = startRepeat(Infinity, tick)
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(2147483647)
    stop()
    expect(tick).not.toHaveBeenCalled()
  })
})
