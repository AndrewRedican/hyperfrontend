import type { Running } from '../__test-utils__/run'
import type { StoredRun } from './documents'
import type { StateStore } from './store'
import { after, before } from 'node:test'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { CHANGE_HEADER, COMMIT, MAIN_HEADER, NOW, OTHER_COMMIT, PLAN } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'
import { faultyMetadata } from '../__test-utils__/stores'
import { ensureListed } from '../writes/listing'
import { retain } from './retention'
import { stateStore } from './store'

/** How a run of the specs is seeded. */
interface Seed {
  /** The run's id. */
  readonly run: string
  /** The kind of run. */
  readonly kind: 'main' | 'change'
  /** When the service heard of it. */
  readonly at: number
  /** The commit its header names. */
  readonly commit?: string
  /** How many attempts it has. */
  readonly attempts?: number
}

/**
 * Writes a run whole, as the writes would have left it: the run, each attempt with its plan and the tasks of a leg, and its index entries.
 *
 * @param state - The tenant's documents.
 * @param seeded - Which run, its kind, when it was heard of, its commit and how many attempts it has.
 * @returns A promise that resolves once every document is written.
 */
async function seed(state: StateStore, seeded: Seed): Promise<void> {
  const { run, kind, at, commit = COMMIT, attempts = 1 } = seeded
  const numbers = from({ length: attempts }, (_value, index) => index + 1)
  const stored: StoredRun = { runReceivedAt: at, kind, attempts: numbers }
  const header = { ...(kind === 'main' ? MAIN_HEADER : CHANGE_HEADER), commit }
  await state.create('runs', `ci/${run}`, stored)
  for (const number of numbers) {
    await state.create('attempts', `ci/${run}/${number}`, { header })
    await state.create('plans', `ci/${run}/${number}`, PLAN)
    await state.create('tasks', `ci/${run}/${number}/linux`, { tasks: [] })
  }
  await ensureListed(state, { host: 'ci', run }, stored, header)
}

/**
 * Lists the ids of a collection.
 *
 * @param state - The tenant's documents.
 * @param collection - Which of the service's collections.
 * @returns Every id, in ascending order.
 */
async function idsOf(state: StateStore, collection: Parameters<StateStore['list']>[0]): Promise<string[]> {
  const ids: string[] = []
  let after: string | undefined
  let more = true
  while (more) {
    const page = await state.list(collection, '', 200, after)
    ids.push(...page.data.map(({ id }) => id))
    after = ids[ids.length - 1]
    more = page.more
  }
  return ids
}

describe('retain', () => {
  it('keeps the newest runs of a kind and removes every older one whole', async () => {
    const state = stateStore(memoryMetadataStore(), TENANT)
    for (let index = 0; index < 205; index++) {
      await seed(state, { run: `${index}`, kind: 'main', at: NOW + index })
    }
    await retain(state, 'main', 3)
    const kept = await promiseAll(
      (['runs', 'attempts', 'plans', 'tasks', 'by-time', 'by-commit'] as const).map(
        async (collection) => (await idsOf(state, collection)).length
      )
    )
    expect(kept).toEqual([3, 3, 3, 3, 6, 3])
  })

  it('removes nothing of the other kind', async () => {
    const state = stateStore(memoryMetadataStore(), TENANT)
    await seed(state, { run: '1', kind: 'change', at: NOW })
    await seed(state, { run: '2', kind: 'main', at: NOW + 1 })
    await seed(state, { run: '3', kind: 'main', at: NOW + 2 })
    await retain(state, 'main', 1)
    expect(await idsOf(state, 'runs')).toEqual(['ci/1', 'ci/3'])
  })

  it('removes the entries of a change run by its change request', async () => {
    const state = stateStore(memoryMetadataStore(), TENANT)
    await seed(state, { run: '1', kind: 'change', at: NOW })
    await seed(state, { run: '2', kind: 'change', at: NOW + 1, commit: OTHER_COMMIT })
    await retain(state, 'change', 1)
    expect((await idsOf(state, 'by-change')).map((id) => id.slice(-4))).toEqual(['ci/2'])
  })

  it('removes every attempt of a run of more than 200', async () => {
    const state = stateStore(memoryMetadataStore(), TENANT)
    await seed(state, { run: '1', kind: 'main', at: NOW, attempts: 201 })
    await seed(state, { run: '2', kind: 'main', at: NOW + 1 })
    await retain(state, 'main', 1)
    expect(await idsOf(state, 'attempts')).toEqual(['ci/2/1'])
  })

  it('never removes the newest main run that counts as planned', async () => {
    const state = stateStore(memoryMetadataStore(), TENANT)
    await seed(state, { run: '1', kind: 'main', at: NOW })
    await seed(state, { run: '2', kind: 'main', at: NOW + 1 })
    await seed(state, { run: '3', kind: 'main', at: NOW + 2 })
    await state.create('planned', 'newest', { host: 'ci', run: '1', attempt: 1, runReceivedAt: NOW })
    await retain(state, 'main', 1)
    expect(await idsOf(state, 'runs')).toEqual(['ci/1', 'ci/3'])
  })

  it('removes a planned commit that points at a removed run, and keeps one that points at another', async () => {
    const state = stateStore(memoryMetadataStore(), TENANT)
    await seed(state, { run: '1', kind: 'main', at: NOW, commit: OTHER_COMMIT })
    await seed(state, { run: '2', kind: 'main', at: NOW + 1 })
    await seed(state, { run: '3', kind: 'main', at: NOW + 2 })
    await state.create('planned', OTHER_COMMIT, { host: 'ci', run: '1', attempt: 1, runReceivedAt: NOW })
    await state.create('planned', COMMIT, { host: 'ci', run: '3', attempt: 1, runReceivedAt: NOW + 2 })
    await retain(state, 'main', 1)
    expect(await idsOf(state, 'planned')).toEqual([COMMIT])
  })

  it('removes nothing while the runs are within the count', async () => {
    const state = stateStore(memoryMetadataStore(), TENANT)
    await seed(state, { run: '1', kind: 'main', at: NOW })
    await retain(state, 'main', 1)
    expect(await idsOf(state, 'runs')).toEqual(['ci/1'])
  })
})

describe('retention, as the service runs it', () => {
  let service: Running

  before(async () => {
    service = await runRunState({ env: { RUN_STATE_RETAIN_RUNS: '1' } })
  })

  after(async () => {
    await service.stop()
  })

  it('removes the older run when a newer one opens past the count', async () => {
    await service.session({ kind: 'main', run: '1' }).open()
    service.clock.now += 1000
    await service.session({ kind: 'main', run: '2' }).open()
    expect((await service.send('GET', `/v1/${TENANT}/runs/ci/1`)).status).toBe(404)
  })
})

describe('retention on a store that fails', () => {
  let service: Running

  before(async () => {
    const metadata = faultyMetadata(memoryMetadataStore(), { list: (collection) => collection === 'by-time' })
    service = await runRunState({ stores: { metadata } })
  })

  after(async () => {
    await service.stop()
  })

  it('answers the write that opened the attempt as stored, and reports the failure', async () => {
    const answer = await service.session({ kind: 'main', run: '1' }).open()
    expect({ status: answer.status, reported: service.written.some((line) => line.includes('retention-failed')) }).toEqual({
      status: 201,
      reported: true,
    })
  })
})
