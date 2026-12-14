import type { ScheduleOptions, TurnContext } from '@hyperfrontend/server'
import type { RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import type { CompleteSet } from './retention'
import type { ManifestRepository, StoredObject } from './set'
import type { BackupStore } from './store'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { storeMemory } from '@hyperfrontend/server/store'
import { AUDIT } from '../audit'
import { repositoryDirectory } from '../data-dir'
import { isRepositoryClosing } from '../git/run'
import { whileHeld } from '../instance'
import { everyRepository } from '../prepare'
import { freeBytesOf } from '../volume'
import { setsToDrop } from './retention'
import { everyObject, fetchManifest, fileBody, headsDigest, measureFile, memoryBody, nextSetId, SET_KEYS, setsOf } from './set'

/** How a backup turn ended. */
export interface BackupOutcome {
  /** The set it wrote, or began; `null` for a turn that failed before it named one, such as one whose store refused its first listing. */
  readonly set: string | null
  /** When it started, in milliseconds since the epoch. */
  readonly startedAt: number
  /** When it ended. */
  readonly endedAt: number
  /** `null` for a complete set; else what stopped it, a code or the start of an error's message. */
  readonly error: string | null
}

/** The backups of a running instance. */
export interface Backups {
  /** The schedule that runs a turn every interval, counted across restarts. */
  readonly schedule: ScheduleOptions
  /** Starts a turn outside the schedule and answers its set id as soon as it is named, or `null` while a turn runs. A turn that fails, before its set is named or after, is reported `backup-failed`; one that fails before rejects with what stopped it. */
  start(): Promise<string | null>
  /** How the last turn of this process ended, or `null` before the first has. */
  last(): BackupOutcome | null
}

/** A turn that has its set id and is writing its set. */
interface StartedTurn {
  /** The id of the set it writes. */
  readonly set: string
  /** Settles when the turn has ended, and rejects with what stopped it. */
  readonly done: Promise<void>
}

/** The name of the schedule that runs backups. */
export const BACKUP_SCHEDULE = 'backup'

// note: The longest a timer holds; the background pool's queue is unbounded and each call in it is bounded in time.
const UNBOUNDED_MS = 2147483647

// note: The most bytes of standard output kept of a call that prints none, and of a bundle's list of heads, as a restore's read of refs is capped.
const QUIET_BYTES = 65536
const HEADS_BYTES = 268435456

// note: The longest a call that reads one ref, or a bundle's header, may take.
const READ_MS = 10000

// note: The most of an error's message the status keeps.
const ERROR_KEPT = 200

/**
 * Builds the backups of an instance over a store. A turn writes one set: a marker first, a bundle of every ref of each repository in
 * path order, a consistent copy of the database, and last the manifest that names them all with their sizes and digests, so a set is
 * complete when, and only when, its manifest exists. Each Git call takes the one background slot for itself and gives it back, so a
 * mirror runs between two bundles. A repository with no ref is recorded without a bundle; one deleted while the turn runs is left out;
 * any other failure ends the turn with its set incomplete, since a set that skipped a repository would read as a backup of it. After a
 * complete set the turn deletes the sets retention no longer keeps, and the incomplete ones older than 48 h. The turn of the schedule
 * and a turn started by hand never overlap.
 *
 * @param runtime - The running instance: its layout, its stores, its Git runner, its background pool and its limits.
 * @param registry - The registry whose repositories are backed up.
 * @param store - Where the sets are written.
 * @returns The schedule, the start of a turn by hand, and the last outcome.
 *
 * @example The schedule behind the gate of outbound work, and a turn by hand
 * ```typescript
 * const backups = createBackups(runtime, registry, directoryBackupStore('/mnt/backups/forge'))
 * const running = startSchedule(backups.schedule, { report, signal, now })
 * const set = await backups.start()
 * ```
 */
export function createBackups(runtime: ForgeRuntime, registry: Registry, store: BackupStore): Backups {
  const { tenant, git, layout } = runtime
  let running: Promise<void> | null = null
  let last: BackupOutcome | null = null
  const report = (code: string): void =>
    runtime.report({ type: 'failure', code, name: 'Error', method: null, route: null, path: null, schedule: BACKUP_SCHEDULE })
  // how: the one background slot is taken for each call and given back after it, so a mirror's calls and a bundle take turns
  const slotted = async <Result>(signal: AbortSignal, call: () => Promise<Result>): Promise<Result> => {
    const slot = await runtime.pools.background.acquire(false, UNBOUNDED_MS, signal)
    if (slot === null) throw createError('backup-aborted')
    try {
      return await call()
    } finally {
      slot()
    }
  }
  const bundleOf = async (set: string, repository: RepositoryRecord, signal: AbortSignal): Promise<ManifestRepository> => {
    const directory = repositoryDirectory(layout, repository.id)
    const file = join(layout.tmp, `${repository.id}.bundle`)
    const entry = {
      id: repository.id,
      path: `${repository.namespace}/${repository.name}`,
      visibility: repository.visibility,
      defaultBranch: repository.defaultBranch,
    }
    try {
      const created = await slotted(signal, () =>
        git.run({
          args: ['--git-dir', directory, 'bundle', 'create', file, '--all'],
          repository: repository.id,
          timeoutMs: runtime.values.time.FORGE_BUNDLE_TIMEOUT,
          capBytes: QUIET_BYTES,
          signal,
        })
      )
      if (created.code !== 0) {
        // why: Git refuses to write a bundle of no ref, with the exit code of any fatal error, so only a repository seen to hold none is recorded without one
        const refs = await slotted(signal, () =>
          git.run({
            args: ['--git-dir', directory, 'for-each-ref', '--count=1'],
            repository: repository.id,
            timeoutMs: READ_MS,
            capBytes: QUIET_BYTES,
            signal,
          })
        )
        if (refs.code !== 0 || refs.stdout.length > 0) throw createError('backup-bundle-failed')
        return { ...entry, heads: null, bundle: null }
      }
      const heads = await slotted(signal, () =>
        git.run({ args: ['bundle', 'list-heads', file], repository: null, timeoutMs: READ_MS, capBytes: HEADS_BYTES, signal })
      )
      if (heads.code !== 0) throw createError('backup-bundle-unreadable')
      const measured = await measureFile(file)
      const key = SET_KEYS.bundle(set, repository.id)
      await store.put(key, fileBody(file, measured), signal)
      return { ...entry, heads: headsDigest(heads.stdout.toString('utf8')), bundle: { key, ...measured } }
    } finally {
      // why: a bundle cut by a kill leaves its lock file, which would refuse every later bundle of the repository until the next boot
      for (const left of [file, `${file}.lock`]) rmSync(left, { force: true })
    }
  }
  const bundled = (set: string, repository: RepositoryRecord, signal: AbortSignal): Promise<ManifestRepository | null> =>
    bundleOf(set, repository, signal).catch((error: unknown) => {
      // why: a repository that is being deleted is no longer the instance's to back up, and the sets before this one still hold it
      if (isRepositoryClosing(error)) return null
      throw error
    })
  const copied = async (set: string, signal: AbortSignal): Promise<StoredObject | null> => {
    const { stores } = runtime
    if (stores.backup === undefined) {
      report('database-not-backed-up')
      return null
    }
    const file = join(layout.tmp, 'forge.db')
    try {
      // why: the copy blocks the thread while it runs, so the lease is renewed first: a copy shorter than the lease's 30 s costs a pause and never the lease
      await runtime.lease.renew()
      await stores.backup(file)
      const measured = await measureFile(file)
      const key = SET_KEYS.database(set)
      await store.put(key, fileBody(file, measured), signal)
      return { key, ...measured }
    } finally {
      rmSync(file, { force: true })
    }
  }
  const dropObjects = async (set: string, signal: AbortSignal): Promise<void> => {
    for (const object of await everyObject(store, SET_KEYS.objects(set), signal)) await store.delete(object.key, signal)
  }
  const retain = async (signal: AbortSignal): Promise<void> => {
    const manifests = setsOf(await everyObject(store, SET_KEYS.manifests, signal), SET_KEYS.manifests, '.json')
    const complete: CompleteSet[] = []
    for (const [set] of manifests) {
      const manifest = await fetchManifest(store, set, signal)
      // why: a manifest that cannot be read is no ground to delete what it names, so its set is left for an operator
      if (manifest === null) report('backup-manifest-invalid')
      else complete.push({ set, startedAt: manifest.startedAt })
    }
    const named = createSet(manifests.map(([set]) => set))
    const incomplete = setsOf(await everyObject(store, SET_KEYS.markers, signal), SET_KEYS.markers, '')
      .filter(([set]) => !named.has(set))
      .map(([set, modifiedAt]) => ({ set, modifiedAt }))
    const drop = setsToDrop(complete, incomplete, runtime.limits, runtime.now())
    for (const set of drop.complete) {
      // how: the manifest goes first, so a deletion cut part way leaves an incomplete set, which a later turn removes
      await store.delete(SET_KEYS.manifest(set), signal)
      await dropObjects(set, signal)
      await store.delete(SET_KEYS.marker(set), signal)
    }
    for (const set of drop.incomplete) {
      await dropObjects(set, signal)
      await store.delete(SET_KEYS.marker(set), signal)
    }
  }
  const write = async (set: string, startedAt: number, signal: AbortSignal): Promise<void> => {
    const records = await everyRepository(registry.collections, tenant)
    const largest = records.reduce((most, record) => (record.sizeBytes !== null && record.sizeBytes > most ? record.sizeBytes : most), 0)
    if (freeBytesOf(layout.root) < largest + runtime.values.limits.FORGE_MIN_FREE_BYTES) throw createError('volume-full')
    await store.abandon?.(signal)
    await store.put(SET_KEYS.marker(set), memoryBody(Buffer.alloc(0)), signal)
    const repositories: ManifestRepository[] = []
    for (const record of records) {
      if (signal.aborted) throw createError('backup-aborted')
      const entry = await bundled(set, record, signal)
      if (entry !== null) repositories.push(entry)
    }
    const database = await copied(set, signal)
    const manifest = memoryBody(Buffer.from(stringify({ schema: 1, set, startedAt, endedAt: runtime.now(), repositories, database })))
    await store.put(SET_KEYS.manifest(set), manifest, signal)
    const stored = [...repositories.map((entry) => entry.bundle), database]
    const bytes = stored.reduce((sum, object) => sum + (object === null ? 0 : object.size), 0)
    // why: the set is complete once its manifest is stored, so what follows is reported and never fails the turn, whose retry would write a second complete set
    await runtime.stores.audit
      .append(tenant, AUDIT.backup(set, repositories.length, bytes, manifest.sha256))
      .catch(() => report('backup-audit-failed'))
    await retain(signal).catch(() => report('backup-retention-failed'))
  }
  const begin = (signal: AbortSignal): Promise<StartedTurn> => {
    const startedAt = runtime.now()
    const ended = (set: string | null, error: string | null): void => {
      last = freeze({ set, startedAt, endedAt: runtime.now(), error })
    }
    const failed =
      (set: string | null) =>
      (error: Error): never => {
        ended(set, `${error.message}`.slice(0, ERROR_KEPT))
        throw error
      }
    // how: a turn whose store refuses its listing of markers ends here, with no set, and is recorded as any other failed turn
    const naming = everyObject(store, SET_KEYS.markers, signal)
      .then((markers) => nextSetId(startedAt, setsOf(markers, SET_KEYS.markers, '').at(-1)?.[0] ?? null))
      .catch(failed(null))
    const done = naming
      .then((set) => write(set, startedAt, signal).then(() => ended(set, null), failed(set)))
      .finally(() => {
        running = null
      })
    running = done.catch(() => undefined)
    return naming.then((set) => ({ set, done }))
  }
  return freeze({
    schedule: freeze({
      name: BACKUP_SCHEDULE,
      everyMs: runtime.values.time.FORGE_BACKUP_EVERY,
      maxTurnMs: runtime.values.time.FORGE_BACKUP_EVERY,
      memory: storeMemory(runtime.stores.keyValue, tenant),
      retry: { attempts: 3, baseMs: 600000 },
      turn: whileHeld(runtime.lease, async ({ signal }: TurnContext) => {
        // why: one turn at a time, so a turn of the schedule waits out one started by hand and then writes its own set
        while (running !== null) await running
        await (
          await begin(signal)
        ).done
      }),
    }),
    start: async () => {
      if (running !== null) return null
      const turn = begin(runtime.signal)
      void turn.then(({ done }) => done).catch(() => report('backup-failed'))
      return (await turn).set
    },
    last: () => last,
  })
}
