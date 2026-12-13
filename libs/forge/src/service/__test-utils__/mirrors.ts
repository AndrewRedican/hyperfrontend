import type { ScheduleOptions, ServiceEvent } from '@hyperfrontend/server'
import type { OutboundRoute } from '../git/env'
import type { BufferedCall, GitResult } from '../git/run'
import type { MirrorStateDocument } from '../mirror/state'
import type { MirrorSetting, RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime, ForgeStores } from '../runtime'
import type { ForgeSettings } from '../settings'
import type { GitClient } from './git-client'
import type { GitRemote, GitRemoteSetup } from './git-remote'
import type { HandClock } from './service'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { SYSTEM_CLOCK } from '../clock'
import { prepareDataDirectory, repositoryDirectory } from '../data-dir'
import { defaultKillTree } from '../git/end'
import { createGitRunner } from '../git/run'
import { createPool } from '../git/slots'
import { createJobs } from '../jobs'
import { mirrorPullSchedule } from '../mirror/pull'
import { mirrorPushSchedule, wakeMirrorPush } from '../mirror/push'
import { refsRecorder } from '../pushes/record'
import { registryCollections } from '../registry/documents'
import { createWriteLocks } from '../registry/lock'
import { gitClient } from './git-client'
import { gitRemote } from './git-remote'
import { SETTINGS } from './service'
import { memoryStores } from './stores'

/** The id of the bench's first repository. */
export const MIRRORED_ID = 'a'.repeat(32)

/** The name of the bench's credential, as a mirror names it. */
export const CREDENTIAL = 'remote'

/** The user name of the bench's credential. */
export const CREDENTIAL_USER = 'mirror-user'

/** The secret of the bench's credential. */
export const CREDENTIAL_SECRET = 'a-mirror-secret-of-16+'

/** The `Authorization` header a remote that asks for the bench's credential expects. */
export const CREDENTIAL_HEADER = `Basic ${Buffer.from(`${CREDENTIAL_USER}:${CREDENTIAL_SECRET}`).toString('base64')}`

/** Runs one buffered Git call in place of the bench's runner, with the runner's own way at hand. */
export type GitStandIn = (call: BufferedCall, real: (call: BufferedCall) => Promise<GitResult>) => Promise<GitResult>

/** What a spec may change about the bench. */
export interface MirrorBenchSetup {
  /** An empty directory of the spec's: the data directory, the remote's repositories, a working tree and the client's home are made in it. */
  readonly root: string
  /** What differs from a remote that serves anyone. */
  readonly remote?: Omit<GitRemoteSetup, 'root'>
  /** Settings laid over the bench's own, given the remote's origin: that origin as the one outbound, and one credential for it. */
  readonly settings?: (origin: string) => Partial<ForgeSettings>
  /** The held secrets by variable; the credential's own when omitted. */
  readonly held?: Readonly<Record<string, string | null>>
  /** `FORGE_BACKGROUND_TIMEOUT`, in milliseconds; 600,000 when omitted. */
  readonly backgroundTimeoutMs?: number
  /** `FORGE_MIN_FREE_BYTES`; 0 when omitted. */
  readonly minFreeBytes?: number
  /** The route of the calls that contact a remote, given the remote's origin; none when omitted. */
  readonly route?: (origin: string) => OutboundRoute
  /** Runs each buffered Git call in place of the runner; the runner itself when omitted. */
  readonly git?: GitStandIn
}

/** What a spec switches about the instance the bench stands in for. */
export interface MirrorBenchState {
  /** Whether the instance holds its lease. */
  held: boolean
}

/** Both mirror workers over real Git, a Git remote on the loopback interface, memory stores and a hand clock. */
export interface MirrorBench {
  /** The runtime the workers were built on. */
  readonly runtime: ForgeRuntime
  /** The registry's parts the workers use: its collections, its locks and its queues. */
  readonly registry: Registry
  /** The stores. */
  readonly stores: ForgeStores
  /** The remote. */
  readonly remote: GitRemote
  /** A Git client of the spec's own. */
  readonly client: GitClient
  /** The working tree the spec writes its history in, on the branch `main`. */
  readonly work: string
  /** Wall time, in milliseconds; a spec moves it by hand. */
  readonly clock: HandClock
  /** Every event the workers reported. */
  readonly events: ServiceEvent[]
  /** Every buffered Git call the instance made, in order. */
  readonly calls: BufferedCall[]
  /** What a spec switches: the instance's lease. */
  readonly state: MirrorBenchState
  /** The schedule that pulls. */
  readonly pull: ScheduleOptions
  /** The schedule that pushes. */
  readonly push: ScheduleOptions
  /** The URL the remote serves a repository at. */
  url(name: string): string
  /** Makes an empty bare repository in the remote and answers its directory. */
  remoteRepository(name: string): string
  /** Writes a repository's record at `acme/<name>` and makes its empty bare repository in the data directory. */
  repository(name: string, mirror: MirrorSetting | null, id?: string): Promise<RepositoryRecord>
  /** The directory of a repository of the instance. */
  directory(id: string): string
  /** Makes a commit in the working tree and answers its object id. */
  commit(message: string): string
  /** Sends refs from the working tree into a bare repository by its path, forced, without any server. */
  send(directory: string, ...refspecs: string[]): void
  /** Reads a bare repository's branches and tags, by name. */
  refs(directory: string): Readonly<Record<string, string>>
  /** Runs one turn of a schedule, under a signal of the spec's when given. */
  turn(schedule: ScheduleOptions, signal?: AbortSignal): Promise<void>
  /** Asks for one run of a repository's push mirror, as a recorded push does. */
  wake(record: RepositoryRecord): Promise<void>
  /** Reads a repository's stored mirror state, or `null` when none is stored. */
  stateOf(id: string): Promise<MirrorStateDocument | null>
  /** The codes of the failures reported, in order. */
  codes(): string[]
  /** The audit's records, each as its action and its detail. */
  actions(): Promise<(readonly [string, unknown])[]>
  /** Settles once the background slot was asked for that many times, counted from 1. */
  slotAsked(count: number): Promise<void>
}

/** Someone waiting for a count of requests for the background slot. */
interface SlotAsker {
  /** How many requests it waits for. */
  readonly count: number
  /** Settles the wait. */
  readonly settle: () => void
}

/**
 * Builds both mirror workers over what a running instance gives them, with real Git on both sides: a data directory whose repositories
 * the instance's own runner reads and writes, a Git remote on the loopback interface, a working tree to write history in, memory stores
 * and a hand clock. A spec drives single turns: no schedule runs and no timer of the system's is waited for.
 *
 * @param setup - The spec's directory, and what differs from the bench's own.
 * @returns The workers' schedules with everything they touch.
 *
 * @example One pull of a repository the remote serves
 * ```typescript
 * const bench = await mirrorBench({ root: temp.path })
 * bench.send(bench.remoteRepository('widgets'), `${bench.commit('one')}:refs/heads/main`)
 * await bench.repository('widgets', { direction: 'pull', url: bench.url('widgets'), credential: null })
 * await bench.turn(bench.pull)
 * ```
 */
export async function mirrorBench(setup: MirrorBenchSetup): Promise<MirrorBench> {
  const clock: HandClock = { now: 1765238400000 }
  const state: MirrorBenchState = { held: true }
  const events: ServiceEvent[] = []
  const calls: BufferedCall[] = []
  const paths = { data: join(setup.root, 'data'), remote: join(setup.root, 'remote'), home: join(setup.root, 'client') }
  for (const directory of [paths.data, paths.home]) mkdirSync(directory, { recursive: true })
  const remote = await gitRemote({ ...setup.remote, root: paths.remote })
  const client = gitClient(paths.home)
  const work = join(setup.root, 'work')
  const told = (outcome: ReturnType<GitClient['local']>): string => {
    if (outcome.code !== 0) throw createError(`a Git call of the bench failed with ${outcome.code}: ${outcome.stderr}`)
    return outcome.stdout
  }
  told(client.local(['init', '--quiet', '--initial-branch=main', work], setup.root))
  const settings: ForgeSettings = {
    ...SETTINGS,
    outbound: [remote.origin],
    credentials: [{ name: CREDENTIAL, variable: 'FORGE_CREDENTIAL_REMOTE', origin: remote.origin, username: CREDENTIAL_USER }],
    ...setup.settings?.(remote.origin),
  }
  const layout = prepareDataDirectory(paths.data)
  const report = (event: ServiceEvent): void => void events.push(event)
  const runner = createGitRunner({
    command: ['git'],
    layout,
    inherited: process.env,
    outbound: setup.route?.(remote.origin) ?? { proxy: null, caFile: null },
    platform: process.platform,
    killTree: defaultKillTree(process.env['SystemRoot']),
    clock: SYSTEM_CLOCK,
    report,
  })
  const stores = memoryStores(() => clock.now)
  const background = createPool(1, SYSTEM_CLOCK)
  let asked = 0
  const askers: SlotAsker[] = []
  const held = setup.held ?? { FORGE_CREDENTIAL_REMOTE: CREDENTIAL_SECRET }
  const runtime = {
    tenant: 'forge',
    settings,
    values: {
      held: fromEntries(entries(held).map(([variable, value]) => [variable, value === null ? null : { reveal: () => value }])),
      time: { FORGE_BACKGROUND_TIMEOUT: setup.backgroundTimeoutMs ?? 600000, FORGE_MIRROR_PULL_EVERY: 60000, FORGE_HOOK_RETRY_BASE: 30000 },
      limits: { FORGE_MIN_FREE_BYTES: setup.minFreeBytes ?? 0 },
      http: { FORGE_ORIGIN: 'https://forge.acme.example' },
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
    lease: { held: () => state.held },
    clock: SYSTEM_CLOCK,
    now: () => clock.now,
    report,
  } as unknown as ForgeRuntime
  const collections = registryCollections(stores.metadata)
  const jobs = createJobs(stores.jobs, runtime.tenant)
  const registry = { collections, locks: createWriteLocks(SYSTEM_CLOCK), jobs } as unknown as Registry
  const directory = (id: string): string => repositoryDirectory(layout, id)
  const bare = (target: string): string => {
    told(client.local(['init', '--quiet', '--bare', '--initial-branch=main', target], setup.root))
    return target
  }
  return {
    runtime,
    registry,
    stores,
    remote,
    client,
    work,
    clock,
    events,
    calls,
    state,
    pull: mirrorPullSchedule(runtime, registry, refsRecorder(runtime, registry)),
    push: mirrorPushSchedule(runtime, registry),
    url: (name) => `${remote.origin}/${name}.git`,
    remoteRepository: (name) => bare(join(paths.remote, `${name}.git`)),
    repository: async (name, mirror, id = MIRRORED_ID) => {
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
        mirror,
        createdAt: 0,
        createdBy: 'command',
        sizeBytes: null,
        sizeMeasuredAt: null,
      }
      bare(directory(id))
      await collections.repositories.put(runtime.tenant, `acme/${name}`, record, null)
      return record
    },
    directory,
    commit: (message) => {
      client.commit(work, { [`${message}.txt`]: message }, message)
      return told(client.local(['rev-parse', 'HEAD'], work)).trim()
    },
    send: (target, ...refspecs) => void told(client.local(['push', '--quiet', '--force', target, ...refspecs], work)),
    refs: (target) =>
      fromEntries(
        told(
          client.local(['--git-dir', target, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads/', 'refs/tags/'], setup.root)
        )
          .split(/\r?\n/)
          .filter((line) => line !== '')
          .map((line) => line.split(' ') as [string, string])
      ),
    turn: async (schedule, signal = new AbortController().signal) => {
      await schedule.turn({ signal, annotate: () => undefined })
    },
    wake: (record) => wakeMirrorPush(runtime, jobs, record),
    stateOf: async (id) => ((await collections.mirrorState.get(runtime.tenant, id))?.value as MirrorStateDocument | undefined) ?? null,
    codes: () => events.flatMap((event) => (event.type === 'failure' ? [event.code] : [])),
    actions: async () => (await stores.audit.read(runtime.tenant)).data.map((entry) => [entry.action, entry.detail] as const),
    slotAsked: (count) =>
      createPromise<void>((settle) => {
        if (asked >= count) settle()
        else askers.push({ count, settle })
      }),
  }
}
