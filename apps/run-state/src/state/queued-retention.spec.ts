import type { QueuedRun } from '@hyperfrontend/forge/runs'
import type { StateStore } from './store'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { COMMIT, NOW, RUN_PAGES } from '../__test-utils__/documents'
import { TENANT } from '../__test-utils__/run'
import { complete, dequeue, enqueue } from '../writes/queued'
import { MOST_COMPLETED, QUEUED_FOR_MS, retainQueued } from './retention'
import { stateStore } from './store'

/**
 * Describes a run the host queued.
 *
 * @param run - The run's id.
 * @param queuedAt - When the host queued it.
 * @returns The queued run, of its first try.
 */
function queuedRun(run: number, queuedAt = NOW): QueuedRun {
  return {
    ref: { host: 'ci', run: `${run}`, attempt: 1 },
    commit: COMMIT,
    branch: 'main',
    change: null,
    trigger: 'push',
    workflow: '.ci/workflows/main.yml',
    url: `${RUN_PAGES}${run}`,
    actor: null,
    queuedAt,
  }
}

/**
 * Builds the documents of an empty tenant.
 *
 * @returns The tenant's documents.
 */
function emptyState(): StateStore {
  return stateStore(memoryMetadataStore(), TENANT)
}

/**
 * Lists the runs the tenant holds as queued, as a read would.
 *
 * @param state - The tenant's documents.
 * @param now - The clock of the read.
 * @returns Their ids.
 */
async function listed(state: StateStore, now = NOW): Promise<string[]> {
  return (await retainQueued(state, now)).map((run) => run.ref.run)
}

describe('the list of queued runs', () => {
  it('holds a run until six hours after the host queued it', async () => {
    const state = emptyState()
    await enqueue(state, queuedRun(1), NOW)
    expect(await listed(state, NOW + QUEUED_FOR_MS - 1)).toEqual(['1'])
  })

  it('drops a run six hours after the host queued it', async () => {
    const state = emptyState()
    await enqueue(state, queuedRun(1), NOW)
    expect(await listed(state, NOW + QUEUED_FOR_MS)).toEqual([])
  })

  it('answers the newest run first', async () => {
    const state = emptyState()
    await enqueue(state, queuedRun(1, NOW - 2), NOW)
    await enqueue(state, queuedRun(2, NOW), NOW)
    await enqueue(state, queuedRun(3, NOW - 1), NOW)
    expect(await listed(state)).toEqual(['2', '3', '1'])
  })

  it('holds at most a hundred runs, dropping the oldest first', async () => {
    const state = emptyState()
    for (const run of from({ length: 101 }, (_value, index) => index + 1)) {
      await enqueue(state, queuedRun(run, NOW - 101 + run), NOW)
    }
    const held = await listed(state)
    expect({ count: held.length, oldest: held.at(-1) }).toEqual({ count: 100, oldest: '2' })
  })

  it('takes a run off when its attempt opens', async () => {
    const state = emptyState()
    await enqueue(state, queuedRun(1), NOW)
    await dequeue(state, queuedRun(1).ref, NOW)
    expect(await listed(state)).toEqual([])
  })

  it('takes nothing off when an attempt that was never queued opens', async () => {
    const state = emptyState()
    await enqueue(state, queuedRun(1), NOW)
    await dequeue(state, queuedRun(2).ref, NOW)
    expect(await listed(state)).toEqual(['1'])
  })
})

describe('the runs the host said ended', () => {
  it('keep a run off the list for six hours', async () => {
    const state = emptyState()
    await complete(state, queuedRun(1).ref, NOW)
    expect(await enqueue(state, queuedRun(1, NOW + QUEUED_FOR_MS - 1), NOW + QUEUED_FOR_MS - 1)).toBe('ignored')
  })

  it('no longer keep a run off the list after six hours', async () => {
    const state = emptyState()
    await complete(state, queuedRun(1).ref, NOW)
    expect(await enqueue(state, queuedRun(1, NOW + QUEUED_FOR_MS), NOW + QUEUED_FOR_MS)).toBe('stored')
  })

  it('are held at most two hundred, dropping the oldest first', async () => {
    const state = emptyState()
    for (const run of from({ length: MOST_COMPLETED + 1 }, (_value, index) => index + 1)) {
      await complete(state, queuedRun(run).ref, NOW - MOST_COMPLETED - 1 + run)
    }
    expect({
      oldest: await enqueue(state, queuedRun(1), NOW),
      next: await enqueue(state, queuedRun(2), NOW),
    }).toEqual({ oldest: 'stored', next: 'ignored' })
  })
})
