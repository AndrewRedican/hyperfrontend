import type { ServiceEvent } from '@hyperfrontend/server'
import type { ForgeStores } from './runtime'
import { startSchedule } from '@hyperfrontend/server'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { SETTINGS, startForge } from './__test-utils__/service'
import { memoryStores } from './__test-utils__/stores'
import { startOutbound } from './define'

/** Stores that tell which queues were asked for due jobs. */
interface WatchedStores {
  /** The stores. */
  readonly stores: ForgeStores
  /** The queue of every call that asked for due jobs, in order. */
  readonly leased: string[]
  /** Settles with the queue's name once due jobs were asked for. */
  readonly asked: Promise<string>
}

/**
 * Builds memory stores whose job queue records every call that asks for due jobs: the first step of every turn of a worker.
 *
 * @returns The stores, the record and a wait on its first entry.
 */
function watchedStores(): WatchedStores {
  const stores = memoryStores(() => 1765238400000)
  const leased: string[] = []
  let first: (queue: string) => void = () => undefined
  return {
    leased,
    asked: new Promise<string>((resolve) => {
      first = resolve
    }),
    stores: {
      ...stores,
      jobs: {
        ...stores.jobs,
        lease: (queue, options) => {
          leased.push(queue)
          first(queue)
          return stores.jobs.lease(queue, options)
        },
      },
    },
  }
}

/**
 * Starts a schedule whose one turn is an hour away once its first has run, and does nothing.
 *
 * @returns One that is running and idle.
 */
function idleSchedule(): ReturnType<typeof startSchedule> {
  return startSchedule({ name: 'spec', everyMs: 3600000, turn: () => undefined })
}

describe('the gate of outbound work', () => {
  it('starts every schedule it is given while outbound work is on, in their order', async () => {
    const first = idleSchedule()
    const second = idleSchedule()
    const started = startOutbound('on', () => undefined, [() => first, () => second])
    await first.close()
    await second.close()
    expect([started[0] === first, started[1] === second, started.length]).toEqual([true, true, 2])
  })

  it('reports nothing while outbound work is on', () => {
    const events: ServiceEvent[] = []
    startOutbound('on', (event) => events.push(event), [])
    expect(events).toEqual([])
  })

  it('calls none of the functions that start a schedule while outbound work is off', () => {
    const called: string[] = []
    startOutbound('off', () => undefined, [
      () => {
        called.push('webhooks')
        return idleSchedule()
      },
      () => {
        called.push('mirrors')
        return idleSchedule()
      },
    ])
    expect(called).toEqual([])
  })

  it('answers no schedule to close while outbound work is off', () => {
    expect(startOutbound('off', () => undefined, [idleSchedule])).toEqual([])
  })

  it('reports once, by a code alone, that outbound work is off', () => {
    const events: ServiceEvent[] = []
    startOutbound('off', (event) => events.push(event), [idleSchedule, idleSchedule])
    expect(events).toEqual([{ type: 'failure', code: 'outbound-off', name: 'Error', method: null, route: null, path: null }])
  })
})

describe('an instance and its outbound work', () => {
  const temp = useTempDir()

  it('asks its queue for due webhook deliveries while outbound work is on', async () => {
    const watched = watchedStores()
    const forge = await startForge({ dataDir: temp.path, stores: watched.stores })
    const queue = await watched.asked
    await forge.stop()
    expect(queue).toBe('forge-webhooks')
  })

  it('writes no line about outbound work while it is on', async () => {
    const forge = await startForge({ dataDir: temp.path })
    await forge.stop()
    expect(forge.written.filter((line) => line.includes('code=outbound-off'))).toEqual([])
  })

  it('never asks its queue for a due job while outbound work is off, from its start to its stop', async () => {
    const watched = watchedStores()
    const forge = await startForge({ dataDir: temp.path, stores: watched.stores, env: { FORGE_OUTBOUND: 'off' } })
    // why: a worker's first turn is due as soon as it starts, so an answered request, which takes turns of the loop, is past the moment one would have run
    await forge.send('GET', '/readyz')
    await forge.stop()
    expect(watched.leased).toEqual([])
  })

  it('leaves a queued delivery in its queue while outbound work is off', async () => {
    const stores = memoryStores(() => 1765238400000)
    await stores.jobs.enqueue('forge', 'forge-webhooks', {
      hook: 'a',
      repository: 'b',
      path: 'acme/gone',
      delivery: 'c',
      event: 'push',
      body: '{}',
    })
    const forge = await startForge({ dataDir: temp.path, stores, env: { FORGE_OUTBOUND: 'off' } })
    await forge.send('GET', '/readyz')
    await forge.stop()
    const left = await stores.jobs.lease('forge-webhooks', { leaseMs: 1000, limit: 10 })
    expect(left.map((job) => job.attempt)).toEqual([1])
  })

  it('writes one line that says outbound work is off', async () => {
    const forge = await startForge({ dataDir: temp.path, env: { FORGE_OUTBOUND: 'off' } })
    await forge.stop()
    expect(forge.written.filter((line) => line.includes('code=outbound-off')).length).toBe(1)
  })

  it('starts without the secret of a hook while outbound work is off', async () => {
    const forge = await startForge({
      dataDir: temp.path,
      settings: { ...SETTINGS, outbound: ['https://hooks.acme.example'], hookSecrets: [{ name: 'ci', variable: 'FORGE_HOOK_CI' }] },
      env: { FORGE_OUTBOUND: 'off' },
    })
    expect(await forge.stop()).toBe(0)
  })
})
