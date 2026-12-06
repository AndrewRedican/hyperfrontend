import type { MockFn } from '@hyperfrontend/testing'
import type { Clock } from './create-clock'
import { afterEach, beforeEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { createClock } from './create-clock'

jest.mock('@hyperfrontend/immutable-api-utils/built-in-copy/timers', () => ({
  setInterval: (callback: () => void, delay: number) => setInterval(callback, delay),
  clearInterval: (id: NodeJS.Timeout) => clearInterval(id),
  setTimeout: (callback: () => void, delay: number) => setTimeout(callback, delay),
  clearTimeout: (id: NodeJS.Timeout) => clearTimeout(id),
}))

describe('createClock', () => {
  let callback: MockFn<[currentTime: Date], void>
  let clock: Clock

  beforeEach(() => {
    jest.useFakeTimers()
    callback = jest.fn()
    clock = createClock(100)
  })

  afterEach(() => jest.useRealTimers())

  it('notifies subscribers with the current time', () => {
    clock.subscribe(callback)

    clock.start()
    jest.advanceTimersByTime(350)
    clock.stop()

    expect(callback.mock.calls).toEqual([[expect.any(Date)], [expect.any(Date)], [expect.any(Date)]])
  })

  it('stops notifying subscribers after being stopped', () => {
    clock.start()
    clock.subscribe(callback)

    jest.advanceTimersByTime(350)
    clock.stop()
    jest.advanceTimersByTime(200)

    expect(callback).toHaveBeenCalledTimes(3)
  })

  it('stops invoking callback after unsubscribing', () => {
    clock = createClock()
    clock.subscribe(callback)
    clock.start()

    jest.advanceTimersByTime(clock.interval + 100)
    clock.unsubscribe(callback)

    jest.advanceTimersByTime(clock.interval + 100)
    clock.stop()

    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('does not start a new interval when already started', () => {
    clock.subscribe(callback)
    clock.start()
    clock.start()

    jest.advanceTimersByTime(350)
    clock.stop()

    expect(callback).toHaveBeenCalledTimes(3)
  })

  it('does nothing when stop is called while already stopped', () => {
    clock.subscribe(callback)
    clock.stop()

    expect(callback).not.toHaveBeenCalled()
  })

  it('can be stopped and restarted multiple times', () => {
    clock.subscribe(callback)

    clock.start()
    jest.advanceTimersByTime(150)
    clock.stop()

    clock.start()
    jest.advanceTimersByTime(150)
    clock.stop()

    expect(callback).toHaveBeenCalledTimes(2)
  })

  it('does not notify subscribers when the first timer of an interval longer than one timer holds fires', () => {
    clock = createClock(2147483648)
    clock.subscribe(callback)

    clock.start()
    jest.advanceTimersByTime(2147483647)
    clock.stop()

    expect(callback).not.toHaveBeenCalled()
  })

  it('notifies subscribers once per interval for an interval longer than one timer holds', () => {
    clock = createClock(2147483648)
    clock.subscribe(callback)

    clock.start()
    for (let interval = 0; interval < 3; interval += 1) {
      jest.advanceTimersByTime(2147483647)
      jest.advanceTimersByTime(1)
    }
    clock.stop()

    expect(callback.mock.calls).toEqual([[expect.any(Date)], [expect.any(Date)], [expect.any(Date)]])
  })

  it('stops notifying subscribers of an interval longer than one timer holds after being stopped', () => {
    clock = createClock(2147483648)
    clock.subscribe(callback)

    clock.start()
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(1)
    clock.stop()
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(1)

    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('restarts an interval longer than one timer holds from its beginning', () => {
    clock = createClock(2147483648)
    clock.subscribe(callback)

    clock.start()
    jest.advanceTimersByTime(2147483647)
    clock.stop()
    clock.start()
    jest.advanceTimersByTime(2147483647)
    const callsBeforeInterval = callback.mock.calls.length
    jest.advanceTimersByTime(1)
    clock.stop()

    expect({ callsBeforeInterval, callsAfterInterval: callback.mock.calls.length }).toEqual({
      callsBeforeInterval: 0,
      callsAfterInterval: 1,
    })
  })
})
