/* lint-disable workspace/lib-require-jsdoc-example */
import type { RegistryCollections, RepositoryRecord } from './registry/documents'
import type { WriteLocks } from './registry/lock'
import type { ForgeRuntime } from './runtime'
import { readdirSync } from 'node:fs'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { httpError } from '@hyperfrontend/server'

/** The boot's preparation of every repository, and the gate of a repository it has not reached. */
export interface Preparation {
  /** Runs the pass once, in path order: under each repository's lock and in the background pool, its `HEAD` and configuration applied, then its refs reconciled. */
  run(): Promise<void>
  /** Whether the pass has ended. */
  done(): boolean
  /** Refuses a route about a repository whose directory is missing (503 `repository-missing`) or that the pass has not reached (503 `repository-preparing`); called after access is judged, so it never tells a stranger a private repository exists. */
  gate(record: RepositoryRecord): void
  /** Marks a repository created after the boot as prepared. */
  prepared(id: string): void
}

/** What the pass does to one repository besides its configuration: reconciliation, from Part 6 on. */
export type PrepareStep = (record: RepositoryRecord) => Promise<void>

/** What the preparation works with. */
export interface PreparationDeps {
  /** The running instance. */
  readonly runtime: ForgeRuntime
  /** The registry's collections. */
  readonly collections: RegistryCollections
  /** The write locks. */
  readonly locks: WriteLocks
  /** Applies a repository's `HEAD` and configuration. */
  readonly configure: (record: RepositoryRecord) => Promise<void>
  /** What else the pass does to each repository. */
  readonly steps: readonly PrepareStep[]
}

// note: The longest a timer holds; the background pool's queue is unbounded and each call in it is bounded in time.
const UNBOUNDED_MS = 2147483647

// note: How long the pass waits for a repository's lock, which only a deletion can hold before the repository is prepared.
const LOCK_WAIT_MS = 60000

/**
 * Lists every repository record, a store page of 200 at a time, in path order.
 *
 * @param collections - The registry's collections.
 * @param tenant - The instance's tenant.
 * @returns The records.
 */
export async function everyRepository(collections: RegistryCollections, tenant: string): Promise<readonly RepositoryRecord[]> {
  const records: RepositoryRecord[] = []
  let after: string | undefined
  do {
    const page = await collections.repositories.list(tenant, { limit: 200, ...(after === undefined ? {} : { after }) })
    records.push(...page.data.map((document) => document.value))
    after = page.after
  } while (after !== undefined)
  return records
}

/**
 * Checks at boot that every record's directory exists, by one listing of `repositories/` and no child: a missing one is reported and its
 * repository answers 503 `repository-missing`; a directory without a record is reported once and left alone.
 *
 * @param deps - The runtime, the collections, the locks, the configuration and the pass's steps.
 * @returns The preparation, whose pass has not run yet.
 */
export async function createPreparation(deps: PreparationDeps): Promise<Preparation> {
  const { runtime, collections } = deps
  const records = await everyRepository(collections, runtime.tenant)
  const directories = createSet(readdirSync(runtime.layout.repositories))
  const known = createSet(records.map((record) => `${record.id}.git`))
  const missing = createSet(records.filter((record) => !directories.has(`${record.id}.git`)).map((record) => record.id))
  const report = (code: string): void => runtime.report({ type: 'failure', code, name: 'Error', method: null, route: null, path: null })
  for (let index = 0; index < missing.size; index++) report('repository-missing')
  for (const directory of directories) if (!known.has(directory)) report('repository-orphan')
  const ready = createSet<string>()
  let ended = false
  return freeze({
    done: () => ended,
    prepared: (id: string) => {
      ready.add(id)
    },
    gate: (record: RepositoryRecord) => {
      if (missing.has(record.id)) throw httpError(503, 'repository-missing')
      if (!ready.has(record.id)) throw httpError(503, 'repository-preparing', { 'Retry-After': '10' })
    },
    run: async () => {
      for (const record of records) {
        if (runtime.signal.aborted) break
        if (missing.has(record.id)) continue
        const unlock = await deps.locks.acquire(record.id, LOCK_WAIT_MS, runtime.signal)
        if (unlock === null) continue
        const slot = await runtime.pools.background.acquire(false, UNBOUNDED_MS, runtime.signal)
        try {
          if (slot !== null) {
            await deps.configure(record)
            for (const step of deps.steps) await step(record)
          }
        } catch {
          // why: a failed configuration leaves the repository as it was, which Git still serves; maintenance reconciles it again
          report('repository-prepare-failed')
        } finally {
          if (slot !== null) ready.add(record.id)
          slot?.()
          unlock()
        }
      }
      ended = true
    },
  })
}
