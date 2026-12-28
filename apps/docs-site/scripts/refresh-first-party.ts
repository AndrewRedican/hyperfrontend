#!/usr/bin/env node
import type { DaySpan, Fetches, FirstPartyEvent, FirstPartySource } from '../src/lib/first-party/model'
import type { Deployment, MeasuredVersion, RepoFacts, RunAttempt } from '../src/lib/first-party/rules'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { createDate, dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { logger } from '@hyperfrontend/logging'
import { commitLedger, extendLedger, parseEvents, readLedger } from '../src/lib/first-party/ledger'
import { cachedTarballs, pinnedPeers, pinnedServices, registryPackages } from '../src/lib/first-party/repo-facts'
import { cacheEvents, ciEvents, railwayEvents, sizeEvents } from '../src/lib/first-party/rules'
import { readReleases } from '../src/lib/npm-releases/dataset'
import { STATISTICS_ORIGIN } from '../src/lib/site'

logger.setLogLevel('log')

const WORKSPACE_ROOT = resolve(__dirname, '../../..')

/** Where the ledger is kept. */
const LEDGER_DIR = resolve(__dirname, '../data/first-party')

/** Where the committed publication history is kept. */
const RELEASES_DIR = resolve(__dirname, '../data/npm-releases')

/** Where the run-state service lists this repository's runs. */
const RUNS_ORIGIN = process.env['HF_RUNS_ORIGIN'] || 'https://runs.hyperfrontend.dev'

/** The run-state tenant this repository's runs are recorded under. */
const RUNS_TENANT = 'hyperfrontend'

/** How many runs one page of the list asks for. */
const RUNS_PAGE = 100

/** How long one request may take before the source counts as unreachable, in milliseconds. */
const REQUEST_TIMEOUT_MS = 20_000

/**
 * When the pipeline began measuring each published version's size by downloading its tarball.
 *
 * A version published before this was measured, if at all, by the one backfill, whose fetches are in the ledger as observed.
 */
const SIZE_SINCE = '2026-12-08T00:00:00.000Z'

/**
 * What a suite calls to install the package under test beside released versions of its peers.
 *
 * A suite that never calls it installs nothing from the registry, however many versions its fixtures name.
 */
const PACKED_INSTALL = 'usePackedConsumer'

/** What one source read. */
interface Read {
  /** The source */
  source: FirstPartySource
  /** Its events */
  events: FirstPartyEvent[]
  /** The days its records were read in full for */
  covered: DaySpan
}

/** A project of the repository that declares targets. */
interface ProjectFound {
  /** The name its targets are run under */
  name: string
  /** The directory its `project.json` sits in */
  dir: string
  /** The names of the targets it declares */
  targets: string[]
}

/** What a `project.json` says, as far as this script reads it. */
interface ProjectManifest {
  /** The name the project's targets are run under */
  name?: string
  /** The tasks the project declares, by target name */
  targets?: Record<string, unknown>
}

/** What the run-state service says of a run before any of its attempts. */
interface RunHeader {
  /** When the run began, in milliseconds since the epoch */
  startedAt: number
}

/** One attempt of a run, as the run list names it. */
interface AttemptListed {
  /** Which try of the run this is, counted from one */
  attempt: number
  /** How far the attempt has got; `ended` once every task is over */
  status: string
}

/** One run in the run-state service's list. */
interface RunListed {
  /** The CI host and the run id that address the run */
  ref: RunAttempt['ref']
  /** What was recorded when the run began */
  header: RunHeader
  /** Every try of the run so far */
  attempts: AttemptListed[]
}

/** One page of the run-state service's list of runs. */
interface RunListPage {
  /** The runs on this page */
  runs: RunListed[]
  /** What to ask the next page with, or null on the last page */
  next: string | null
}

/** The deploy section of a service manifest, as the hosting provider lists it. */
interface DeployListed {
  /** The command the container starts with, when the service sets one */
  startCommand?: string | null
}

/** The service manifest a deployment was made from. */
interface ServiceManifestListed {
  /** How the service is started */
  deploy?: DeployListed
}

/** What the hosting provider keeps beside a deployment. */
interface DeploymentMeta {
  /** The service's settings as they stood at the deployment */
  serviceManifest?: ServiceManifestListed
}

/** One deployment in the hosting provider's list. */
interface DeploymentListed {
  /** The provider's identifier for the deployment */
  id: string
  /** How the deployment ended up, in the provider's words */
  status: string
  /** When the deployment was made, as an ISO time */
  createdAt: string
  /** The settings it was made from, when the provider lists them */
  meta?: DeploymentMeta
}

/** One published version in the statistics service's list of sizes. */
interface SizeVersion {
  /** The version number */
  version: string
  /** Whether a size report is held; `verified` once it is */
  state: string
  /** When the version was published, as an ISO time, when the service knows */
  publishedAt?: string | null
}

/** What the statistics service answers about one package's sizes. */
interface SizesAnswer {
  /** Every published version the service knows of */
  versions: SizeVersion[]
}

/**
 * The UTC day of a time.
 *
 * @param time - Milliseconds since the epoch
 * @returns The `YYYY-MM-DD` day the time falls on in UTC
 */
function dayOfTime(time: number): string {
  return createDate(time).toISOString().slice(0, 10)
}

/**
 * Asks a service for JSON.
 *
 * @param url - The address
 * @returns The parsed body
 * @throws {Error} When the service answers anything but a 200
 */
async function ask(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  if (response.status !== 200) throw createError(`${url} answered ${response.status}`)
  return response.json()
}

/**
 * Every project of the repository that declares targets, with its directory.
 *
 * @param dir - Where to look
 * @param depth - How many more levels down to look
 * @returns Each project's name and directory
 */
function projects(dir: string, depth: number): ProjectFound[] {
  const found: ProjectFound[] = []
  const manifest = join(dir, 'project.json')
  if (existsSync(manifest)) {
    const project = parse(readFileSync(manifest, 'utf8')) as ProjectManifest
    if (typeof project.name === 'string') found.push({ name: project.name, dir, targets: keys(project.targets ?? {}) })
  }
  if (depth === 0) return found
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== 'dist' && !entry.name.startsWith('.')) {
      found.push(...projects(join(dir, entry.name), depth - 1))
    }
  }
  return found
}

/**
 * Every suite under a directory.
 *
 * @param dir - Where to look
 * @returns The text of each `*.spec.ts`
 */
function suites(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return suites(join(dir, entry.name))
    return entry.name.endsWith('.spec.ts') ? [readFileSync(join(dir, entry.name), 'utf8')] : []
  })
}

/**
 * What the repository declares about which installs take which published packages from the registry.
 *
 * Read from the declarations themselves each time: the root lockfile, the
 * lockfile of every project with an install target, and the released
 * versions every end-to-end project's suites name.
 *
 * @returns Which packages the root install and each fetching task take from the registry
 */
function repoFacts(): RepoFacts {
  const installs = createMap<string, readonly string[]>()
  const peers = createMap<string, Readonly<Record<string, Fetches>>>()
  for (const project of projects(join(WORKSPACE_ROOT, 'apps'), 4)) {
    const lockfile = join(project.dir, 'package-lock.json')
    if (project.targets.includes('install') && existsSync(lockfile)) {
      const packages = registryPackages(readFileSync(lockfile, 'utf8'))
      if (packages.length > 0) installs.set(`${project.name}:install`, packages)
    }
    if (project.targets.includes('e2e')) {
      const pinned = pinnedPeers(suites(join(project.dir, 'src')).filter((suite) => suite.includes(PACKED_INSTALL)))
      if (keys(pinned).length > 0) peers.set(`${project.name}:e2e`, pinned)
    }
  }
  return { root: registryPackages(readFileSync(join(WORKSPACE_ROOT, 'package-lock.json'), 'utf8')), installs, peers }
}

/**
 * Reads the pipeline's runs from the run-state service: every attempt the ledger does not hold yet.
 *
 * @param held - The ids the ledger already holds
 * @param today - The day of this collection
 * @returns The events and the days read in full
 */
async function readCi(held: ReadonlySet<string>, today: string): Promise<Read> {
  const facts = repoFacts()
  logger.log(`   installs that fetch: ${[...facts.installs.keys()].join(', ') || 'none'}`)
  logger.log(`   suites that install released peers: ${[...facts.peers.keys()].join(', ') || 'none'}`)
  const events: FirstPartyEvent[] = []
  let oldest = dateNow()
  for (const kind of ['main', 'change']) {
    let after: string | null = null
    do {
      const page = (await ask(
        `${RUNS_ORIGIN}/v1/${RUNS_TENANT}/runs?kind=${kind}&limit=${RUNS_PAGE}${after === null ? '' : `&after=${encodeURIComponent(after)}`}`
      )) as RunListPage
      for (const run of page.runs) {
        oldest = run.header.startedAt < oldest ? run.header.startedAt : oldest
        for (const { attempt, status } of run.attempts) {
          // why: an attempt still running has tasks yet to end; it is read whole by a later collection
          if (status !== 'ended' || held.has(`ci:${run.ref.run}/${attempt}`)) continue
          const document = (await ask(
            `${RUNS_ORIGIN}/v1/${RUNS_TENANT}/runs/${run.ref.host}/${run.ref.run}/attempts/${attempt}`
          )) as RunAttempt
          events.push(...ciEvents(document, facts))
        }
      }
      after = page.next
    } while (after !== null)
  }
  return { source: 'ci', events, covered: [dayOfTime(oldest), today] }
}

/**
 * Reads the hosting provider's deployment list for every service that starts by installing a pinned package.
 *
 * @param today - The day of this collection
 * @returns The events and the days read in full
 */
function readRailway(today: string): Read {
  const services = pinnedServices(readFileSync(join(WORKSPACE_ROOT, '.railway/railway.ts'), 'utf8'))
  const events: FirstPartyEvent[] = []
  let oldest = today
  for (const service of services) {
    const listed = parse(
      execFileSync('railway', ['deployment', 'list', '--service', service, '--limit', '1000', '--json'], {
        cwd: WORKSPACE_ROOT,
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
        timeout: REQUEST_TIMEOUT_MS,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    ) as DeploymentListed[]
    const deployments: Deployment[] = listed.map((entry) => ({
      id: entry.id,
      status: entry.status,
      createdAt: entry.createdAt,
      startCommand: entry.meta?.serviceManifest?.deploy?.startCommand ?? null,
    }))
    for (const deployment of deployments) oldest = deployment.createdAt.slice(0, 10) < oldest ? deployment.createdAt.slice(0, 10) : oldest
    events.push(...railwayEvents(deployments))
  }
  return { source: 'railway', events, covered: [oldest, today] }
}

/**
 * Reads which published versions the statistics service holds a size report for.
 *
 * @param today - The day of this collection
 * @returns The events and the days read in full
 */
async function readSizes(today: string): Promise<Read> {
  const published = createMap(
    readReleases(RELEASES_DIR).map((record): [string, string] => [`${record.package}@${record.version}`, record.publishedAt])
  )
  const packages = [...createSet(readReleases(RELEASES_DIR).map((record) => record.package))]
  const measured: MeasuredVersion[] = []
  for (const name of packages) {
    const answer = (await ask(`${STATISTICS_ORIGIN}/v1/sizes/${name}`)) as SizesAnswer
    for (const version of answer.versions) {
      const publishedAt = version.publishedAt ?? published.get(`${name}@${version.version}`)
      if (version.state === 'verified' && typeof publishedAt === 'string')
        measured.push({ package: name, version: version.version, publishedAt })
    }
  }
  return { source: 'size', events: sizeEvents(measured, SIZE_SINCE), covered: [SIZE_SINCE.slice(0, 10), today] }
}

/**
 * Reads this machine's package cache.
 *
 * @param machine - A name for the machine
 * @param today - The day of this collection
 * @returns The events and the days read in full, or null when the cache holds no tarball of the scope
 */
function readLocal(machine: string, today: string): Read | null {
  const index = join(homedir(), '.npm/_cacache/index-v5')
  if (!existsSync(index)) return null
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]))
  const tarballs = files(index).flatMap((file) => cachedTarballs(readFileSync(file, 'utf8')))
  if (tarballs.length === 0) return null
  const first = tarballs.reduce((oldest, entry) => (entry.time < oldest ? entry.time : oldest), dateNow())
  return { source: 'local', events: cacheEvents(tarballs, machine), covered: [dayOfTime(first), today] }
}

/**
 * The value that follows a flag on the command line.
 *
 * @param flag - The option to look for, dashes included
 * @returns The value, or null when the flag is absent
 */
function option(flag: string): string | null {
  const at = process.argv.indexOf(flag)
  return at === -1 ? null : (process.argv[at + 1] ?? null)
}

/**
 * Extends the ledger of first-party fetches from every source that answers.
 *
 * Each source is read on its own and a source that cannot be read is skipped
 * with a line saying so: its coverage stays where it was, and the next
 * collection picks up from there, since every source keeps its records far
 * longer than the gap between two collections. The ledger is append-only, so
 * running this twice, or after a failure, adds nothing twice.
 *
 * - `--local <machine>` also reads this machine's package cache, under that name.
 * - `--import <file>` also takes events from a file of ledger lines: records captured by hand from a source that does not keep them.
 * - `--dry-run` reads every source and says what would be added, writing nothing.
 * - `--deployment` does nothing outside a production build, and inside one never fails it: the build then reads the ledger as committed.
 */
async function main(): Promise<void> {
  const today = dayOfTime(dateNow())
  const ledger = readLedger(LEDGER_DIR)
  const attempts = createSet(
    ledger.events.filter((event) => event.source === 'ci').map((event) => event.id.split('/').slice(0, 2).join('/'))
  )
  logger.log(`🧾 Extending the first-party ledger (${ledger.events.length} events held)...\n`)

  const reads: Read[] = []
  const attempt = async (name: string, read: () => Promise<Read | null> | Read | null): Promise<void> => {
    try {
      const result = await read()
      if (result === null) return logger.log(`⏭  ${name}: nothing to read here.`)
      reads.push(result)
      logger.log(`✅ ${name}: ${result.events.length} events read, covering ${result.covered[0]} to ${result.covered[1]}.`)
    } catch (error: unknown) {
      logger.warn(
        `⚠️  ${name}: could not be read, so its coverage stays where it was. ${error instanceof Error ? error.message.split(/\r?\n/)[0] : String(error)}`
      )
    }
  }
  await attempt('pipeline runs (run-state)', () => readCi(attempts, today))
  await attempt('container starts (Railway)', () => readRailway(today))
  await attempt('size measurements (statistics)', () => readSizes(today))
  const machine = option('--local')
  if (machine !== null) await attempt(`this machine's package cache (${machine})`, () => readLocal(machine, today))

  // why: a record captured by hand is what was seen happen, so it is taken ahead of what a rule infers about the same fetch
  const imported = option('--import')
  const events: FirstPartyEvent[] = []
  if (imported !== null) {
    events.push(...parseEvents(readFileSync(resolve(imported), 'utf8'), imported))
    logger.log(`✅ imported: ${events.length} events from ${imported}.`)
  }
  events.push(...reads.flatMap((read) => read.events))

  const covered: Partial<Record<FirstPartySource, DaySpan>> = {}
  for (const read of reads) covered[read.source] = read.covered
  const extended = extendLedger(ledger, { events, covered, at: createDate(dateNow()).toISOString() })
  if (process.argv.includes('--dry-run')) {
    logger.log(`\n🔎 ${extended.events.length - ledger.events.length} events would be added; nothing was written.`)
    return
  }
  const changed = commitLedger(LEDGER_DIR, extended)
  logger.log(
    changed
      ? `\n✅ ${extended.events.length - ledger.events.length} new events; the ledger holds ${extended.events.length}.`
      : '\n✅ Nothing new; the ledger is as it was.'
  )
}

/**
 * Runs the collection in the mode the command line asked for.
 *
 * The run that deploys the site sets `HF_DOCS_DEPLOYMENT` to `production`,
 * and its build extends the ledger with what the sources have recorded since
 * it was committed, so the page's estimate reaches as far as its counts do.
 * Any other build renders the committed ledger. A collection that fails
 * there costs the estimate its newest days and never the deploy.
 */
async function run(): Promise<void> {
  const deployment = process.argv.includes('--deployment')
  if (deployment && process.env['HF_DOCS_DEPLOYMENT'] !== 'production') {
    logger.log('⏭  Not a production build; the committed first-party ledger is what this build renders.')
    return
  }
  try {
    await main()
  } catch (error: unknown) {
    logger.error('\n❌ The first-party ledger could not be extended:', error)
    logger.error('   Nothing was written; the committed ledger is exactly as it was.')
    if (deployment) {
      logger.warn('⚠️  Building from the committed ledger instead.')
      return
    }
    process.exit(1)
  }
}

void run()
