import type { MockFn } from '@hyperfrontend/testing'
import type { Timer } from './create-timer'
import { afterEach, beforeEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { createTimer } from './create-timer'

jest.mock('@hyperfrontend/immutable-api-utils/built-in-copy/timers', () => ({
  setTimeout: (callback: () => void, delay: number) => setTimeout(callback, delay),
  clearTimeout: (id: NodeJS.Timeout) => clearTimeout(id),
}))
jest.mock('@hyperfrontend/immutable-api-utils/built-in-copy/date', () => ({
  dateNow: () => Date.now(),
}))

describe('createTimer', () => {
  let callback: MockFn<[], void>
  let timer: Timer

  beforeEach(() => {
    jest.useFakeTimers({ now: 0 })
    callback = jest.fn()
    timer = createTimer(callback, 200)
  })

  afterEach(() => jest.useRealTimers())

  it('correctly calls the callback after the specified delay', () => {
    timer.resume()
    jest.advanceTimersByTime(100)
    const callsBeforeDelay = callback.mock.calls.length
    jest.advanceTimersByTime(150)
    expect({ callsBeforeDelay, callsAfterDelay: callback.mock.calls.length }).toEqual({ callsBeforeDelay: 0, callsAfterDelay: 1 })
  })

  it('pauses and does not call the callback if not resumed in time', () => {
    timer.resume()
    jest.advanceTimersByTime(100)
    timer.pause()
    jest.advanceTimersByTime(150)
    expect(callback).not.toHaveBeenCalled()
  })

  it('resets and calls the callback after the new delay', () => {
    timer.resume()
    jest.advanceTimersByTime(100)
    timer.reset(300)
    jest.advanceTimersByTime(250)
    const callsBeforeNewDelay = callback.mock.calls.length
    jest.advanceTimersByTime(100)
    expect({ callsBeforeNewDelay, callsAfterNewDelay: callback.mock.calls.length }).toEqual({
      callsBeforeNewDelay: 0,
      callsAfterNewDelay: 1,
    })
  })

  it('resets and calls the callback after the same delay', () => {
    timer.resume()
    jest.advanceTimersByTime(100)
    timer.reset()
    jest.advanceTimersByTime(100)
    const callsBeforeDelay = callback.mock.calls.length
    jest.advanceTimersByTime(150)
    expect({ callsBeforeDelay, callsAfterDelay: callback.mock.calls.length }).toEqual({ callsBeforeDelay: 0, callsAfterDelay: 1 })
  })

  it('does nothing when pause is called while already paused', () => {
    timer.pause()
    timer.pause()
    expect(callback).not.toHaveBeenCalled()
  })

  it('does nothing when resume is called while already running', () => {
    timer.resume()
    timer.resume()
    jest.advanceTimersByTime(250)
    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('correctly tracks remaining time when paused and resumed', () => {
    timer.resume()
    jest.advanceTimersByTime(100)
    timer.pause()
    jest.advanceTimersByTime(200)
    timer.resume()
    jest.advanceTimersByTime(99)
    const callsBeforeRemaining = callback.mock.calls.length
    jest.advanceTimersByTime(1)
    expect({ callsBeforeRemaining, callsAfterRemaining: callback.mock.calls.length }).toEqual({
      callsBeforeRemaining: 0,
      callsAfterRemaining: 1,
    })
  })

  it('can pause immediately after resume before any time elapses', () => {
    timer.resume()
    timer.pause()
    expect(callback).not.toHaveBeenCalled()
  })

  it('does not call the callback when the first timer of a delay longer than one timer holds fires', () => {
    createTimer(callback, 2147483648).resume()
    jest.advanceTimersByTime(2147483647)
    expect(callback).not.toHaveBeenCalled()
  })

  it('calls the callback once a delay longer than one timer holds has passed whole', () => {
    createTimer(callback, 2147483648).resume()
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(1)
    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('banks what is left of the whole delay when paused during a later timer of the chain', () => {
    const long = createTimer(callback, 2147483647 + 1000)
    long.resume()
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(400)
    long.pause()
    jest.advanceTimersByTime(5000)
    long.resume()
    jest.advanceTimersByTime(599)
    const callsBeforeRemaining = callback.mock.calls.length
    jest.advanceTimersByTime(1)
    expect({ callsBeforeRemaining, callsAfterRemaining: callback.mock.calls.length }).toEqual({
      callsBeforeRemaining: 0,
      callsAfterRemaining: 1,
    })
  })

  it('banks what is left of the whole delay when paused during the first timer of the chain', () => {
    const long = createTimer(callback, 2147483647 + 1000)
    long.resume()
    jest.advanceTimersByTime(600)
    long.pause()
    long.resume()
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(399)
    const callsBeforeRemaining = callback.mock.calls.length
    jest.advanceTimersByTime(1)
    expect({ callsBeforeRemaining, callsAfterRemaining: callback.mock.calls.length }).toEqual({
      callsBeforeRemaining: 0,
      callsAfterRemaining: 1,
    })
  })

  it('never calls the callback for a delay of infinity', () => {
    const endless = createTimer(callback, Infinity)
    endless.resume()
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(2147483647)
    endless.pause()
    expect(callback).not.toHaveBeenCalled()
  })

  it.each([
    ['zero', 0],
    ['a negative number', -5],
    ['NaN', NaN],
  ])('calls the callback on the next turn of the timers for a delay of %s', (_name, delay) => {
    createTimer(callback, delay).resume()
    jest.advanceTimersByTime(1)
    expect(callback).toHaveBeenCalledTimes(1)
  })
})
