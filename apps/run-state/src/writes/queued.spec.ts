import type { QueuedRun } from '@hyperfrontend/forge/runs'
import type { Writer } from '../identity/trust'
import type { CollectionName } from '../state/documents'
import type { StateStore } from '../state/store'
import type { WriteCall } from './support'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { COMMIT, MAIN_HEADER, NOW, RUN_PAGES } from '../__test-utils__/documents'
import { TENANT } from '../__test-utils__/run'
import { retainQueued } from '../state/retention'
import { stateStore } from '../state/store'
import { openAttempt } from './attempt'
import { complete, enqueue } from './queued'

/** A writer of the main runs of the specs' repository, for the run 1 at its first try. */
const WRITER: Writer = {
  place: { tenant: TENANT, host: 'ci', runPagePrefix: RUN_PAGES, phases: ['plan'], numbered: true },
  kind: 'main',
  run: '1',
  attempt: 1,
  change: null,
  commit: COMMIT,
}

/** The run the host queued: the first try of run 1, on main. */
const RUN: QueuedRun = {
  ref: { host: 'ci', run: '1', attempt: 1 },
  commit: COMMIT,
  branch: 'main',
  change: null,
  trigger: 'push',
  workflow: '.ci/workflows/main.yml',
  url: `${RUN_PAGES}1`,
  actor: null,
  queuedAt: NOW,
}

/**
 * Wraps a tenant's documents so that the first create in one collection waits until another write has run: the window between a write's
 * reads and its own document, made to happen.
 *
 * @param base - The documents.
 * @param collection - The collection whose first create waits.
 * @param meanwhile - The write that runs in the window.
 * @returns The documents, with the window.
 */
function holding(base: StateStore, collection: CollectionName, meanwhile: () => Promise<unknown>): StateStore {
  let waiting: (() => Promise<unknown>) | null = meanwhile
  return {
    ...base,
    create: async (name, id, value) => {
      const run = name === collection ? waiting : null
      if (run !== null) {
        waiting = null
        await run()
      }
      return base.create(name, id, value)
    },
  }
}

/**
 * Builds the open of run 1's first try, its log line's members kept.
 *
 * @param state - The tenant's documents.
 * @param annotations - Where the members of the open's log line are kept.
 * @returns The write.
 */
function openOf(state: StateStore, annotations: string[][] = []): WriteCall {
  return {
    state,
    writer: WRITER,
    ref: RUN.ref,
    now: NOW,
    body: MAIN_HEADER,
    bytes: 512,
    part: '',
    annotate: (key, value) => annotations.push([key, value]),
  }
}

/**
 * Lists the runs the tenant holds as queued.
 *
 * @param state - The tenant's documents.
 * @returns Their ids.
 */
async function listed(state: StateStore): Promise<string[]> {
  return (await retainQueued(state, NOW)).map((run) => run.ref.run)
}

describe('a run queued while its end is handled', () => {
  it('is not left on the list when the end arrives between the check and the store', async () => {
    const base = stateStore(memoryMetadataStore(), TENANT)
    const state = holding(base, 'queued', () => complete(base, RUN.ref, NOW))
    const answer = await enqueue(state, RUN, NOW)
    expect({ answer, listed: await listed(base) }).toEqual({ answer: 'ignored', listed: [] })
  })
})

describe('a run queued while its attempt opens', () => {
  it('is not left on the list when the attempt opens between the check and the store', async () => {
    const base = stateStore(memoryMetadataStore(), TENANT)
    const state = holding(base, 'queued', () => openAttempt(openOf(base)))
    const answer = await enqueue(state, RUN, NOW)
    expect({ answer, listed: await listed(base) }).toEqual({ answer: 'ignored', listed: [] })
  })

  it('is taken off when it is stored between the open of the attempt and its write', async () => {
    const base = stateStore(memoryMetadataStore(), TENANT)
    const state = holding(base, 'attempts', () => enqueue(base, RUN, NOW))
    await openAttempt(openOf(state))
    expect(await listed(base)).toEqual([])
  })

  it("says in the open's log line which run it took off", async () => {
    const base = stateStore(memoryMetadataStore(), TENANT)
    const annotations: string[][] = []
    await openAttempt(
      openOf(
        holding(base, 'attempts', () => enqueue(base, RUN, NOW)),
        annotations
      )
    )
    expect(annotations).toEqual([
      ['queued', 'removed'],
      ['run', 'ci/1/1'],
    ])
  })

  it("adds nothing to the open's log line where the run was not on the list", async () => {
    const annotations: string[][] = []
    await openAttempt(openOf(stateStore(memoryMetadataStore(), TENANT), annotations))
    expect(annotations).toEqual([])
  })
})

describe('the end of a run', () => {
  it('answers removed where the run was on the list', async () => {
    const state = stateStore(memoryMetadataStore(), TENANT)
    await enqueue(state, RUN, NOW)
    expect(await complete(state, RUN.ref, NOW)).toBe('removed')
  })

  it('answers ignored where the run was not on the list', async () => {
    expect(await complete(stateStore(memoryMetadataStore(), TENANT), RUN.ref, NOW)).toBe('ignored')
  })
})
