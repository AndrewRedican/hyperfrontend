import type { Fetches } from './model'
import type { CachedTarball } from './rules'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { SCOPE } from './rules'

/** Where the public registry serves from, as a lockfile's `resolved` spells it. */
const REGISTRY = 'https://registry.npmjs.org/'

/** One package a lockfile pins, as far as this reads it. */
interface LockedPackage {
  /** Where the package comes from: a registry address, or a path for one that is never fetched */
  resolved?: unknown
}

/** A `package-lock.json`, as far as this reads it. */
interface Lockfile {
  /** Every package installed, by its path under the project */
  packages?: Record<string, LockedPackage>
}

/**
 * The published packages a lockfile takes from the registry.
 *
 * A workspace package linked from the repository, or packed into a tarball
 * beside the lockfile, resolves to a path and is never fetched; only an
 * entry that resolves to the registry is a download.
 *
 * @param lockfile - The text of a `package-lock.json`
 * @returns The packages' full names, in name order
 *
 * @example
 * ```typescript
 * registryPackages(readFileSync('apps/docs-site/package-lock.json', 'utf8')) // ['@hyperfrontend/forge', …]
 * ```
 */
export function registryPackages(lockfile: string): string[] {
  const packages = (parse(lockfile) as Lockfile).packages ?? {}
  const names = createSet<string>()
  for (const [path, entry] of entries(packages)) {
    // why: a package nested under one of the scope's own has the scope in its path and is not of the scope
    const at = path.lastIndexOf('node_modules/')
    if (at === -1) continue
    const name = path.slice(at + 'node_modules/'.length)
    if (!name.startsWith(SCOPE) || name.length === SCOPE.length) continue
    if (typeof entry.resolved !== 'string' || !entry.resolved.startsWith(REGISTRY)) continue
    names.add(name)
  }
  return [...names].sort()
}

/** A released package named with its version, as a suite passes it to an install. */
const PINNED_PEER = /@hyperfrontend\/([a-z0-9-]+)@(\d+\.\d+\.\d+[0-9A-Za-z.+-]*)/g

/**
 * A matched version without the punctuation of the sentence it ended.
 *
 * A version at the end of a sentence takes the full stop with it, and would
 * otherwise count as a second version of the same package.
 *
 * @param version - The version as the pattern matched it
 * @returns The same text up to its last letter or digit
 */
function bareVersion(version: string): string {
  let end = version.length
  while (end > 0 && '.+-'.includes(version[end - 1])) end -= 1
  return version.slice(0, end)
}

/**
 * The released packages a project's end-to-end suites install from the registry.
 *
 * Each suite packs the package under test and installs it beside released
 * versions of its peers, named with their versions in the suite. Two versions
 * of one package are two tarballs, so they are two fetches; one version named
 * by several suites is fetched once where a cache is shared and once each at
 * most.
 *
 * @param suites - The text of each of the project's suites
 * @returns For each package, how many distinct versions are named and how many times one is named
 *
 * @example
 * ```typescript
 * pinnedPeers(["peers: ['@hyperfrontend/server@0.2.0']", "peers: ['@hyperfrontend/server@0.3.0']"]) // { '@hyperfrontend/server': [2, 2] }
 * ```
 */
export function pinnedPeers(suites: readonly string[]): Record<string, Fetches> {
  const versions = createMap<string, Set<string>>()
  const mentions = createMap<string, number>()
  for (const suite of suites) {
    const named = createSet<string>()
    for (const match of suite.matchAll(PINNED_PEER)) named.add(`${match[1]}@${bareVersion(match[2])}`)
    for (const peer of named) {
      const name = `${SCOPE}${peer.slice(0, peer.lastIndexOf('@'))}`
      const held = versions.get(name) ?? createSet<string>()
      held.add(peer)
      versions.set(name, held)
      // why: a suite that names one version twice installs it once, so a mention is counted per suite and version
      mentions.set(name, (mentions.get(name) ?? 0) + 1)
    }
  }
  const peers: Record<string, Fetches> = {}
  for (const [name, held] of [...versions].sort((a, b) => (a[0] < b[0] ? -1 : 1)))
    peers[name] = [held.size, mentions.get(name) ?? held.size]
  return peers
}

/** One service of the hosting declaration: its name, then everything up to the end of its block. */
const SERVICE = /service\('([^']+)',\s*\{([\s\S]*?)\n {2}\}\)/g

/** A start command that installs a published package by name and version. */
const PINNED_START = /start:\s*'[^']*@hyperfrontend\/[a-z0-9-]+@\d/

/**
 * The hosted services whose container starts by installing a pinned published package.
 *
 * @param declaration - The text of the hosting declaration
 * @returns The services' names, in the order declared
 *
 * @example
 * ```typescript
 * pinnedServices(readFileSync('.railway/railway.ts', 'utf8')) // ['koi-vue', 'koi-pond', …]
 * ```
 */
export function pinnedServices(declaration: string): string[] {
  const services: string[] = []
  for (const match of declaration.matchAll(SERVICE)) if (PINNED_START.test(match[2])) services.push(match[1])
  return services
}

/** What a cache index line holds after its hash. */
interface CacheEntry {
  /** What was stored: for a request, `make-fetch-happen:request-cache:` and the address */
  key?: unknown
  /** When it was stored, in milliseconds since the epoch */
  time?: unknown
}

/** What a cached request's key starts with. */
const REQUEST_KEY = 'make-fetch-happen:request-cache:'

/**
 * The tarballs one file of a package manager's cache index records storing.
 *
 * The index is one file a bucket of keys, a line an entry: a hash, a tab,
 * then the entry as JSON. A line that is not an entry, as a file being
 * written can end on, is passed over.
 *
 * @param index - The text of one index file
 * @returns The scope's tarballs it records, each with when it was stored
 *
 * @example
 * ```typescript
 * cachedTarballs(readFileSync(indexFile, 'utf8')) // [{ url: 'https://registry.npmjs.org/@hyperfrontend/logging/-/logging-1.0.6.tgz', time: 1798057092760 }]
 * ```
 */
export function cachedTarballs(index: string): CachedTarball[] {
  const tarballs: CachedTarball[] = []
  for (const line of index.split('\n')) {
    const tab = line.indexOf('\t')
    if (tab === -1) continue
    let entry: CacheEntry
    try {
      entry = parse(line.slice(tab + 1)) as CacheEntry
    } catch {
      continue
    }
    if (entry === null || typeof entry !== 'object' || isArray(entry)) continue
    if (typeof entry.key !== 'string' || typeof entry.time !== 'number' || !entry.key.startsWith(REQUEST_KEY)) continue
    const url = entry.key.slice(REQUEST_KEY.length)
    if (url.startsWith(`${REGISTRY}${SCOPE}`) && url.endsWith('.tgz')) tarballs.push({ url, time: entry.time })
  }
  return tarballs
}
