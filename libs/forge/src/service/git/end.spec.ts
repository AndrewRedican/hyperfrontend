import type { ServiceClock, ServiceEvent } from '@hyperfrontend/server'
import type { EndableChild } from './end'
import { EventEmitter } from 'node:events'
import { createDeferred, describe, expect, flushPromises, it, jest, waitFor } from '@hyperfrontend/testing'
import { WAIT_MS } from '../__test-utils__/wait'
import { defaultKillTree, endChild, signalProcessGroup } from './end'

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
  it('signals the group a child leads, and kills it 2 s later when the child ignores SIGTERM', () => {
    const { clock, delays, fire } = handClock()
    const { child, signals } = standInChild()
    const signalGroup = jest.fn()
    endChild(child, { platform: 'linux', killTree: jest.fn(), signalGroup, clock, report: jest.fn() })
    fire()
    expect({ group: signalGroup.mock.calls, itself: signals, delays }).toEqual({
      group: [
        [4242, 'SIGTERM'],
        [4242, 'SIGKILL'],
      ],
      itself: [],
      delays: [2000],
    })
  })

  it('sends no SIGKILL to the group of a child that closed with no process of its group left, and only asks', () => {
    const { clock, fire } = handClock()
    const { child, close } = standInChild()
    const signalGroup = jest.fn(() => false)
    endChild(child, { platform: 'darwin', killTree: jest.fn(), signalGroup, clock, report: jest.fn() })
    close()
    fire()
    expect(signalGroup.mock.calls).toEqual([
      [4242, 'SIGTERM'],
      [4242, 0],
    ])
  })

  it('kills the group 2 s later when a process of it outlives the child’s close', () => {
    const { clock, fire } = handClock()
    const { child, close } = standInChild()
    const signalGroup = jest.fn(() => true)
    endChild(child, { platform: 'linux', killTree: jest.fn(), signalGroup, clock, report: jest.fn() })
    close()
    fire()
    expect(signalGroup.mock.calls).toEqual([
      [4242, 'SIGTERM'],
      [4242, 0],
      [4242, 'SIGKILL'],
    ])
  })

  it('only asks after the group of a child that has exited, and leaves it when none of the group is left', () => {
    const { clock } = handClock()
    const { child } = standInChild()
    const signalGroup = jest.fn(() => false)
    endChild({ ...child, exitCode: 0 }, { platform: 'linux', killTree: jest.fn(), signalGroup, clock, report: jest.fn() })
    expect(signalGroup.mock.calls).toEqual([[4242, 0]])
  })

  it('only asks after the group of a child a signal ended, and leaves it when none of the group is left', () => {
    const { clock } = handClock()
    const { child } = standInChild()
    const signalGroup = jest.fn(() => false)
    endChild({ ...child, signalCode: 'SIGTERM' }, { platform: 'linux', killTree: jest.fn(), signalGroup, clock, report: jest.fn() })
    expect(signalGroup.mock.calls).toEqual([[4242, 0]])
  })

  it('ends the group of a child that exited while a process it started holds on', () => {
    const { clock, fire } = handClock()
    const { child } = standInChild()
    const signalGroup = jest.fn(() => true)
    endChild({ ...child, exitCode: 0 }, { platform: 'linux', killTree: jest.fn(), signalGroup, clock, report: jest.fn() })
    fire()
    expect(signalGroup.mock.calls).toEqual([
      [4242, 0],
      [4242, 'SIGTERM'],
      [4242, 'SIGKILL'],
    ])
  })

  it('kills no tree for a Windows child that has exited', () => {
    const { clock } = handClock()
    const { child } = standInChild()
    const killTree = jest.fn(async () => undefined)
    endChild({ ...child, exitCode: 0 }, { platform: 'win32', killTree, signalGroup: jest.fn(() => true), clock, report: jest.fn() })
    expect(killTree).not.toHaveBeenCalled()
  })

  it('signals no group for a child that never spawned', () => {
    const { clock } = handClock()
    const { child } = standInChild()
    const signalGroup = jest.fn()
    endChild({ ...child, pid: undefined }, { platform: 'linux', killTree: jest.fn(), signalGroup, clock, report: jest.fn() })
    expect(signalGroup).not.toHaveBeenCalled()
  })

  it('kills no tree for a Windows child that never spawned', () => {
    const { clock } = handClock()
    const { child, signals } = standInChild()
    const killTree = jest.fn(async () => undefined)
    endChild({ ...child, pid: undefined }, { platform: 'win32', killTree, signalGroup: jest.fn(), clock, report: jest.fn() })
    expect({ trees: killTree.mock.calls, signals }).toEqual({ trees: [], signals: [] })
  })

  it("kills a Windows child's tree by its pid before it signals anything", () => {
    const { clock } = handClock()
    const { child, signals } = standInChild()
    const killTree = jest.fn(async () => undefined)
    const signalGroup = jest.fn()
    endChild(child, { platform: 'win32', killTree, signalGroup, clock, report: jest.fn() })
    expect({ pids: killTree.mock.calls, signals, group: signalGroup.mock.calls }).toEqual({ pids: [[4242]], signals: [], group: [] })
  })

  it('kills a Windows child itself when its tree kill cannot start', async () => {
    const { clock } = handClock()
    const { child, signals } = standInChild()
    endChild(child, { platform: 'win32', killTree: defaultKillTree(undefined), signalGroup: jest.fn(), clock, report: jest.fn() })
    await waitFor(() => expect(signals).toEqual(['SIGKILL']), { timeout: WAIT_MS })
  })

  it('kills a Windows child itself when its tree kill has not settled in 2 s', () => {
    const { clock, fire, delays } = handClock()
    const { child, signals } = standInChild()
    endChild(child, {
      platform: 'win32',
      killTree: () => new Promise<void>(() => undefined),
      signalGroup: jest.fn(),
      clock,
      report: jest.fn(),
    })
    fire()
    expect({ signals, delays }).toEqual({ signals: ['SIGKILL'], delays: [2000, 2000] })
  })

  it('kills a Windows child itself when its tree kill settles and leaves it open', async () => {
    const { clock } = handClock()
    const { child, signals } = standInChild()
    endChild(child, { platform: 'win32', killTree: async () => undefined, signalGroup: jest.fn(), clock, report: jest.fn() })
    await flushPromises()
    expect(signals).toEqual(['SIGKILL'])
  })

  it('kills a Windows child itself when its tree kill rejects', async () => {
    const { clock } = handClock()
    const { child, signals } = standInChild()
    endChild(child, {
      platform: 'win32',
      killTree: () => Promise.reject(new Error('no tree kill')),
      signalGroup: jest.fn(),
      clock,
      report: jest.fn(),
    })
    await flushPromises()
    expect(signals).toEqual(['SIGKILL'])
  })

  it('kills a Windows child itself once when its tree kill settles after its 2 s', async () => {
    const { clock, fire } = handClock()
    const { child, signals } = standInChild()
    const tree = createDeferred<void>()
    endChild(child, { platform: 'win32', killTree: () => tree.promise, signalGroup: jest.fn(), clock, report: jest.fn() })
    fire()
    tree.resolve()
    await flushPromises()
    expect(signals).toEqual(['SIGKILL'])
  })

  it('reports a Windows child that is still open 2 s after it was killed itself, once', async () => {
    const { clock, fire, delays } = handClock()
    const { child } = standInChild()
    const events: ServiceEvent[] = []
    endChild(child, {
      platform: 'win32',
      killTree: async () => undefined,
      signalGroup: jest.fn(),
      clock,
      report: (event) => events.push(event),
    })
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
    endChild(child, { platform: 'win32', killTree: async () => close(), signalGroup: jest.fn(), clock, report })
    await flushPromises()
    fire()
    expect({ signals, reported: report.mock.calls }).toEqual({ signals: [], reported: [] })
  })

  it('reports nothing for a Windows child that closed once it was killed itself', async () => {
    const { clock, fire } = handClock()
    const { child, close } = standInChild()
    const report = jest.fn()
    endChild(child, { platform: 'win32', killTree: async () => undefined, signalGroup: jest.fn(), clock, report })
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

describe('signalProcessGroup', () => {
  it('answers false for a group that is not there', () => {
    // why: no platform gives a process an id this high, so the signal reaches no group, as one sent after a group's last process has gone
    expect(signalProcessGroup(2147483646, 'SIGTERM')).toBe(false)
  })

  it('signals the group by the negative id of its leader, and answers true when a process took it', () => {
    const kill = jest.fn()
    expect({ answered: signalProcessGroup(4242, 0, kill), calls: kill.mock.calls }).toEqual({ answered: true, calls: [[-4242, 0]] })
  })
})
