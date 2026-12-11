import type { ServiceClock, ServiceEvent } from '@hyperfrontend/server'
import type { EndableChild } from './end'
import { EventEmitter } from 'node:events'
import { createDeferred, describe, expect, flushPromises, it, jest, waitFor } from '@hyperfrontend/testing'
import { WAIT_MS } from '../__test-utils__/wait'
import { defaultKillTree, endChild } from './end'

/**
 * Builds a clock whose timers a spec fires by hand.
 *
 * @returns The clock, the delays it was asked for, and a way to fire every timer.
 */
function handClock(): { clock: ServiceClock; delays: number[]; fire: () => void } {
  const timers: (() => void)[] = []
  const delays: number[] = []
  return {
    clock: {
      now: () => 0,
      setTimeout: (callback, ms) => {
        delays.push(ms)
        timers.push(callback)
        return timers.length
      },
      clearTimeout: (handle) => {
        timers[(handle as number) - 1] = () => undefined
      },
    },
    delays,
    fire: () => timers.splice(0).forEach((callback) => callback()),
  }
}

/**
 * Builds a stand-in child that records the signals it is sent and closes only when told.
 *
 * @returns The child, the signals and a way to close it.
 */
function standInChild(): { child: EndableChild; signals: string[]; close: () => void } {
  const events = new EventEmitter()
  const signals: string[] = []
  return {
    child: {
      pid: 4242,
      exitCode: null,
      signalCode: null,
      kill: (signal) => {
        signals.push(signal)
        return true
      },
      once: (event, listener) => events.once(event, listener),
    },
    signals,
    close: () => events.emit('close'),
  }
}

describe('endChild', () => {
  it('kills a child that ignores SIGTERM 2 s later', () => {
    const { clock, delays, fire } = handClock()
    const { child, signals } = standInChild()
    endChild(child, { platform: 'linux', killTree: jest.fn(), clock, report: jest.fn() })
    fire()
    expect({ signals, delays }).toEqual({ signals: ['SIGTERM', 'SIGKILL'], delays: [2000] })
  })

  it('sends no SIGKILL to a child that closed', () => {
    const { clock, fire } = handClock()
    const { child, signals, close } = standInChild()
    endChild(child, { platform: 'darwin', killTree: jest.fn(), clock, report: jest.fn() })
    close()
    fire()
    expect(signals).toEqual(['SIGTERM'])
  })

  it('leaves a child that has exited alone', () => {
    const { clock } = handClock()
    const { child, signals } = standInChild()
    endChild({ ...child, exitCode: 0 }, { platform: 'linux', killTree: jest.fn(), clock, report: jest.fn() })
    expect(signals).toEqual([])
  })

  it('leaves a child a signal ended alone', () => {
    const { clock } = handClock()
    const { child, signals } = standInChild()
    endChild({ ...child, signalCode: 'SIGTERM' }, { platform: 'linux', killTree: jest.fn(), clock, report: jest.fn() })
    expect(signals).toEqual([])
  })

  it("kills a Windows child's tree by its pid before it signals anything", () => {
    const { clock } = handClock()
    const { child, signals } = standInChild()
    const killTree = jest.fn(async () => undefined)
    endChild(child, { platform: 'win32', killTree, clock, report: jest.fn() })
    expect({ pids: killTree.mock.calls, signals }).toEqual({ pids: [[4242]], signals: [] })
  })

  it('kills a Windows child itself when its tree kill cannot start', async () => {
    const { clock } = handClock()
    const { child, signals } = standInChild()
    endChild(child, { platform: 'win32', killTree: defaultKillTree(undefined), clock, report: jest.fn() })
    await waitFor(() => expect(signals).toEqual(['SIGKILL']), { timeout: WAIT_MS })
  })

  it('kills a Windows child itself when its tree kill has not settled in 2 s', () => {
    const { clock, fire, delays } = handClock()
    const { child, signals } = standInChild()
    endChild(child, { platform: 'win32', killTree: () => new Promise<void>(() => undefined), clock, report: jest.fn() })
    fire()
    expect({ signals, delays }).toEqual({ signals: ['SIGKILL'], delays: [2000, 2000] })
  })

  it('kills a Windows child itself when its tree kill settles and leaves it open', async () => {
    const { clock } = handClock()
    const { child, signals } = standInChild()
    endChild(child, { platform: 'win32', killTree: async () => undefined, clock, report: jest.fn() })
    await flushPromises()
    expect(signals).toEqual(['SIGKILL'])
  })

  it('kills a Windows child itself when its tree kill rejects', async () => {
    const { clock } = handClock()
    const { child, signals } = standInChild()
    endChild(child, { platform: 'win32', killTree: () => Promise.reject(new Error('no tree kill')), clock, report: jest.fn() })
    await flushPromises()
    expect(signals).toEqual(['SIGKILL'])
  })

  it('kills a Windows child itself once when its tree kill settles after its 2 s', async () => {
    const { clock, fire } = handClock()
    const { child, signals } = standInChild()
    const tree = createDeferred<void>()
    endChild(child, { platform: 'win32', killTree: () => tree.promise, clock, report: jest.fn() })
    fire()
    tree.resolve()
    await flushPromises()
    expect(signals).toEqual(['SIGKILL'])
  })

  it('reports a Windows child that is still open 2 s after it was killed itself, once', async () => {
    const { clock, fire, delays } = handClock()
    const { child } = standInChild()
    const events: ServiceEvent[] = []
    endChild(child, { platform: 'win32', killTree: async () => undefined, clock, report: (event) => events.push(event) })
    await flushPromises()
    fire()
    fire()
    expect({ delays, codes: events.map((event) => event.type === 'failure' && event.code) }).toEqual({
      delays: [2000, 2000],
      codes: ['child-unkillable'],
    })
  })

  it('neither kills nor reports a Windows child that closed with its tree', async () => {
    const { clock, fire } = handClock()
    const { child, signals, close } = standInChild()
    const report = jest.fn()
    endChild(child, { platform: 'win32', killTree: async () => close(), clock, report })
    await flushPromises()
    fire()
    expect({ signals, reported: report.mock.calls }).toEqual({ signals: [], reported: [] })
  })

  it('reports nothing for a Windows child that closed once it was killed itself', async () => {
    const { clock, fire } = handClock()
    const { child, close } = standInChild()
    const report = jest.fn()
    endChild(child, { platform: 'win32', killTree: async () => undefined, clock, report })
    await flushPromises()
    close()
    fire()
    expect(report).not.toHaveBeenCalled()
  })
})

describe('defaultKillTree', () => {
  it('resolves when taskkill cannot be spawned, as off Windows', async () => {
    await expect(defaultKillTree(undefined)(1)).resolves.toBeUndefined()
  })
})
