import type { ServiceEvent } from '@hyperfrontend/server'
import type { Backups } from '../backup/run'
import type { BackupManifest } from '../backup/set'
import type { BackupStore } from '../backup/store'
import type { BufferedCall } from '../git/run'
import type { RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime, ForgeStores } from '../runtime'
import type { ResolvedLimits } from '../settings'
import type { GitClient } from './git-client'
import type { GitStandIn } from './mirrors'
import type { HandClock } from './service'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createBackups } from '../backup/run'
import { everyObject, fetchManifest, SET_KEYS, setsOf } from '../backup/set'
import { directoryBackupStore } from '../backup/store'
import { SYSTEM_CLOCK } from '../clock'
import { prepareDataDirectory, repositoryDirectory } from '../data-dir'
import { defaultKillTree } from '../git/end'
import { createGitRunner } from '../git/run'
import { createPool } from '../git/slots'
import { registryCollections } from '../registry/documents'
import { limitsOf } from '../settings'
import { gitClient } from './git-client'
import { SETTINGS } from './service'
import { memoryStores } from './stores'

/** What a spec may change about the bench. */
export interface BackupBenchSetup {
  /** An empty directory of the spec's: the data directory, the backups, a working tree and the client's home are made in it. */
  readonly root: string
  /** Runs each buffered Git call in place of the runner; the runner itself when omitted. */
  readonly git?: GitStandIn
  /** Wraps the directory store the sets are written to; the store itself when omitted. */
  readonly store?: (inner: BackupStore) => BackupStore
  /** Whether the stores can copy themselves; they can when omitted, and the copy is the text `database`. */
  readonly copies?: boolean
  /** The stores, in place of memory stores: real ones whose `backup` is their own. */
  readonly stores?: ForgeStores
  /** Limits laid over the defaults. */
  readonly limits?: Partial<ResolvedLimits>
  /** `FORGE_MIN_FREE_BYTES`; 0 when omitted. */
  readonly minFreeBytes?: number
}

/** What a spec switches about the instance the bench stands in for. */
export interface BackupBenchState {
  /** Whether the instance holds its lease. */
  held: boolean
  /** How often the lease was renewed. */
  renewed: number
}

/** The backups over real Git, a directory store, memory stores and a hand clock. */
export interface BackupBench {
  /** The runtime the backups were built on. */
  readonly runtime: ForgeRuntime
  /** The stores. */
  readonly stores: ForgeStores
  /** The store the sets are written to, as the backups were given it. */
  readonly store: BackupStore
  /** The directory the sets are written in. */
  readonly target: string
  /** A Git client of the spec's own. */
  readonly client: GitClient
  /** The working tree the spec writes its history in, on the branch `main`. */
  readonly work: string
  /** Wall time, in milliseconds; a spec moves it by hand. */
  readonly clock: HandClock
  /** Every event reported. */
  readonly events: ServiceEvent[]
  /** Every buffered Git call the instance made, in order. */
  readonly calls: BufferedCall[]
  /** What a spec switches: the lease. */
  readonly state: BackupBenchState
  /** The backups. */
  readonly backups: Backups
  /** Writes a repository's record at `acme/<name>` and makes its empty bare repository in the data directory. */
  repository(name: string, id: string, changes?: Partial<RepositoryRecord>): Promise<RepositoryRecord>
  /** The directory of a repository of the instance. */
  directory(id: string): string
  /** Makes a commit in the working tree and answers its object id. */
  commit(message: string): string
  /** Sends refs from the working tree into a bare repository by its path, forced, without any server. */
  send(directory: string, ...refspecs: string[]): void
  /** Runs one turn of the schedule, under a signal of the spec's when given. */
  turn(signal?: AbortSignal): Promise<void>
  /** The codes of the failures reported, in order. */
  codes(): string[]
  /** Every key the directory holds, in key order. */
  keys(): Promise<string[]>
  /** The manifests the directory holds, oldest set first. */
  manifests(): Promise<BackupManifest[]>
  /** Settles once the background slot was asked for that many times, counted from 1. */
  slotAsked(count: number): Promise<void>
  /** The audit's records, each as its action, its target and its detail. */
  actions(): Promise<(readonly [string, unknown, unknown])[]>
}

/** Someone waiting for a count of requests for the background slot. */
interface SlotAsker {
  /** How many requests it waits for. */
  readonly count: number
  /** Settles the wait. */
  readonly settle: () => void
}

/**
 * Builds the backups over what a running instance gives them, with real Git: a data directory whose repositories the instance's own
 * runner bundles, a directory store beside it, a working tree to write history in, memory stores and a hand clock. A spec drives single
 * turns: no schedule runs and no timer of the system's is waited for.
 *
 * @param setup - The spec's directory, and what differs from the bench's own.
 * @returns The backups with everything they touch.
 *
 * @example One set of one repository
 * ```typescript
 * const bench = await backupBench({ root: temp.path })
 * await bench.repository('widgets', 'a'.repeat(32))
 * bench.send(bench.directory('a'.repeat(32)), `${bench.commit('one')}:refs/heads/main`)
 * await bench.turn()
 * ```
 */
export async function backupBench(setup: BackupBenchSetup): Promise<BackupBench> {
  const clock: HandClock = { now: 1765238400000 }
  const state: BackupBenchState = { held: true, renewed: 0 }
  const events: ServiceEvent[] = []
  const calls: BufferedCall[] = []
  const paths = { data: join(setup.root, 'data'), home: join(setup.root, 'client'), target: join(setup.root, 'backups') }
  for (const directory of [paths.data, paths.home]) mkdirSync(directory, { recursive: true })
  const client = gitClient(paths.home)
  const work = join(setup.root, 'work')
  const told = (outcome: ReturnType<GitClient['local']>): string => {
    if (outcome.code !== 0) throw createError(`a Git call of the bench failed with ${outcome.code}: ${outcome.stderr}`)
    return outcome.stdout
  }
  told(client.local(['init', '--quiet', '--initial-branch=main', work], setup.root))
  const layout = prepareDataDirectory(paths.data)
  const report = (event: ServiceEvent): void => void events.push(event)
  const runner = createGitRunner({
    command: ['git'],
    layout,
    inherited: process.env,
    outbound: { proxy: null, caFile: null },
    platform: process.platform,
    killTree: defaultKillTree(process.env['SystemRoot']),
    clock: SYSTEM_CLOCK,
    report,
  })
  const stores: ForgeStores = setup.stores ?? {
    ...memoryStores(() => clock.now),
    ...(setup.copies === false ? {} : { backup: async (target: string) => writeFileSync(target, 'database') }),
  }
  const inner = directoryBackupStore(paths.target)
  const background = createPool(1, SYSTEM_CLOCK)
  let asked = 0
  const askers: SlotAsker[] = []
  const open = new AbortController().signal
  const store = setup.store?.(inner) ?? inner
  const runtime = {
    tenant: 'forge',
    settings: SETTINGS,
    limits: { ...limitsOf(SETTINGS), ...setup.limits },
    values: {
      time: { FORGE_BACKGROUND_TIMEOUT: 600000, FORGE_BUNDLE_TIMEOUT: 1800000, FORGE_BACKUP_EVERY: 86400000 },
      limits: { FORGE_MIN_FREE_BYTES: setup.minFreeBytes ?? 0 },
    },
    layout,
    stores,
    git: {
      ...runner,
      run: (call: BufferedCall) => {
        calls.push(call)
        return setup.git === undefined ? runner.run(call) : setup.git(call, runner.run)
      },
    },
    pools: {
      background: {
        ...background,
        acquire: (...given: Parameters<typeof background.acquire>) => {
          asked += 1
          for (const asker of askers.filter((entry) => entry.count === asked)) asker.settle()
          return background.acquire(...given)
        },
      },
    },
    lease: {
      held: () => state.held,
      renew: async () => {
        state.renewed += 1
      },
    },
    clock: SYSTEM_CLOCK,
    now: () => clock.now,
    report,
    signal: new AbortController().signal,
  } as unknown as ForgeRuntime
  const collections = registryCollections(stores.metadata)
  const backups = createBackups(runtime, { collections } as unknown as Registry, store)
  const directory = (id: string): string => repositoryDirectory(layout, id)
  return {
    runtime,
    stores,
    store,
    target: paths.target,
    client,
    work,
    clock,
    events,
    calls,
    state,
    backups,
    repository: async (name, id, changes = {}) => {
      const record: RepositoryRecord = {
        schema: 1,
        id,
        namespace: 'acme',
        name,
        visibility: 'private',
        defaultBranch: 'main',
        description: null,
        pushLimitBytes: 1048576,
        allowForcePush: false,
        mirror: null,
        createdAt: 0,
        createdBy: 'command',
        sizeBytes: null,
        sizeMeasuredAt: null,
        ...changes,
      }
      told(client.local(['init', '--quiet', '--bare', '--initial-branch=main', directory(id)], setup.root))
      await collections.repositories.put(runtime.tenant, `acme/${name}`, record, null)
      return record
    },
    directory,
    commit: (message) => {
      client.commit(work, { [`${message}.txt`]: message }, message)
      return told(client.local(['rev-parse', 'HEAD'], work)).trim()
    },
    send: (target, ...refspecs) => void told(client.local(['push', '--quiet', '--force', target, ...refspecs], work)),
    turn: async (signal = new AbortController().signal) => {
      await backups.schedule.turn({ signal, annotate: () => undefined })
    },
    codes: () => events.flatMap((event) => (event.type === 'failure' ? [event.code] : [])),
    keys: async () => (await everyObject(inner, '', open)).map((object) => object.key),
    manifests: async () => {
      const found: BackupManifest[] = []
      for (const [set] of setsOf(await everyObject(inner, SET_KEYS.manifests, open), SET_KEYS.manifests, '.json')) {
        found.push((await fetchManifest(inner, set, open)) as BackupManifest)
      }
      return found
    },
    slotAsked: (count) =>
      createPromise<void>((settle) => {
        if (asked >= count) settle()
        else askers.push({ count, settle })
      }),
    actions: async () => (await stores.audit.read(runtime.tenant)).data.map((entry) => [entry.action, entry.target, entry.detail] as const),
  }
}
