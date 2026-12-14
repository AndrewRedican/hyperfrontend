import type { ServiceEvent } from '@hyperfrontend/server'
import { memoryKeyValueStore, memoryMetadataStore, storeLease } from '@hyperfrontend/server/store'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { dataLayout, readInstanceMark, writeInstanceMark } from './data-dir'
import { bindInstance, countersCollection, newsOnly, requireLease, takeInstanceLease, whileHeld } from './instance'

const ID = 'c'.repeat(32)

describe('bindInstance', () => {
  const temp = useTempDir()

  it('writes a new id to both a fresh directory and fresh stores', async () => {
    const metadata = memoryMetadataStore()
    const instance = await bindInstance(dataLayout(temp.path), metadata, 'acme')
    const stored = await countersCollection(metadata).get('acme', 'instance')
    expect({ mark: readInstanceMark(dataLayout(temp.path)), stored: stored?.value }).toEqual({
      mark: { tenant: 'acme', instance },
      stored: { schema: 1, repositories: 0, profiles: 0, instance },
    })
  })

  it('takes the id another process wrote first into the stores, and marks the directory with it', async () => {
    const metadata = memoryMetadataStore()
    const counters = countersCollection(metadata)
    // how: the other process writes its id between this one's read of no id and its own write, as two boots on empty stores do
    const racing: typeof metadata = {
      ...metadata,
      put: async (tenant, collection, id, value, expected) => {
        await counters.put('acme', 'instance', { schema: 1, repositories: 0, profiles: 0, instance: ID }, null)
        return metadata.put(tenant, collection, id, value, expected)
      },
    }
    const instance = await bindInstance(dataLayout(temp.path), racing, 'acme')
    expect({ instance, mark: readInstanceMark(dataLayout(temp.path)) }).toEqual({ instance: ID, mark: { tenant: 'acme', instance: ID } })
  })

  it('gives a directory without its mark the stores id', async () => {
    const metadata = memoryMetadataStore()
    await countersCollection(metadata).put('acme', 'instance', { schema: 1, repositories: 3, profiles: 1, instance: ID }, null)
    await bindInstance(dataLayout(temp.path), metadata, 'acme')
    expect(readInstanceMark(dataLayout(temp.path))).toEqual({ tenant: 'acme', instance: ID })
  })

  it('accepts a directory and stores of one instance', async () => {
    const metadata = memoryMetadataStore()
    await countersCollection(metadata).put('acme', 'instance', { schema: 1, repositories: 0, profiles: 0, instance: ID }, null)
    writeInstanceMark(dataLayout(temp.path), { tenant: 'acme', instance: ID })
    expect(await bindInstance(dataLayout(temp.path), metadata, 'acme')).toBe(ID)
  })

  it('refuses stores that hold no instance beside a directory that names one', async () => {
    writeInstanceMark(dataLayout(temp.path), { tenant: 'acme', instance: ID })
    await expect(bindInstance(dataLayout(temp.path), memoryMetadataStore(), 'acme')).rejects.toThrow(
      `the stores hold no instance; this data directory belongs to tenant acme and instance ${ID}`
    )
  })

  it('refuses a directory of another tenant', async () => {
    const metadata = memoryMetadataStore()
    await countersCollection(metadata).put('beta', 'instance', { schema: 1, repositories: 0, profiles: 0, instance: ID }, null)
    writeInstanceMark(dataLayout(temp.path), { tenant: 'acme', instance: ID })
    await expect(bindInstance(dataLayout(temp.path), metadata, 'beta')).rejects.toThrow(
      `this data directory belongs to tenant acme and instance ${ID}; the stores are tenant beta and instance ${ID}`
    )
  })

  it('refuses stores of another instance', async () => {
    const metadata = memoryMetadataStore()
    await countersCollection(metadata).put('acme', 'instance', { schema: 1, repositories: 0, profiles: 0, instance: 'd'.repeat(32) }, null)
    writeInstanceMark(dataLayout(temp.path), { tenant: 'acme', instance: ID })
    await expect(bindInstance(dataLayout(temp.path), metadata, 'acme')).rejects.toThrow(
      `the stores are tenant acme and instance ${'d'.repeat(32)}`
    )
  })

  it.each([
    ['a list', []],
    ['a member too many', { schema: 1, repositories: 0, profiles: 0, instance: ID, more: 1 }],
    ['another schema', { schema: 2, repositories: 0, profiles: 0, instance: ID }],
    ['a count that is not an integer', { schema: 1, repositories: 0.5, profiles: 0, instance: ID }],
    ['a profile count that is text', { schema: 1, repositories: 0, profiles: '0', instance: ID }],
    ['an id that is not text', { schema: 1, repositories: 0, profiles: 0, instance: 7 }],
    ['a short id', { schema: 1, repositories: 0, profiles: 0, instance: 'abc' }],
    ['null', null],
  ])('refuses a counters document of %s', async (_name, value) => {
    const metadata = memoryMetadataStore()
    await metadata.put('acme', 'counters', 'instance', value, null)
    await expect(countersCollection(metadata).get('acme', 'instance')).rejects.toThrow()
  })
})

describe('takeInstanceLease', () => {
  const events: ServiceEvent[] = []
  const clock = { now: 0 }
  const deps = {
    now: () => clock.now,
    sleep: async () => {
      clock.now += 10000
    },
    report: (event: ServiceEvent) => void events.push(event),
    signal: new AbortController().signal,
  }

  it('holds the lease it took', async () => {
    const lease = await takeInstanceLease(memoryKeyValueStore({}, { now: () => clock.now }), 'acme', deps)
    expect(lease.held()).toBe(true)
  })

  it('gives up after 45 s while another process holds it', async () => {
    clock.now = 0
    const store = memoryKeyValueStore({}, { now: () => 0 })
    await storeLease(store, 'acme', { holder: 'other' }).acquire('instance', 30000)
    await expect(takeInstanceLease(store, 'acme', deps)).rejects.toThrow('another Forge process holds this data directory')
  })

  it('gives up at once when the boot is told to stop', async () => {
    const store = memoryKeyValueStore()
    await storeLease(store, 'acme', { holder: 'other' }).acquire('instance', 30000)
    const stopped = new AbortController()
    stopped.abort()
    await expect(takeInstanceLease(store, 'acme', { ...deps, signal: stopped.signal })).rejects.toThrow(
      'another Forge process holds this data directory'
    )
  })

  it('takes the lease once its holder lets go', async () => {
    clock.now = 0
    const store = memoryKeyValueStore({}, { now: () => clock.now })
    const other = storeLease(store, 'acme', { holder: 'other' })
    await other.acquire('instance', 30000)
    const lease = await takeInstanceLease(store, 'acme', { ...deps, sleep: () => other.release('instance') })
    expect(lease.held()).toBe(true)
  })

  it('stops holding once its time is up without a renewal', async () => {
    clock.now = 0
    const lease = await takeInstanceLease(memoryKeyValueStore({}, { now: () => clock.now }), 'acme', deps)
    clock.now = 30000
    expect(lease.held()).toBe(false)
  })

  it('renews a lease it holds', async () => {
    clock.now = 0
    const lease = await takeInstanceLease(memoryKeyValueStore({}, { now: () => clock.now }), 'acme', deps)
    clock.now = 20000
    await lease.renew()
    clock.now = 45000
    expect(lease.held()).toBe(true)
  })

  it('reports a lost lease once and takes it back when it is free again', async () => {
    clock.now = 0
    events.length = 0
    const store = memoryKeyValueStore({}, { now: () => clock.now })
    const lease = await takeInstanceLease(store, 'acme', { ...deps, holder: 'mine' })
    await store.delete('acme', 'lease/instance')
    await storeLease(store, 'acme', { holder: 'other' }).acquire('instance', 30000)
    await lease.renew()
    await lease.renew()
    const lost = lease.held()
    await storeLease(store, 'acme', { holder: 'other' }).release('instance')
    await lease.renew()
    expect({ lost, back: lease.held(), events: events.map((event) => event.type === 'failure' && event.code) }).toEqual({
      lost: false,
      back: true,
      events: ['instance-lease-lost'],
    })
  })

  it('releases the lease for a successor', async () => {
    const store = memoryKeyValueStore()
    const lease = await takeInstanceLease(store, 'acme', deps)
    await lease.release()
    expect(await storeLease(store, 'acme', { holder: 'next' }).acquire('instance', 30000)).toBe(true)
  })

  it('names its holder forge and 16 hexadecimal characters by default', async () => {
    const store = memoryKeyValueStore()
    await takeInstanceLease(store, 'acme', deps)
    expect(new TextDecoder().decode((await store.get('acme', 'lease/instance'))?.value)).toMatch(/^forge-[0-9a-f]{16}$/)
  })
})

describe('the lease asked by writes and schedules', () => {
  it('refuses a write without the lease', () => {
    const step = requireLease({ held: () => false })
    expect(() => step({} as never, {} as never, (() => undefined) as never)).toThrow('instance-lease-lost')
  })

  it('passes a write on with the lease', async () => {
    const next = jest.fn(async () => ({ status: 204, headers: {}, body: null }))
    await requireLease({ held: () => true })({} as never, {} as never, next as never)
    expect(next).toHaveBeenCalled()
  })

  it('skips a turn without the lease', () => {
    const turn = jest.fn()
    whileHeld({ held: () => false }, turn)({})
    expect(turn).not.toHaveBeenCalled()
  })

  it('runs a turn with the lease', () => {
    const turn = jest.fn()
    whileHeld({ held: () => true }, turn)({ at: 1 })
    expect(turn).toHaveBeenCalledWith({ at: 1 })
  })
})

describe('newsOnly', () => {
  it('passes a failure and a turn that did not complete, and leaves out one that did', () => {
    const passed: ServiceEvent[] = []
    const report = newsOnly((event) => passed.push(event))
    const failure = { type: 'failure', code: 'x', name: 'Error', method: null, route: null, path: null } as const
    const failed = { type: 'turn', schedule: 'egress', outcome: 'failed' } as unknown as ServiceEvent
    report(failure)
    report(failed)
    report({ type: 'turn', schedule: 'egress', outcome: 'completed' } as unknown as ServiceEvent)
    expect(passed).toEqual([failure, failed])
  })
})
