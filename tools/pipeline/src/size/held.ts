/**
 * What statistics holds of a library's versions, as the plan and the task read it: a version is
 * measured when statistics holds a verified report of the analyser's format or newer, or a failure
 * of that format. Anything else, an unverified or refused report included, is measured again.
 *
 * @module size/held
 */

import { ANALYSER_FORMAT } from '@hyperfrontend/badges/size-report'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** One entry of a version statistics lists. */
interface ListedVersion {
  /** The version. */
  readonly version?: unknown
  /** The analyser's format of the entry. */
  readonly format?: unknown
  /** `verified`, `unverified`, `refused` or `failed`. */
  readonly state?: unknown
}

/** A library the plan may measure. */
export interface MeasurableLibrary {
  /** The project's name. */
  readonly project: string
  /** The package's name, as npm writes it. */
  readonly name: string
  /** The version its manifest holds. */
  readonly version: string
}

/** An answer of statistics, as the plan reads it. */
export interface StatisticsAnswer {
  /** The status. */
  readonly status: number
  /** The body's text. */
  readonly text: string
}

/**
 * Tells whether statistics holds the version as measured by this format: a verified report of it or newer, or a failure of it.
 *
 * @param body - The answer of `GET /v1/sizes/{scope}/{name}`: `{ schema: 1, versions: [...] }`
 * @param version - The version the manifest holds
 * @returns Whether there is nothing to measure
 */
export function isMeasured(body: unknown, version: string): boolean {
  const versions = typeof body === 'object' && body !== null ? (body as Readonly<Record<string, unknown>>)['versions'] : undefined
  const listed = isArray(versions) ? (versions as readonly ListedVersion[]) : []
  return listed.some(
    (entry) =>
      entry.version === version &&
      typeof entry.format === 'number' &&
      ((entry.state === 'verified' && entry.format >= ANALYSER_FORMAT) || (entry.state === 'failed' && entry.format === ANALYSER_FORMAT))
  )
}

/**
 * The libraries whose current version statistics holds no measurement of, asked once each.
 *
 * @param libraries - The publishable libraries with the version each manifest holds
 * @param statistics - The origin of the statistics service
 * @param ask - Asks for an address; rejects where nothing answers
 * @returns The projects to measure, or null where statistics did not answer one of them
 */
export async function unmeasuredLibraries(
  libraries: readonly MeasurableLibrary[],
  statistics: string,
  ask: (address: string) => Promise<StatisticsAnswer>
): Promise<readonly string[] | null> {
  try {
    const answers = await promiseAll(libraries.map((library) => ask(`${statistics}/v1/sizes/${library.name}`)))
    if (answers.some((answer) => answer.status !== 200 && answer.status !== 404)) return null
    return libraries
      .filter((library, index) => {
        const answer = answers[index] as StatisticsAnswer
        return answer.status === 404 || !isMeasured(parse(answer.text), library.version)
      })
      .map((library) => library.project)
  } catch {
    return null
  }
}
