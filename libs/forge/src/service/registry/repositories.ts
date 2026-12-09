/* lint-disable workspace/lib-require-jsdoc-example */
import type { AuditActor } from '@hyperfrontend/server/store'
import type { ForgeRuntime } from '../runtime'
import type { MirrorSetting, RegistryCollections, RepositoryRecord, Visibility } from './documents'
import type { TransferCounts, WriteLocks } from './lock'
import { randomBytes } from 'node:crypto'
import { renameSync, rmSync, statfsSync } from 'node:fs'
import { join } from 'node:path'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'
import { AUDIT } from '../audit'
import { repositoryDirectory } from '../data-dir'
import { bumpCounter } from './documents'

/** What an owner sets of a repository. */
export interface RepositorySettings {
  /** Who may read it without a collaborator entry. */
  readonly visibility: Visibility
  /** The branch `HEAD` names. */
  readonly defaultBranch: string
  /** A line about it, or `null`. */
  readonly description: string | null
  /** The largest push body it takes. */
  readonly pushLimitBytes: number
  /** Whether a push may rewrite a branch. */
  readonly allowForcePush: boolean
}

/** What the registry's writes work with. */
export interface RepositoryDeps {
  /** The running instance. */
  readonly runtime: ForgeRuntime
  /** The registry's collections. */
  readonly collections: RegistryCollections
  /** The write locks. */
  readonly locks: WriteLocks
  /** The transfers in flight. */
  readonly transfers: TransferCounts
}

/** Creates, changes and deletes repositories. */
export interface Repositories {
  /** Creates a repository: a page slot for its Git calls, then init, configuration, record, rename, counter, refs and audit. */
  create(
    namespace: string,
    name: string,
    settings: RepositorySettings,
    who: AuditActor,
    createdBy: string,
    signal: AbortSignal
  ): Promise<RepositoryRecord>
  /** Changes what an owner sets, applying `HEAD` and the configuration. */
  update(
    record: RepositoryRecord,
    changes: Partial<RepositorySettings>,
    version: number,
    who: AuditActor,
    signal: AbortSignal
  ): Promise<RepositoryRecord>
  /** Sets or removes a repository's mirror in its record. */
  setMirror(record: RepositoryRecord, mirror: MirrorSetting | null, version: number): Promise<RepositoryRecord>
  /** Deletes a repository under its lock, once nothing of it is in flight. */
  delete(record: RepositoryRecord, version: number, who: AuditActor, signal: AbortSignal): Promise<void>
  /** Applies a repository's `HEAD` and configuration, as creation and the boot's preparation do. */
  configure(record: RepositoryRecord): Promise<void>
}

// note: How long an owner's request waits for a page slot, and a deletion for a repository's lock.
const SLOT_WAIT_MS = 10000
const LOCK_WAIT_MS = 60000

// note: The bound of a Git call of an owner's request, as a page's.
const CALL_MS = 10000

const REPOSITORY_NAME = /^[a-z0-9][a-z0-9._-]{0,99}$/
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/

/**
 * Tells whether a repository's name is one Forge creates: lower case, at most 100 characters, not ending in `.git`, its path at most 140.
 *
 * @param namespace - The namespace, already one of the settings'.
 * @param name - The repository's name as a path gives it.
 * @returns `true` for such a name.
 */
export function isRepositoryName(namespace: string, name: string): boolean {
  return REPOSITORY_NAME.test(name) && !name.endsWith('.git') && namespace.length + 1 + name.length <= 140
}

/**
 * Tells whether a default branch passes the subset of `git check-ref-format --branch` Forge judges without Git.
 *
 * @param branch - The default branch an owner asks for.
 * @returns `true` for a name Git takes as a branch.
 */
export function isBranchName(branch: string): boolean {
  return (
    BRANCH.test(branch) &&
    !branch.includes('..') &&
    !branch.includes('@{') &&
    !branch.endsWith('.') &&
    branch !== 'HEAD' &&
    branch.split('/').every((part) => part !== '' && !part.startsWith('.') && !part.endsWith('.lock'))
  )
}

/**
 * Builds the registry's writes.
 *
 * @param deps - The runtime, the collections, the locks and the transfers in flight.
 * @returns The writes.
 */
export function createRepositories(deps: RepositoryDeps): Repositories {
  const { runtime, collections, locks, transfers } = deps
  const { tenant, git, layout } = runtime
  const run = async (id: string, args: readonly string[]): Promise<void> => {
    const result = await git.run({ args, repository: id, timeoutMs: CALL_MS, capBytes: 65536 })
    if (result.code !== 0) throw httpError(500, 'git-failed')
  }
  const configureDirectory = async (
    id: string,
    directory: string,
    settings: Pick<RepositorySettings, 'defaultBranch' | 'pushLimitBytes' | 'allowForcePush'>
  ): Promise<void> => {
    const config = join(directory, 'config')
    await run(id, ['--git-dir', directory, 'symbolic-ref', 'HEAD', `refs/heads/${settings.defaultBranch}`])
    await run(id, ['config', '--file', config, 'receive.maxInputSize', `${settings.pushLimitBytes}`])
    await run(id, ['config', '--file', config, 'receive.denyNonFastForwards', `${!settings.allowForcePush}`])
    await run(id, ['config', '--file', config, 'receive.denyDeletes', 'false'])
    await run(id, ['config', '--file', config, 'core.logAllRefUpdates', 'false'])
  }
  const withPageSlot = async <Value>(signal: AbortSignal, work: () => Promise<Value>): Promise<Value> => {
    const release = await runtime.pools.pages.acquire(false, SLOT_WAIT_MS, signal)
    if (release === null) throw httpError(503, 'busy', { 'Retry-After': '10' })
    try {
      return await work()
    } finally {
      release()
    }
  }
  const checkVolume = (): void => {
    const volume = statfsSync(layout.root)
    if (volume.bavail * volume.bsize < runtime.values.limits.FORGE_MIN_FREE_BYTES) throw httpError(507, 'volume-full')
  }
  return freeze({
    configure: (record: RepositoryRecord) => configureDirectory(record.id, repositoryDirectory(layout, record.id), record),
    create: (namespace, name, settings, who, createdBy, signal) =>
      withPageSlot(signal, async () => {
        checkVolume()
        const counters = await collections.counters.get(tenant, 'instance')
        if (counters !== null && counters.value.repositories >= runtime.limits.repositories) throw httpError(409, 'instance-full')
        const id = randomBytes(16).toString('hex')
        const staged = join(layout.tmp, `${id}.git`)
        const path = `${namespace}/${name}`
        const record: RepositoryRecord = {
          schema: 1,
          id,
          namespace,
          name,
          ...settings,
          mirror: null,
          createdAt: runtime.now(),
          createdBy,
          sizeBytes: null,
          sizeMeasuredAt: null,
        }
        try {
          await run(id, ['init', '--bare', '--quiet', `--initial-branch=${settings.defaultBranch}`, staged])
          await configureDirectory(id, staged, settings)
          if ((await collections.repositories.put(tenant, path, record, null)) === null) throw httpError(409, 'repository-exists')
        } catch (error) {
          rmSync(staged, { recursive: true, force: true })
          throw error
        }
        try {
          renameSync(staged, repositoryDirectory(layout, id))
        } catch {
          const written = await collections.repositories.get(tenant, path)
          if (written !== null) await collections.repositories.delete(tenant, path, written.version)
          throw httpError(500, 'repository-not-created')
        }
        await bumpCounter(collections.counters, tenant, 'repositories', 1, null)
        await collections.refs.put(tenant, id, { schema: 1, refs: {}, overflow: false, count: null, recordedAt: runtime.now() }, null)
        await runtime.stores.audit.append(tenant, AUDIT.repository('repository.create', who, id, path, []))
        return record
      }),
    update: (record, changes, version, who, signal) =>
      withPageSlot(signal, async () => {
        const next: RepositoryRecord = { ...record, ...changes }
        const changed = (['visibility', 'defaultBranch', 'description', 'pushLimitBytes', 'allowForcePush'] as const).filter(
          (member) => changes[member] !== undefined && changes[member] !== record[member]
        )
        if (changed.some((member) => member === 'defaultBranch' || member === 'pushLimitBytes' || member === 'allowForcePush')) {
          await configureDirectory(record.id, repositoryDirectory(layout, record.id), next)
        }
        const written = await collections.repositories.put(tenant, `${record.namespace}/${record.name}`, next, version)
        if (written === null) throw httpError(409, 'repository-changed')
        await runtime.stores.audit.append(
          tenant,
          AUDIT.repository('repository.update', who, record.id, `${record.namespace}/${record.name}`, changed)
        )
        return next
      }),
    setMirror: async (record, mirror, version) => {
      const next: RepositoryRecord = { ...record, mirror }
      if ((await collections.repositories.put(tenant, `${record.namespace}/${record.name}`, next, version)) === null)
        throw httpError(409, 'repository-changed')
      return next
    },
    delete: async (record, version, who, signal) => {
      const release = await locks.acquire(record.id, LOCK_WAIT_MS, signal)
      if (release === null) throw httpError(409, 'repository-busy')
      try {
        git.close(record.id)
        if (transfers.count(record.id) > 0 || git.inFlight(record.id) > 0) {
          git.reopen(record.id)
          throw httpError(409, 'repository-busy')
        }
        const path = `${record.namespace}/${record.name}`
        for (const collection of [collections.collaborators, collections.hooks]) {
          let page = await collection.list(tenant, { prefix: `${record.id}/`, limit: 200 })
          while (page.data.length > 0) {
            for (const entry of page.data) {
              if (collection === collections.collaborators) {
                const reverse = await collections.profileAccess.get(tenant, `${entry.id.slice(record.id.length + 1)}/${record.id}`)
                if (reverse !== null) await collections.profileAccess.delete(tenant, reverse.id, reverse.version)
              }
              await collection.delete(tenant, entry.id, entry.version)
            }
            page = await collection.list(tenant, { prefix: `${record.id}/`, limit: 200 })
          }
        }
        for (const collection of [collections.refs, collections.mirrorState]) {
          const document = await collection.get(tenant, record.id)
          if (document !== null) await collection.delete(tenant, record.id, document.version)
        }
        if (!(await collections.repositories.delete(tenant, path, version))) throw httpError(409, 'repository-changed')
        renameSync(repositoryDirectory(layout, record.id), join(layout.trash, `${record.id}-${runtime.now()}.git`))
        await bumpCounter(collections.counters, tenant, 'repositories', -1, null)
        await runtime.stores.audit.append(tenant, AUDIT.repository('repository.delete', who, record.id, path, []))
      } finally {
        release()
      }
    },
  })
}
