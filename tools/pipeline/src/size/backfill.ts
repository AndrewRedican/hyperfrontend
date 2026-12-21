/**
 * The size backfill a dispatched main run makes: of each publishable library, the newest releases
 * npm holds that statistics holds no measurement of in the analyser's format, each measured and
 * settled as a main run's `size` task is, one version of a library at a time.
 *
 * @module size/backfill
 */

import type { SizeSettlement, SizeTaskEnd } from './settle'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { compare } from '@hyperfrontend/versioning/semver/compare'
import { parseVersion } from '@hyperfrontend/versioning/semver/parse'
import { isMeasured } from './held'

/** How many of each library's newest releases the backfill reaches. */
export const BACKFILL_RELEASES = 10

/** A library the backfill may measure. */
export interface BackfillLibrary {
  /** The project's name. */
  readonly project: string
  /** The package's name, as npm writes it. */
  readonly name: string
}

/** One version the backfill measures. */
export interface BackfillVersion extends BackfillLibrary {
  /** The published version. */
  readonly version: string
}

/** Where the selection asks. */
export interface BackfillOrigins {
  /** The origin of npm's registry. */
  readonly registry: string
  /** The origin of the statistics service. */
  readonly statistics: string
}

/** An answer of npm or statistics, as the selection reads it. */
export interface BackfillAnswer {
  /** The status. */
  readonly status: number
  /** The body's text. */
  readonly text: string
}

/** What the backfill takes from the process, so a spec can stand in for each. */
export interface BackfillDeps {
  /** Measures one version, as the `size` task does with `--version`: its exit and everything it printed. */
  readonly measure: (version: BackfillVersion) => Promise<SizeTaskEnd>
  /** Settles a measured version as a main run's `size` task is settled: its upload, or its failure recorded. */
  readonly settle: (version: BackfillVersion, end: SizeTaskEnd) => Promise<SizeSettlement>
  /** Writes a notice of the job's log. */
  readonly notice: (line: string) => void
  /** Writes a warning of the job's log. */
  readonly warn: (line: string) => void
}

/** What the backfill did. */
export interface BackfillTally {
  /** How many versions were measured. */
  readonly measured: number
  /** Every warning, in the order the versions settled. */
  readonly warnings: readonly string[]
}

/**
 * The newest releases a package's document on npm lists, newest first: prereleases, such as the placeholder a trusted publisher is
 * registered with, are left out.
 *
 * @param packument - The answer of `GET <registry>/<name>`
 * @param count - How many
 * @returns The versions
 *
 * @example A placeholder and twelve releases
 * ```typescript
 * newestReleases({ versions: { '0.0.0-stage': {}, '1.0.0': {}, '1.1.0': {} } }, 1) // => ['1.1.0']
 * ```
 */
export function newestReleases(packument: unknown, count: number): string[] {
  const versions = typeof packument === 'object' && packument !== null ? (packument as Readonly<Record<string, unknown>>)['versions'] : null
  const listed = typeof versions === 'object' && versions !== null ? keys(versions) : []
  return listed
    .map((version) => ({ version, parsed: parseVersion(version).version }))
    .filter((entry) => entry.parsed !== undefined && entry.parsed.prerelease.length === 0)
    .sort((left, right) => compare(right.parsed as NonNullable<typeof right.parsed>, left.parsed as NonNullable<typeof left.parsed>))
    .slice(0, count)
    .map((entry) => entry.version)
}

/**
 * The versions of a library to measure: its newest releases, less those statistics holds as measured by this format.
 *
 * @param library - The project and the package's name
 * @param origins - Where npm and statistics answer
 * @param count - How many of its newest releases are reached
 * @param ask - Asks for an address; rejects where nothing answers
 * @returns The versions, newest first, or null where npm or statistics failed
 */
async function versionsOf(
  library: BackfillLibrary,
  origins: BackfillOrigins,
  count: number,
  ask: (address: string) => Promise<BackfillAnswer>
): Promise<BackfillVersion[] | null> {
  const [npm, held] = await promiseAll([
    ask(`${origins.registry}/${library.name.replaceAll('/', '%2f')}`),
    ask(`${origins.statistics}/v1/sizes/${library.name}`),
  ])
  if ((npm.status !== 200 && npm.status !== 404) || (held.status !== 200 && held.status !== 404)) return null
  const body = held.status === 200 ? parse(held.text) : null
  return newestReleases(npm.status === 200 ? parse(npm.text) : null, count)
    .filter((version) => !isMeasured(body, version))
    .map((version) => ({ ...library, version }))
}

/**
 * The versions the backfill measures: of each library, those of its newest releases statistics holds no measurement of in the
 * analyser's format. A library npm does not know has none.
 *
 * @param libraries - The publishable libraries
 * @param origins - Where npm and statistics answer
 * @param count - How many of each library's newest releases are reached
 * @param ask - Asks for an address; rejects where nothing answers
 * @returns The versions, library by library and newest first, or null where npm or statistics did not answer one of them
 *
 * @example
 * ```typescript
 * declare const ask: (address: string) => Promise<BackfillAnswer>
 *
 * await backfillSelection([{ project: 'lib-a', name: '@acme/a' }], { registry: 'https://registry.npmjs.org', statistics: 'https://stats.example.com' }, 10, ask)
 * // => [{ project: 'lib-a', name: '@acme/a', version: '1.1.0' }, { project: 'lib-a', name: '@acme/a', version: '1.0.0' }]
 * ```
 */
export async function backfillSelection(
  libraries: readonly BackfillLibrary[],
  origins: BackfillOrigins,
  count: number,
  ask: (address: string) => Promise<BackfillAnswer>
): Promise<BackfillVersion[] | null> {
  try {
    const each = await promiseAll(libraries.map((library) => versionsOf(library, origins, count, ask)))
    return each.some((versions) => versions === null) ? null : (each as BackfillVersion[][]).flat()
  } catch {
    return null
  }
}

/**
 * Measures and settles each selected version: as many libraries at once as `parallel` allows, and the versions of one library one
 * after another, since a library's report is written to one file.
 *
 * @param selection - The versions, from {@link backfillSelection}
 * @param parallel - How many libraries are measured at once, at least one
 * @param deps - The measurement, the settlement and the log
 * @returns How many versions were measured, and every warning
 *
 * @example
 * ```typescript
 * declare const deps: BackfillDeps
 *
 * await runBackfill([{ project: 'lib-a', name: '@acme/a', version: '1.0.0' }], 2, deps) // => { measured: 1, warnings: [] }
 * ```
 */
export async function runBackfill(selection: readonly BackfillVersion[], parallel: number, deps: BackfillDeps): Promise<BackfillTally> {
  const queue = [...createSet(selection.map((version) => version.project))].map((project) =>
    selection.filter((version) => version.project === project)
  )
  const warnings: string[] = []
  const work = async (): Promise<void> => {
    for (let versions = queue.shift(); versions !== undefined; versions = queue.shift()) {
      for (const version of versions) {
        const settled = await deps.settle(version, await deps.measure(version))
        settled.notices.forEach(deps.notice)
        settled.warnings.forEach(deps.warn)
        warnings.push(...settled.warnings)
      }
    }
  }
  await promiseAll(from({ length: parallel }, work))
  return { measured: selection.length, warnings }
}
