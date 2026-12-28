import type { Fetches, FirstPartyEvent } from './model'
import { createDate, dateParse } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { entries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/**
 * The scope every package this site tracks is published under, as a lockfile and a tarball address spell it.
 */
export const SCOPE = '@hyperfrontend/'

/**
 * How one leg of the pipeline meets the registry, as its machine's package cache makes it.
 *
 * - `cold`: nothing is restored, so every tarball an install needs is fetched.
 * - `warm`: the tarball is restored with the cache, and is fetched only when
 *   the cache was evicted or the version changed since it was saved.
 */
export type CacheState = 'cold' | 'warm'

/** How a leg's machine meets the registry for the root install, and for an install a task runs. */
export interface LegCache {
  /** The root install, which runs before any task */
  readonly root: CacheState
  /** An install a task runs in a project of its own */
  readonly nested: CacheState
}

/**
 * Each leg's cache, as the workflow's setup action leaves it.
 *
 * The action keys one cache on the operating system and every lockfile. On
 * Windows the path it names is not where npm keeps its cache, so nothing is
 * ever saved and every install is cold. On Linux the first job to finish is a
 * root-only one, so the saved cache holds the root install's tarballs and no
 * nested project's. On macOS the leg itself saves the cache, which therefore
 * holds whatever the leg installed last time.
 */
export const LEG_CACHES: Readonly<Record<string, LegCache>> = {
  windows: { root: 'cold', nested: 'cold' },
  linux: { root: 'warm', nested: 'cold' },
  macos: { root: 'warm', nested: 'warm' },
}

/** What a fetch through a cache in each state amounts to: at least, and at most, per tarball. */
const BY_CACHE: Readonly<Record<CacheState, Fetches>> = { cold: [1, 1], warm: [0, 1] }

/** One task of a run, as the run-state service records it. */
export interface RunTask {
  /** The task, as `project:target` */
  readonly id: string
  /** How far it got */
  readonly state: string
  /** How it ended, or null while it has not */
  readonly outcome: string | null
  /** When it ended, in milliseconds since the epoch, or null */
  readonly endedAt: number | null
  /** The earlier run its result was taken from, or null when it ran here */
  readonly inherited: unknown
}

/** One leg of a run, as the run-state service records it. */
export interface RunLeg {
  /** The leg's operating system */
  readonly leg: string
  /** How far it got */
  readonly state: string
  /** When its machine started, in milliseconds since the epoch, or null */
  readonly startedAt: number | null
  /** The earlier run the whole leg was taken from, or null when it ran here */
  readonly carriedFrom: unknown
}

/** What addresses one attempt of a run at the run-state service. */
export interface RunRef {
  /** The CI host the run ran on, such as `github` */
  readonly host: string
  /** The id that host gave the run */
  readonly run: string
  /** Which try of the run, counted from one */
  readonly attempt: number
}

/** One attempt of a run, as the run-state service records it. */
export interface RunAttempt {
  /** Which run and which attempt */
  readonly ref: RunRef
  /** Its legs */
  readonly legs: readonly RunLeg[]
  /** Its tasks, by leg */
  readonly tasks: Readonly<Record<string, readonly RunTask[]>>
}

/** What the repository declares about which installs take which published packages from the registry. */
export interface RepoFacts {
  /** The packages the root lockfile resolves from the registry */
  readonly root: readonly string[]
  /** For each install task, the packages its project's lockfile resolves from the registry */
  readonly installs: ReadonlyMap<string, readonly string[]>
  /**
   * For each end-to-end task, the released packages its suites install beside the tarball under test:
   * how many distinct versions of each, and how many suites name one.
   */
  readonly peers: ReadonlyMap<string, Readonly<Record<string, Fetches>>>
}

/**
 * A time in milliseconds as the ledger writes it.
 *
 * @param time - Milliseconds since the epoch
 * @returns The ISO-8601 UTC time
 */
function iso(time: number): string {
  return createDate(time).toISOString()
}

/**
 * The fetches of a run's attempt: one event for each leg's root install, one
 * for the installs its tasks ran, and one for each end-to-end task that
 * installs released packages.
 *
 * Only what executed counts. A task whose result was inherited from an
 * earlier run did not run, and neither did a leg carried from one. A task
 * that ran and did not succeed may have fetched before it stopped, so it adds
 * to the ceiling and not to the count. Installs that run side by side in one
 * job share a cache they are both still filling, so a tarball several of them
 * need is fetched once at least and once each at most.
 *
 * @param attempt - One try of a run: its legs, and the tasks each leg ran
 * @param facts - What the repository declares
 * @returns The attempt's events
 *
 * @example
 * ```typescript
 * ciEvents(attempt, facts).map((event) => event.id) // ['ci:52373986735/1/windows/root', …]
 * ```
 */
export function ciEvents(attempt: RunAttempt, facts: RepoFacts): FirstPartyEvent[] {
  const events: FirstPartyEvent[] = []
  const prefix = `ci:${attempt.ref.run}/${attempt.ref.attempt}`
  for (const leg of attempt.legs) {
    const cache = LEG_CACHES[leg.leg]
    if (cache === undefined || leg.carriedFrom !== null || leg.startedAt === null) continue
    const [count, ceiling] = BY_CACHE[cache.root]
    if (facts.root.length > 0) {
      const fetches: Record<string, Fetches> = {}
      for (const name of facts.root) fetches[name] = [count, ceiling]
      events.push({ id: `${prefix}/${leg.leg}/root`, at: iso(leg.startedAt), source: 'ci', evidence: 'inferred', fetches })
    }

    const ran = (attempt.tasks[leg.leg] ?? []).filter((task) => task.inherited === null && task.state === 'ended' && task.endedAt !== null)
    const installed = createMap<string, [number, number]>()
    let installedAt: number | null = null
    for (const task of ran) {
      const packages = facts.installs.get(task.id)
      if (packages === undefined) continue
      const fetched = task.outcome === 'success' && cache.nested === 'cold'
      installedAt = installedAt === null || (task.endedAt as number) < installedAt ? (task.endedAt as number) : installedAt
      for (const name of packages) {
        const held = installed.get(name) ?? [0, 0]
        installed.set(name, [fetched ? 1 : held[0], held[1] + 1])
      }
    }
    if (installedAt !== null && installed.size > 0) {
      const fetches: Record<string, Fetches> = {}
      for (const [name, figures] of installed) fetches[name] = figures
      events.push({ id: `${prefix}/${leg.leg}/installs`, at: iso(installedAt), source: 'ci', evidence: 'inferred', fetches })
    }

    for (const task of ran) {
      const peers = facts.peers.get(task.id)
      if (peers === undefined || keys(peers).length === 0) continue
      const fetched = cache.nested === 'cold' && task.outcome === 'success'
      const fetches: Record<string, Fetches> = {}
      for (const [name, [versions, mentions]] of entries(peers)) fetches[name] = [fetched ? versions : 0, mentions]
      events.push({ id: `${prefix}/${leg.leg}/${task.id}`, at: iso(task.endedAt as number), source: 'ci', evidence: 'inferred', fetches })
    }
  }
  return events
}

/** One deployment of a service, as the host's deployment list records it. */
export interface Deployment {
  /** The deployment's id */
  readonly id: string
  /** How it ended: `SUCCESS` for the one running, `REMOVED` for one that ran and was replaced */
  readonly status: string
  /** When it was created, as an ISO-8601 UTC time */
  readonly createdAt: string
  /** The command its container starts with, or null where the record holds none */
  readonly startCommand: string | null
}

/** A package fetched by name and version on a command line: `@hyperfrontend/features@0.15.3` after `npx -y`. */
const PINNED = /@hyperfrontend\/([a-z0-9-]+)@\d/g

/**
 * The fetches of a service's deployments: one for every container that
 * started by installing a pinned published package.
 *
 * A demo's container has no package cache of its own, so `npx` fetches the
 * pinned tarball each time one starts. A deployment that ran, whether it is
 * the one running or was since replaced, started one container. One that
 * failed may have failed before or after its container started, so it adds
 * to the ceiling alone. A restart of a running container is not a deployment
 * and leaves no record here.
 *
 * @param deployments - The service's deployments
 * @returns One inferred event for each deployment whose start command names a pinned package
 *
 * @example
 * ```typescript
 * railwayEvents(deployments).length // one per container start that fetched
 * ```
 */
export function railwayEvents(deployments: readonly Deployment[]): FirstPartyEvent[] {
  const events: FirstPartyEvent[] = []
  for (const deployment of deployments) {
    const ran = deployment.status === 'SUCCESS' || deployment.status === 'REMOVED'
    if (!ran && deployment.status !== 'FAILED' && deployment.status !== 'CRASHED') continue
    const fetches: Record<string, Fetches> = {}
    for (const match of (deployment.startCommand ?? '').matchAll(PINNED)) fetches[`${SCOPE}${match[1]}`] = ran ? [1, 1] : [0, 1]
    if (keys(fetches).length === 0) continue
    // why: the provider writes a time that falls on a whole second without its milliseconds, and the ledger keeps one spelling so that its order is the order of time
    events.push({
      id: `railway:${deployment.id}`,
      at: iso(dateParse(deployment.createdAt)),
      source: 'railway',
      evidence: 'inferred',
      fetches,
    })
  }
  return events
}

/** A published version the statistics service holds a size report for. */
export interface MeasuredVersion {
  /** The package's full name */
  readonly package: string
  /** The version */
  readonly version: string
  /** When npm published it, as an ISO-8601 UTC time */
  readonly publishedAt: string
}

/**
 * The fetches of the size measurement: one for every version measured as it was published.
 *
 * The pipeline measures a new version by downloading the tarball npm serves
 * for it, once, in the run that published it; a version already measured is
 * not downloaded again. So a measured version published since the
 * measurement began was fetched on the day it was published. Versions older
 * than that were measured in one backfill, whose log names each fetch and is
 * in the ledger as observed; they share these ids and are never inferred a
 * second time.
 *
 * @param measured - The versions the statistics service holds a report for
 * @param since - When the measurement began, as an ISO-8601 UTC time
 * @returns One inferred fetch for each version published since the measurement began
 *
 * @example
 * ```typescript
 * sizeEvents(measured, '2026-12-08T00:00:00.000Z')
 * ```
 */
export function sizeEvents(measured: readonly MeasuredVersion[], since: string): FirstPartyEvent[] {
  return measured
    .filter((version) => version.publishedAt >= since)
    .map((version) => ({
      id: sizeEventId(version.package, version.version),
      at: iso(dateParse(version.publishedAt)),
      source: 'size' as const,
      evidence: 'inferred' as const,
      fetches: { [version.package]: [1, 1] as Fetches },
    }))
}

/**
 * The id of the one fetch that measures a version's size.
 *
 * @param packageName - The package's full name
 * @param version - The version number measured
 * @returns The package and the version behind a `size:` prefix
 *
 * @example
 * ```typescript
 * sizeEventId('@hyperfrontend/forge', '0.13.1') // 'size:@hyperfrontend/forge@0.13.1'
 * ```
 */
export function sizeEventId(packageName: string, version: string): string {
  return `size:${packageName}@${version}`
}

/** One tarball a package manager's cache recorded storing. */
export interface CachedTarball {
  /** The address it was fetched from */
  readonly url: string
  /** When the cache stored it, in milliseconds since the epoch */
  readonly time: number
}

/** A tarball of a package under the scope: the package's name after the scope, and the version. */
const TARBALL = /^https:\/\/registry\.npmjs\.org\/@hyperfrontend\/([a-z0-9-]+)\/-\/\1-(\d[^/]*)\.tgz$/

/**
 * The fetches a development machine's package cache recorded.
 *
 * The cache writes an entry, with the time, when it stores a tarball it had
 * to fetch, so each entry is one fetch that happened. It is the only record
 * of what a machine outside the pipeline installed, it covers that one
 * machine, and it is gone when the machine is rebuilt.
 *
 * @param entries - Every tarball the cache recorded storing, of any package
 * @param machine - A name for the machine, which keeps two machines' records apart
 * @returns One observed fetch for each tarball of a package under the scope
 *
 * @example
 * ```typescript
 * cacheEvents([{ url: 'https://registry.npmjs.org/@hyperfrontend/logging/-/logging-1.0.6.tgz', time: 1798057092760 }], 'devcontainer')
 * ```
 */
export function cacheEvents(entries: readonly CachedTarball[], machine: string): FirstPartyEvent[] {
  const events: FirstPartyEvent[] = []
  for (const entry of entries) {
    const match = TARBALL.exec(entry.url)
    if (match === null) continue
    const name = `${SCOPE}${match[1]}`
    events.push({
      id: `local:${machine}/${name}@${match[2]}/${entry.time}`,
      at: iso(entry.time),
      source: 'local',
      evidence: 'observed',
      fetches: { [name]: [1, 1] },
    })
  }
  return events
}
