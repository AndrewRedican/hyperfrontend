import type { ServiceEvent } from '@hyperfrontend/server'
import type { RegistryCollections, RepositoryRecord } from './registry/documents'
import type { ForgeRuntime } from './runtime'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { SYSTEM_CLOCK } from './clock'
import { dataLayout } from './data-dir'
import { createPool } from './git/slots'
import { createPreparation } from './prepare'
import { createWriteLocks } from './registry/lock'

/**
 * Builds a record of a repository.
 *
 * @param id - Its id.
 * @returns A record of that id in the namespace `acme`.
 */
function record(id: string): RepositoryRecord {
  return { id, namespace: 'acme', name: id } as RepositoryRecord
}

describe('createPreparation', () => {
  const temp = useTempDir()

  /**
   * Builds a preparation over records whose directories the spec writes.
   *
   * @param records - The records the registry holds, in pages of the size given.
   * @param pageSize - How many records a page holds.
   * @param signal - The runtime's signal.
   * @returns The pieces and what was reported.
   */
  const prepare = async (records: readonly RepositoryRecord[], pageSize: number, signal = new AbortController().signal) => {
    const events: ServiceEvent[] = []
    const background = createPool(1, SYSTEM_CLOCK)
    const locks = createWriteLocks(SYSTEM_CLOCK)
    const configure = jest.fn<[RepositoryRecord], Promise<void>>(async () => undefined)
    const step = jest.fn(async () => undefined)
    const collections = {
      repositories: {
        list: async (_tenant: string, query: { after?: string }) => {
          const start = query.after === undefined ? 0 : Number(query.after)
          const data = records.slice(start, start + pageSize).map((value) => ({ value }))
          return start + pageSize < records.length ? { data, after: `${start + pageSize}` } : { data }
        },
      },
    } as unknown as RegistryCollections
    const runtime = {
      tenant: 'forge',
      layout: dataLayout(temp.path),
      report: (event: ServiceEvent) => events.push(event),
      signal,
      pools: { background },
    } as unknown as ForgeRuntime
    const preparation = await createPreparation({ runtime, collections, locks, configure, steps: [step] })
    return { preparation, events, configure, step, locks, background }
  }

  it('configures every repository in path order, page by page, and opens each', async () => {
    temp.writeTree({ 'repositories/a.git/HEAD': 'x', 'repositories/b.git/HEAD': 'x', 'repositories/c.git/HEAD': 'x' })
    const { preparation, configure, step } = await prepare([record('a'), record('b'), record('c')], 2)
    const before = preparation.done()
    await preparation.run()
    preparation.gate(record('b'))
    expect({
      before,
      after: preparation.done(),
      configured: configure.mock.calls.map(([value]) => (value as RepositoryRecord).id),
      stepped: step.mock.calls.length,
    }).toEqual({
      before: false,
      after: true,
      configured: ['a', 'b', 'c'],
      stepped: 3,
    })
  })

  it('answers 503 repository-preparing for a repository the pass has not reached', async () => {
    temp.writeTree({ 'repositories/a.git/HEAD': 'x' })
    const { preparation } = await prepare([record('a')], 200)
    expect(() => preparation.gate(record('a'))).toThrow('repository-preparing')
  })

  it('opens a repository created after the boot', async () => {
    temp.mkdir('repositories')
    const { preparation } = await prepare([], 200)
    preparation.prepared('new')
    expect(() => preparation.gate(record('new'))).not.toThrow()
  })

  it('reports a missing directory and an orphan, and answers 503 repository-missing', async () => {
    temp.writeTree({ 'repositories/orphan.git/HEAD': 'x' })
    const { preparation, events, configure } = await prepare([record('gone')], 200)
    await preparation.run()
    expect({
      codes: events.map((event) => event.type === 'failure' && event.code),
      configured: configure.mock.calls.length,
      gate: (() => {
        try {
          preparation.gate(record('gone'))
          return null
        } catch (error) {
          return (error as Error).message
        }
      })(),
    }).toEqual({ codes: ['repository-missing', 'repository-orphan'], configured: 0, gate: 'repository-missing' })
  })

  it('reports a configuration that failed and opens the repository all the same', async () => {
    temp.writeTree({ 'repositories/a.git/HEAD': 'x' })
    const { preparation, events, configure } = await prepare([record('a')], 200)
    configure.mockImplementation(async () => {
      throw new Error('git failed')
    })
    await preparation.run()
    expect({
      codes: events.map((event) => event.type === 'failure' && event.code),
      open: (() => (preparation.gate(record('a')), true))(),
    }).toEqual({ codes: ['repository-prepare-failed'], open: true })
  })

  it('stops when the service is told to stop while it waits for a lock or a slot', async () => {
    temp.writeTree({ 'repositories/a.git/HEAD': 'x', 'repositories/b.git/HEAD': 'x' })
    const stop = new AbortController()
    const { preparation, locks, background, configure } = await prepare([record('a'), record('b')], 200, stop.signal)
    locks.tryAcquire('a')
    await background.acquire(false, 1000, new AbortController().signal)
    const running = preparation.run()
    stop.abort()
    await running
    expect({ done: preparation.done(), configured: configure.mock.calls.length }).toEqual({ done: true, configured: 0 })
  })

  it('leaves a repository unopened when its slot never came', async () => {
    temp.writeTree({ 'repositories/a.git/HEAD': 'x' })
    const stop = new AbortController()
    const { preparation, background } = await prepare([record('a')], 200, stop.signal)
    await background.acquire(false, 1000, new AbortController().signal)
    const running = preparation.run()
    await new Promise((resolve) => setTimeout(resolve, 20))
    stop.abort()
    await running
    expect(() => preparation.gate(record('a'))).toThrow('repository-preparing')
  })
})
