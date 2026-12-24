import type { DataLayout } from '../data-dir'
import type { GitResult, GitRunner } from '../git/run'
import type { BackupManifest, ManifestRepository, StoredObject } from './set'
import type { BackupStore } from './store'
import { createHash } from 'node:crypto'
import { createWriteStream, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { SYSTEM_CLOCK } from '../clock'
import {
  dataLayout,
  isRestoring,
  layDataDirectory,
  markRestoring,
  repositoryDirectory,
  unmarkRestoring,
  writeInstanceMark,
} from '../data-dir'
import { defaultKillTree } from '../git/end'
import { createGitRunner } from '../git/run'
import { checkGitVersion } from '../git/version'
import { countersCollection, LEASE_NAME } from '../instance'
import { openDefaultStores, unheard } from '../open-stores'
import { DEFAULT_TENANT } from '../settings'
import { dropTokens, endSessions } from './restore-credentials'
import { everyObject, fetchManifest, headsDigest, SET_ID, SET_KEYS, setsOf } from './set'

/** What a restore is given. */
export interface RestoreOptions {
  /** Where the backups are. */
  readonly store: BackupStore
  /** A set id, or `latest`: the newest complete set. */
  readonly set: string
  /** The data directory to create: absent, or an empty directory. */
  readonly target: string
  /** How Git is started, as `ForgeOptions.git`: the command and the arguments put before Git's own. `['git']` when omitted. */
  readonly git?: readonly [string, ...string[]]
  /** The tenant of the instance the set came from, whose lease entry is deleted; `forge` when omitted. */
  readonly tenant?: string
  /**
   * What becomes of the access tokens in the set's database. `keep`, when omitted, restores them as the set holds them, so one revoked
   * after the backup works again until it is revoked again. `drop` deletes every one, and each person makes new ones. A set without a
   * database holds no token, so neither word changes anything there.
   */
  readonly tokens?: 'keep' | 'drop'
}

/** One repository a restore brought back. */
export interface RestoredRepository {
  /** Its path, `<namespace>/<name>`, as the set's manifest names it. */
  readonly path: string
  /** The refs it holds. */
  readonly refs: number
  /** Always `match`: its refs are those the set recorded, or the restore would have failed. */
  readonly heads: 'match'
}

/** What was restored. */
export interface RestoreSummary {
  /** The set's id. */
  readonly set: string
  /** Every repository of the set, in the manifest's order. */
  readonly repositories: readonly RestoredRepository[]
  /** `absent` for a set made on stores that cannot copy themselves, whose database the consumer restores itself. */
  readonly database: 'restored' | 'absent'
}

// note: A restore has no caller to cut it short, so its store calls are given the signal of a controller that never aborts.
const NEVER = /*#__PURE__*/ new AbortController()

// note: The longest one Git call of a restore may take, the default bound of a bundle; and the most output kept of a call that prints little, and of a listing of refs.
const CALL_MS = 1800000
const QUIET_BYTES = 65536
const REFS_BYTES = 268435456

/**
 * Downloads an object of a set to a new file, checking its size and its SHA-256 against what the manifest says while it is read, so no
 * more than the size announced is ever written. The key is the one the set's layout gives the object: a manifest that names another is
 * refused, so no key of its own choosing is ever read.
 *
 * @param store - The backup store.
 * @param key - The object's key by the set's layout.
 * @param object - The object as the manifest names it.
 * @param file - The file to write, which must not exist.
 */
async function download(store: BackupStore, key: string, object: StoredObject, file: string): Promise<void> {
  if (object.key !== key) throw createError(`the set's manifest names another object where ${key} belongs`)
  const stream = await store.get(key, NEVER.signal)
  if (stream === null) throw createError(`the set names an object the backup store does not hold: ${key}`)
  const differs = `the object ${key} is not what the set's manifest says: its size or its SHA-256 differs`
  const hash = createHash('sha256')
  let size = 0
  const measure = new Transform({
    transform: (chunk: Buffer, _encoding, pass) => {
      size += chunk.length
      if (size > object.size) {
        pass(createError(differs))
        return
      }
      hash.update(chunk)
      pass(null, chunk)
    },
  })
  await pipeline(stream, measure, createWriteStream(file, { flags: 'wx', mode: 0o600 }))
  if (size !== object.size || hash.digest('hex') !== object.sha256) throw createError(differs)
}

/**
 * Finds the manifest of the set a restore names.
 *
 * @param store - The backup store.
 * @param set - A set id, or `latest`.
 * @returns The manifest of that set, or of the newest set that has one.
 */
async function manifestOf(store: BackupStore, set: string): Promise<BackupManifest> {
  if (set !== 'latest' && !SET_ID.test(set)) throw createError('the set must be a set id of 17 digits, or latest')
  const named =
    set === 'latest' ? setsOf(await everyObject(store, SET_KEYS.manifests, NEVER.signal), SET_KEYS.manifests, '.json').at(-1)?.[0] : set
  if (named === undefined) throw createError('the backup store holds no complete set')
  const manifest = await fetchManifest(store, named, NEVER.signal)
  if (manifest === null)
    throw createError(`the set ${named} has no manifest that can be read: it is incomplete, damaged, or not in this store`)
  return manifest
}

/**
 * Restores one repository of a set: an empty bare repository whose `HEAD` names the default branch, then, for a repository that has a
 * bundle, the bundle downloaded and checked, verified by Git, fetched ref for ref, checked by `fsck`, and its refs compared with the
 * digest the set recorded.
 *
 * @param store - The backup store.
 * @param git - The Git runner of the target.
 * @param layout - The target's layout.
 * @param set - The set's id.
 * @param entry - The repository as the manifest names it.
 * @returns What was restored of it.
 */
async function restoreRepository(
  store: BackupStore,
  git: GitRunner,
  layout: DataLayout,
  set: string,
  entry: ManifestRepository
): Promise<RestoredRepository> {
  const directory = repositoryDirectory(layout, entry.id)
  const told = async (failure: string, args: readonly string[], capBytes = QUIET_BYTES): Promise<GitResult> => {
    const result = await git.run({ args, repository: null, timeoutMs: CALL_MS, capBytes })
    if (result.code !== 0) throw createError(`${failure} of repository ${entry.id}`)
    return result
  }
  await told('git could not make the directory', ['init', '--quiet', '--bare', `--initial-branch=${entry.defaultBranch}`, directory])
  if (entry.bundle === null) return freeze({ path: entry.path, refs: 0, heads: 'match' })
  const bundle = join(layout.tmp, `${entry.id}.bundle`)
  await download(store, SET_KEYS.bundle(set, entry.id), entry.bundle, bundle)
  // why: Git verifies a bundle against a repository, whose objects a bundle may ask for; this one asks for none, so the empty one serves
  await told('git refused the bundle', ['--git-dir', directory, 'bundle', 'verify', '--quiet', bundle])
  // why: every ref is fetched to its own name, which keeps the refs under `refs/remotes/` that a mirroring clone would drop
  await told('git could not fetch the bundle', [
    '--git-dir',
    directory,
    'fetch',
    '--quiet',
    '--no-write-fetch-head',
    bundle,
    '+refs/*:refs/*',
  ])
  await told('git fsck found a fault in the objects', ['--git-dir', directory, 'fsck', '--no-progress', '--no-dangling'])
  const refs = (
    await told('git could not list the refs', ['--git-dir', directory, 'for-each-ref', '--format=%(objectname) %(refname)'], REFS_BYTES)
  ).stdout.toString('utf8')
  if (headsDigest(refs) !== entry.heads) throw createError(`the restored refs of repository ${entry.id} are not those the set recorded`)
  rmSync(bundle)
  return freeze({ path: entry.path, refs: refs.split(/\r?\n/).filter((line) => line !== '').length, heads: 'match' })
}

/**
 * Restores a set's database: downloaded and checked, put in place, its lease entry deleted so that an instance started on the target
 * takes the lease at once and never waits out the one its original held, the sessions of everyone it knows ended, its tokens deleted when
 * the restore drops them, and the target bound to the instance the database names.
 *
 * @param options - What the restore was given.
 * @param layout - The target's layout.
 * @param set - The set's id.
 * @param object - The database's copy as the manifest names it.
 */
async function restoreDatabase(options: RestoreOptions, layout: DataLayout, set: string, object: StoredObject): Promise<void> {
  const { store, tenant = DEFAULT_TENANT } = options
  const staged = join(layout.tmp, 'forge.db')
  await download(store, SET_KEYS.database(set), object, staged)
  renameSync(staged, join(layout.root, 'forge.db'))
  const stores = openDefaultStores(layout.root, unheard)
  try {
    await stores.keyValue.delete(tenant, `lease/${LEASE_NAME}`)
    const counters = await countersCollection(stores.metadata).get(tenant, 'instance')
    if (counters === null) throw createError(`the set's database holds no instance of the tenant ${tenant}`)
    await endSessions(stores, tenant)
    if (options.tokens === 'drop') await dropTokens(stores, tenant)
    writeInstanceMark(layout, { tenant, instance: counters.value.instance })
  } finally {
    await stores.close()
  }
}

/**
 * Restores a set into a target that holds nothing but the mark of a running restore.
 *
 * @param options - What the restore was given.
 * @param manifest - The set's manifest.
 * @param target - The target, as an absolute path.
 * @returns What was restored.
 */
async function restoreInto(options: RestoreOptions, manifest: BackupManifest, target: string): Promise<RestoreSummary> {
  const layout = layDataDirectory(target)
  const git = createGitRunner({
    command: options.git ?? ['git'],
    layout,
    inherited: process.env,
    outbound: { proxy: null, caFile: null },
    platform: process.platform,
    killTree: defaultKillTree(process.env['SystemRoot']),
    clock: SYSTEM_CLOCK,
    report: unheard,
  })
  await checkGitVersion(git)
  const repositories: RestoredRepository[] = []
  for (const entry of manifest.repositories) repositories.push(await restoreRepository(options.store, git, layout, manifest.set, entry))
  if (manifest.database !== null) await restoreDatabase(options, layout, manifest.set, manifest.database)
  return freeze({ set: manifest.set, repositories, database: manifest.database === null ? 'absent' : 'restored' })
}

/**
 * Restores a backup set into a new data directory, which an instance is then pointed at. The target must be absent or an empty
 * directory: a restore never writes into a data directory a Forge runs on. The set must be complete, which is to say it has its
 * manifest; nothing of the manifest is trusted, and every object is checked against the size and the SHA-256 it names before Git or the
 * database reads it. Each repository is restored from its bundle ref for ref, so the refs under `refs/remotes/` survive, checked by
 * `fsck`, and compared with the refs the set recorded. With the database come the registry, the profiles, the tokens' digests, the
 * queued jobs and the instance's id; the lease its original held is deleted. A set made on stores that cannot copy themselves holds no
 * database, and the consumer restores its own stores. No repository configuration is written: the instance applies it at its boot. It
 * runs as the user the service will run as, since Git refuses a repository another user owns. An instance started on a restored copy
 * beside its original runs with `FORGE_OUTBOUND=off`: the database holds the original's queued deliveries and mirror runs.
 *
 * A restored database is the past, and what was undone since the backup is back: a collaborator removed, a repository made private or
 * deleted, a hook or a mirror taken away, a token revoked. The sessions of everyone with a profile in the set are ended, so a cookie
 * signed out of after the backup opens nothing; someone who first signed in after the backup has no profile in it, and a new key in
 * `FORGE_SESSION_KEYS`, without the old one, is what ends theirs. Tokens are kept unless `tokens` is `drop`: revoke again those that were
 * revoked since. A set holds neither the settings nor any secret of the environment, so an instance on the target is given its own.
 *
 * The first file written into the target says that a restore is running, and it is the last thing removed. A restore that fails leaves
 * the target an empty directory. One whose process is ended leaves that file, and then no instance starts on the directory, no token is
 * written into it and no restore goes into it until it is emptied; so it is even when the process was ended after the last write and
 * before the removal, since nothing tells that directory from a partial one. A restore refused before it writes, for its options, its
 * target or its set, makes no target.
 *
 * @param options - The store, the set, the target, what becomes of the tokens, and the `git` executable and the tenant when they are not the defaults.
 * @returns The set, each repository with its refs, and whether a database was restored.
 * @throws {Error} One sentence that says what was refused: a `tokens` that is neither word, a target that holds files or an unfinished restore, a set that is no id, a store without a complete set, a set without a manifest, an object that is missing, misnamed or differs, a bundle Git refuses, refs that differ.
 *
 * @example The newest set of a directory of backups, into a new data directory
 * ```typescript
 * import { directoryBackupStore, restoreForge } from '@hyperfrontend/forge/service'
 *
 * const summary = await restoreForge({ store: directoryBackupStore('/mnt/backups/forge'), set: 'latest', target: '/var/lib/forge-restored' })
 * // { set: '20261207020000000', repositories: [{ path: 'acme/widgets', refs: 12, heads: 'match' }], database: 'restored' }
 * ```
 */
export async function restoreForge(options: RestoreOptions): Promise<RestoreSummary> {
  // why: a misspelt word that was read as keep would leave a revoked token working
  if (options.tokens !== undefined && options.tokens !== 'keep' && options.tokens !== 'drop')
    throw createError('tokens must be keep or drop')
  const target = resolve(options.target)
  const layout = dataLayout(target)
  if (isRestoring(layout)) {
    throw createError(
      'the target holds a restore that has not finished: if none is running, delete what it holds, or restore into another directory'
    )
  }
  const found = statSync(target, { throwIfNoEntry: false })
  if (found !== undefined && !(found.isDirectory() && readdirSync(target).length === 0)) {
    throw createError('the target holds files; restore into an empty directory')
  }
  const manifest = await manifestOf(options.store, options.set)
  mkdirSync(target, { recursive: true, mode: 0o700 })
  markRestoring(layout)
  return restoreInto(options, manifest, target).then(
    (summary) => {
      unmarkRestoring(layout)
      return summary
    },
    (error: unknown) => {
      // why: a target with some repositories and no database, or a database and no mark, would start as an instance that lost data; the mark of the restore goes last, for a process ended while it deletes
      for (const entry of readdirSync(target).filter((name) => join(target, name) !== layout.incomplete)) {
        rmSync(join(target, entry), { recursive: true, force: true })
      }
      unmarkRestoring(layout)
      throw error
    }
  )
}
