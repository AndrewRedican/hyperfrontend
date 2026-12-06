import { afterEach, beforeEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { setIntervalCallback } from './set-interval-callback'

jest.mock('@hyperfrontend/immutable-api-utils/built-in-copy/timers', () => ({
  setInterval: (callback: () => void, delay: number) => setInterval(callback, delay),
  clearInterval: (id: NodeJS.Timeout) => clearInterval(id),
  setTimeout: (callback: () => void, delay: number) => setTimeout(callback, delay),
  clearTimeout: (id: NodeJS.Timeout) => clearTimeout(id),
}))

describe('setIntervalCallback', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  it('repeatedly calls the callback at specified intervals', () => {
    const callback = jest.fn()
    const stopInterval = setIntervalCallback(callback, 100)
    jest.advanceTimersByTime(350)
    stopInterval()
    expect(callback).toHaveBeenCalledTimes(3)
  })

  it('stops calling the callback once the returned stop function runs', () => {
    const callback = jest.fn()
    const stopInterval = setIntervalCallback(callback, 100)
    jest.advanceTimersByTime(350)
    stopInterval()
    jest.advanceTimersByTime(200)
    expect(callback).toHaveBeenCalledTimes(3)
  })

  it('does not call the callback when the first timer of an interval longer than one timer holds fires', () => {
    const callback = jest.fn()
    const stopInterval = setIntervalCallback(callback, 2147483648)
    jest.advanceTimersByTime(2147483647)
    stopInterval()
    expect(callback).not.toHaveBeenCalled()
  })

  it('calls the callback once per interval for an interval longer than one timer holds', () => {
    const callback = jest.fn()
    const stopInterval = setIntervalCallback(callback, 2147483648)
    for (let interval = 0; interval < 3; interval += 1) {
      jest.advanceTimersByTime(2147483647)
      jest.advanceTimersByTime(1)
    }
    stopInterval()
    expect(callback).toHaveBeenCalledTimes(3)
  })

  it('stops calling the callback of an interval longer than one timer holds once the returned stop function runs', () => {
    const callback = jest.fn()
    const stopInterval = setIntervalCallback(callback, 2147483648)
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(1)
    stopInterval()
    jest.advanceTimersByTime(2147483647)
    jest.advanceTimersByTime(1)
    expect(callback).toHaveBeenCalledTimes(1)
  })
})
