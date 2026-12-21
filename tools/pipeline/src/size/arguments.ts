/**
 * The command line of the `size` task: the project, how it is measured, and the version, which is
 * the one the library's manifest holds unless one is named.
 *
 * @module size/arguments
 */

import { parseArgs } from 'node:util'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'

/** npm's registry, where a published version's tarball is fetched unless the command line names another origin. */
export const NPM_REGISTRY = 'https://registry.npmjs.org'

/** Where the task asks, unless the command line names another origin. */
export interface SizeOrigins {
  /** The origin of the statistics service. */
  readonly statistics: string
  /** The origin of npm's registry. */
  readonly registry: string
}

/** The task's command line, read. */
export interface SizeArguments extends SizeOrigins {
  /** The project measured. */
  readonly project: string
  /** Whether the library's build is packed and measured, as on a pull request. */
  readonly local: boolean
  /** Whether a publish of the library precedes the task. */
  readonly afterPublish: boolean
  /** The published version measured, or null for the one the manifest holds. */
  readonly version: string | null
}

/**
 * Whether a version is written as npm writes a release or a prerelease, without build metadata: three numbers, and after a dash the
 * prerelease's letters, digits, dots and dashes.
 *
 * @param version - The version the command line names
 * @returns True for a version npm can hold
 */
function isPublishedVersion(version: string): boolean {
  const dash = version.indexOf('-')
  const numbers = (dash === -1 ? version : version.slice(0, dash)).split('.')
  const prerelease = dash === -1 ? null : version.slice(dash + 1)
  return numbers.length === 3 && numbers.every((part) => /^\d+$/.test(part)) && (prerelease === null || /^[0-9A-Za-z.-]+$/.test(prerelease))
}

/**
 * Reads the task's command line.
 *
 * @param args - The arguments after the script
 * @param origins - Where the task asks unless `--statistics` or `--registry` names another origin
 * @returns The project, how it is measured, the version and the origins
 * @throws {Error} When no project is named, the version is not one npm writes, or a version is named for the packed build
 *
 * @example An earlier version of a library
 * ```typescript
 * sizeArguments(['lib-a', '--version=1.2.0'], { statistics: 'https://stats.example.com', registry: 'https://registry.npmjs.org' })
 * // => { project: 'lib-a', local: false, afterPublish: false, version: '1.2.0', statistics: 'https://stats.example.com', ... }
 * ```
 */
export function sizeArguments(args: readonly string[], origins: SizeOrigins): SizeArguments {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      'after-publish': { type: 'boolean', default: false },
      local: { type: 'boolean', default: false },
      version: { type: 'string' },
      statistics: { type: 'string', default: origins.statistics },
      registry: { type: 'string', default: origins.registry },
    },
  })
  const project = positionals[0]
  if (project === undefined) throw createError('name the project to measure')
  const version = values.version ?? null
  if (version !== null && !isPublishedVersion(version)) throw createError(`${version} is not a version npm publishes`)
  if (version !== null && values.local) throw createError('--version names a published version, and --local measures the build')
  return {
    project,
    local: values.local,
    afterPublish: values['after-publish'],
    version,
    statistics: values.statistics,
    registry: values.registry,
  }
}
