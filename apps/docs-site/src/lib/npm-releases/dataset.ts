import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { dateParse } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { isNaN as isNotANumber } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { NpmStatsError } from '../npm-downloads/model'

/** The one file the publication history lives in, beside the directory that holds it. */
export const RELEASES_FILE = 'releases.ndjson'

/** Version of the statistics service's publication answer this site reads. */
export const RELEASES_ANSWER_SCHEMA = 1

/** An ISO timestamp in UTC, as npm writes the time of a version, its fraction of a second optional. */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d\d\d)?Z$/

/**
 * One version of one package and when npm says it was published.
 *
 * The time is npm's own, from the `time` member of the package's registry
 * document. It is not the date in the package's changelog, which is written
 * when the version is cut and can precede the publication by a day or two.
 */
export interface ReleaseRecord {
  /** Full npm package name */
  package: string
  /** The version published */
  version: string
  /** When npm says it was published, as an ISO timestamp in UTC */
  publishedAt: string
}

/**
 * Whether a value is a publication time as npm writes one.
 *
 * @param value - Anything read from a file or an answer
 * @returns True for an ISO timestamp in UTC that names a real moment
 */
function isPublicationTime(value: unknown): value is string {
  return typeof value === 'string' && ISO_TIME.test(value) && !isNotANumber(dateParse(value))
}

/**
 * Order records by package, then by time, then by version.
 *
 * @param a - One record
 * @param b - Another
 * @returns The comparison
 */
function byPackageThenTime(a: ReleaseRecord, b: ReleaseRecord): number {
  for (const [left, right] of [
    [a.package, b.package],
    [a.publishedAt, b.publishedAt],
    [a.version, b.version],
  ]) {
    if (left !== right) return left < right ? -1 : 1
  }
  return 0
}

/**
 * Serialize publication records as newline-delimited JSON.
 *
 * One record a line in a fixed order, so a new release is one added line
 * and a diff of the file is a diff of the history.
 *
 * @param records - The records, in any order
 * @returns The file contents, sorted by package and then by time
 *
 * @example
 * ```typescript
 * serializeReleases([{ package: '@x/y', version: '1.0.0', publishedAt: '2026-06-28T10:00:00.000Z' }])
 * // '{"package":"@x/y","version":"1.0.0","publishedAt":"2026-06-28T10:00:00.000Z"}\n'
 * ```
 */
export function serializeReleases(records: readonly ReleaseRecord[]): string {
  return [...records]
    .sort(byPackageThenTime)
    .map((record) => stringify({ package: record.package, version: record.version, publishedAt: record.publishedAt }) + '\n')
    .join('')
}

/**
 * Parse newline-delimited JSON back into publication records, checking each line.
 *
 * @param text - The file contents
 * @param source - What to call the file in an error
 * @returns The records, in file order
 * @throws {NpmStatsError} `dataset-corrupt`, naming the first line that could not be read or that repeats a version
 *
 * @example
 * ```typescript
 * parseReleases('{"package":"@x/y","version":"1.0.0","publishedAt":"2026-06-28T10:00:00.000Z"}\n', 'releases.ndjson')
 * // [{ package: '@x/y', version: '1.0.0', publishedAt: '2026-06-28T10:00:00.000Z' }]
 * ```
 */
export function parseReleases(text: string, source: string): ReleaseRecord[] {
  const records: ReleaseRecord[] = []
  const seen = createMap<string, number>()
  const lines = text.split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (line.trim() === '') continue
    const where = `${source}:${index + 1}`
    let value: unknown
    try {
      value = parse(line)
    } catch {
      throw new NpmStatsError('dataset-corrupt', `${where} is not JSON`)
    }
    if (typeof value !== 'object' || value === null || isArray(value))
      throw new NpmStatsError('dataset-corrupt', `${where} is not a record`)
    const record = value as Record<string, unknown>
    const packageName = record['package']
    const version = record['version']
    const publishedAt = record['publishedAt']
    if (typeof packageName !== 'string' || packageName === '') throw new NpmStatsError('dataset-corrupt', `${where} names no package`)
    if (typeof version !== 'string' || version === '') throw new NpmStatsError('dataset-corrupt', `${where} names no version`)
    if (!isPublicationTime(publishedAt)) {
      throw new NpmStatsError('dataset-corrupt', `${where} carries a malformed publication time: ${String(publishedAt)}`)
    }
    const key = `${packageName}@${version}`
    const earlier = seen.get(key)
    if (earlier !== undefined) throw new NpmStatsError('dataset-corrupt', `${where} repeats ${key}, already on line ${earlier}`)
    seen.set(key, index + 1)
    records.push({ package: packageName, version, publishedAt })
  }
  return records
}

/**
 * Read the committed publication history.
 *
 * @param dir - The directory that holds the file
 * @returns The records, empty where the file does not exist yet
 * @throws {NpmStatsError} `dataset-corrupt` when the file cannot be read as records
 *
 * @example
 * ```typescript
 * readReleases('apps/docs-site/data/npm-releases').length // 454
 * ```
 */
export function readReleases(dir: string): ReleaseRecord[] {
  const path = join(dir, RELEASES_FILE)
  return existsSync(path) ? parseReleases(readFileSync(path, 'utf8'), RELEASES_FILE) : []
}

/**
 * Lay answered publications over the stored ones.
 *
 * A version the answer holds takes the answer's time. A stored version the
 * answer lacks is kept: a version that was published is part of the history
 * whether or not the registry still lists it.
 *
 * @param stored - What is committed
 * @param answered - What the statistics service holds
 * @returns Every version of both, sorted by package and then by time
 *
 * @example
 * ```typescript
 * mergeReleases(stored, answered).length // stored.length plus the versions published since
 * ```
 */
export function mergeReleases(stored: readonly ReleaseRecord[], answered: readonly ReleaseRecord[]): ReleaseRecord[] {
  const byVersion = createMap<string, ReleaseRecord>()
  for (const record of stored) byVersion.set(`${record.package}@${record.version}`, record)
  for (const record of answered) byVersion.set(`${record.package}@${record.version}`, record)
  return [...byVersion.values()].sort(byPackageThenTime)
}

/**
 * Write the publication history, when it differs from what is on disk.
 *
 * The file is staged beside itself and renamed into place, so a reader never
 * finds half of it.
 *
 * @param dir - The directory that holds the file
 * @param records - Every record to keep
 * @returns True when the file was written, false when it already held exactly these records
 *
 * @example
 * ```typescript
 * commitReleases('apps/docs-site/data/npm-releases', merged) // true
 * ```
 */
export function commitReleases(dir: string, records: readonly ReleaseRecord[]): boolean {
  const path = join(dir, RELEASES_FILE)
  const contents = serializeReleases(records)
  if (existsSync(path) && readFileSync(path, 'utf8') === contents) return false
  mkdirSync(dir, { recursive: true })
  writeFileSync(`${path}.tmp`, contents)
  renameSync(`${path}.tmp`, path)
  return true
}

/**
 * Build the failure a rejected answer is reported as.
 *
 * @param problem - What the answer got wrong, completing "the statistics service's publication answer ..."
 * @returns The classified failure
 */
function drift(problem: string): NpmStatsError {
  return new NpmStatsError('schema-drift', `the statistics service's publication answer ${problem}`)
}

/**
 * Check the statistics service's publication answer and flatten it into records.
 *
 * Read strictly and whole, like the download history: the answer feeds a
 * committed file, so an answer in any other shape is refused rather than read
 * in part.
 *
 * @param body - The parsed response body
 * @returns One record a version
 * @throws {NpmStatsError} `schema-drift`, naming the first thing that is not as agreed
 *
 * @example
 * ```typescript
 * validateReleasesAnswer({ schema: 1, packages: [{ package: '@x/y', versions: [{ version: '1.0.0', publishedAt: '2026-06-28T10:00:00.000Z' }] }] })
 * // [{ package: '@x/y', version: '1.0.0', publishedAt: '2026-06-28T10:00:00.000Z' }]
 * ```
 */
export function validateReleasesAnswer(body: unknown): ReleaseRecord[] {
  if (typeof body !== 'object' || body === null || isArray(body)) throw drift('is not an object')
  const answer = body as Record<string, unknown>
  if (answer['schema'] !== RELEASES_ANSWER_SCHEMA)
    throw drift(`is schema ${String(answer['schema'])}, this site reads ${RELEASES_ANSWER_SCHEMA}`)
  const packages = answer['packages']
  if (!isArray(packages)) throw drift('carries no list of packages')
  const records: ReleaseRecord[] = []
  const seen = createMap<string, true>()
  for (const entry of packages as unknown[]) {
    if (typeof entry !== 'object' || entry === null || isArray(entry)) throw drift('carries a package that is not an object')
    const { package: packageName, versions } = entry as Record<string, unknown>
    if (typeof packageName !== 'string' || packageName === '') throw drift(`carries a package with no name: ${String(packageName)}`)
    if (!isArray(versions)) throw drift(`carries no list of versions for ${packageName}`)
    for (const item of versions as unknown[]) {
      if (typeof item !== 'object' || item === null || isArray(item))
        throw drift(`carries a version of ${packageName} that is not an object`)
      const { version, publishedAt } = item as Record<string, unknown>
      if (typeof version !== 'string' || version === '') throw drift(`carries a version of ${packageName} with no name: ${String(version)}`)
      if (!isPublicationTime(publishedAt)) {
        throw drift(`carries a malformed publication time for ${packageName}@${version}: ${String(publishedAt)}`)
      }
      if (seen.has(`${packageName}@${version}`)) throw drift(`carries ${packageName}@${version} twice`)
      seen.set(`${packageName}@${version}`, true)
      records.push({ package: packageName, version, publishedAt })
    }
  }
  return records
}
