import { getEventListeners } from 'node:events'
import { beforeEach } from 'node:test'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { promiseAll, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { clearTimeout as clearTimer, setTimeout as setTimer } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { sleep } from './sleep'

jest.mock('@hyperfrontend/immutable-api-utils/built-in-copy/timers', () => ({
  setTimeout: jest.fn((callback: (...args: unknown[]) => void, delay: number, ...args: unknown[]) => setTimeout(callback, delay, ...args)),
  clearTimeout: jest.fn((handle: NodeJS.Timeout) => clearTimeout(handle)),
}))

/**
 * Lists the timers `sleep` set. The timers themselves stay the real ones.
 *
 * @returns The handles, in the order they were set
 */
const timersSet = (): unknown[] => jest.mocked(setTimer).mock.results.map((result) => result.value)

/**
 * Lists the timers `sleep` cleared.
 *
 * @returns The handles, in the order they were cleared
 */
const timersCleared = (): unknown[] => jest.mocked(clearTimer).mock.calls.map(([handle]) => handle)

/** `sleep` as a caller that passes anything at all in the place of the signal reaches it. */
const sleepWith = sleep as (milliseconds: number, second: unknown) => Promise<unknown>

describe('sleep', () => {
  it('resolves promise once time has passed (sequential wait times)', async () => {
    let total = 0
    const increment = () => (total += 1)
    const decrement = () => (total -= 1)
    await sleep(100)
    increment()
    await sleep(100)
    decrement()
    await sleep(100)
    increment()
    await sleep(100)
    decrement()
    expect(total).toEqual(0)
  })

  it('resolves promise once time has passed (concurrent wait times)', (done) => {
    let total = 0
    const increment = () => (total += 1)
    const decrement = () => (total -= 1)
    sleep(100).then(increment)
    sleep(200).then(decrement)
    sleep(300).then(increment)
    sleep(400).then(decrement)
    sleep(500).then(() => {
      expect(total).toEqual(0)
      done()
    })
  })
})

describe('sleep, with a signal', () => {
  beforeEach(() => {
    jest.mocked(setTimer).mockClear()
    jest.mocked(clearTimer).mockClear()
  })

  it('resolves true once the whole time has passed under a signal that never aborts', async () => {
    expect(await sleep(20, new AbortController().signal)).toBe(true)
  })

  it('waits the whole time under a signal that never aborts', async () => {
    const started = dateNow()
    await sleep(30, new AbortController().signal)
    expect(dateNow() - started).toBeGreaterThanOrEqual(25)
  })

  it('resolves true when the signal is undefined', async () => {
    expect(await sleep(20, undefined)).toBe(true)
  })

  it('resolves false at once for a signal that has already aborted', async () => {
    expect(await sleep(60_000, AbortSignal.abort())).toBe(false)
  })

  it('sets no timer for a signal that has already aborted', async () => {
    await sleep(60_000, AbortSignal.abort())
    expect(timersSet()).toEqual([])
  })

  it('adds no listener to a signal that has already aborted', async () => {
    const signal = AbortSignal.abort()
    await sleep(60_000, signal)
    expect(getEventListeners(signal, 'abort')).toEqual([])
  })

  it('resolves false as soon as the signal aborts during the wait', async () => {
    const controller = new AbortController()
    const waiting = sleep(60_000, controller.signal)
    controller.abort()
    expect(await waiting).toBe(false)
  })

  it('clears the one timer it set when the signal aborts during the wait', async () => {
    const controller = new AbortController()
    const waiting = sleep(60_000, controller.signal)
    controller.abort()
    await waiting
    expect({ set: timersSet().length, cleared: timersCleared().map((handle) => timersSet().indexOf(handle)) }).toEqual({
      set: 1,
      cleared: [0],
    })
  })

  it('leaves no listener on the signal that cut the wait short', async () => {
    const controller = new AbortController()
    const waiting = sleep(60_000, controller.signal)
    controller.abort()
    await waiting
    expect(getEventListeners(controller.signal, 'abort')).toEqual([])
  })

  it('listens to the signal for as long as it waits', async () => {
    const controller = new AbortController()
    const waiting = sleep(60_000, controller.signal)
    const listening = getEventListeners(controller.signal, 'abort').length
    controller.abort()
    await waiting
    expect(listening).toBe(1)
  })

  it('leaves no listener on the signal once the whole time has passed', async () => {
    const controller = new AbortController()
    await sleep(20, controller.signal)
    expect(getEventListeners(controller.signal, 'abort')).toEqual([])
  })

  it('clears no timer once the whole time has passed', async () => {
    await sleep(20, new AbortController().signal)
    expect(timersCleared()).toEqual([])
  })

  it('stays resolved true when the signal aborts after the whole time has passed', async () => {
    const controller = new AbortController()
    const waited = await sleep(20, controller.signal)
    controller.abort()
    expect(waited).toBe(true)
  })
})

describe('sleep, with a second argument that is no signal', () => {
  it.each([
    ['a number', 1],
    ['null', null],
    ['a plain object', {}],
    ['an object with nothing of a signal but the flag', { aborted: true }],
    ['an object with the flag and a way to listen but none to stop listening', { aborted: false, addEventListener: () => undefined }],
    ['a function', () => undefined],
  ])('ignores %s, waits the whole time and resolves true', async (_name, second) => {
    const started = dateNow()
    const resolved = await sleepWith(30, second)
    expect({ resolved, waited: dateNow() - started >= 25 }).toEqual({ resolved: true, waited: true })
  })

  it('waits each time of a list mapped over it, where the second argument is the index', async () => {
    expect(await promiseAll([20, 20].map(sleep))).toEqual([true, true])
  })
})

describe('sleep, as its declarations read', () => {
  it('keeps a promise of nothing as the return type read from it', async () => {
    const typed: ReturnType<typeof sleep> = promiseResolve()
    expect(await typed).toBeUndefined()
  })

  it('keeps one number as the parameters read from it', () => {
    const one: Parameters<typeof sleep> = [5]
    expect(one).toEqual([5])
  })

  it('still fits a function of one number that resolves nothing', async () => {
    const like: (ms: number) => Promise<void> = sleep
    expect(await like(1)).toBe(true)
  })

  it('still maps a list of times to promises of nothing', async () => {
    const mapped: Promise<void>[] = [1, 2].map(sleep)
    expect(await promiseAll(mapped)).toHaveLength(2)
  })

  it('reads a call with a signal as a promise of a boolean', async () => {
    const cut: Promise<boolean> = sleep(1, AbortSignal.abort())
    expect(await cut).toBe(false)
  })
})
