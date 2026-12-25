/**
 * The `project.json` of a directory, read once per process, and the facts the manifest rules
 * take from it: whether the project is a publishable library, and its declared name.
 *
 * @module lint/shared/project-file
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'

/** The fields of `project.json` the rules read. */
export interface ProjectFile {
  /** The Nx project name. */
  readonly name?: unknown
  /** `library` or `application`. */
  readonly projectType?: unknown
  /** The targets by name. */
  readonly targets?: Readonly<Record<string, unknown>>
  /** Free-form metadata: compatibility, deploy, lifecycle. */
  readonly metadata?: Readonly<Record<string, unknown>>
}

/** The fields of `package.json` the rules read from disk. */
export interface PackageFile {
  /** The package name. */
  readonly name?: unknown
  /** The engines the package declares. */
  readonly engines?: Readonly<Record<string, unknown>>
  /** The exports map. */
  readonly exports?: unknown
  /** The description. */
  readonly description?: unknown
}

const files = /*#__PURE__*/ createMap<string, ProjectFile | null>()
const manifests = /*#__PURE__*/ createMap<string, PackageFile | null>()

/**
 * Reads a JSON file as an object.
 *
 * @param path - The absolute path
 * @returns The parsed object, or null when the file is missing or holds no object
 */
function readObject(path: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = parse(readFileSync(path, 'utf8'))
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * Reads a directory's `project.json`.
 *
 * @param directory - The absolute directory
 * @returns The parsed file, or null when there is none or it is not an object
 *
 * @example Reading a target's existence from a rule
 * ```typescript
 * const project = readProjectFile('/repo/libs/features')
 * project?.name // => 'lib-features'
 * project?.targets?.['publish'] !== undefined // => true
 * readProjectFile('/repo/libs/vendored') // => null, a package.json alone has no project.json
 * ```
 */
export function readProjectFile(directory: string): ProjectFile | null {
  const known = files.get(directory)
  if (known !== undefined) return known
  const project = readObject(join(directory, 'project.json')) as ProjectFile | null
  files.set(directory, project)
  return project
}

/**
 * Reads a directory's `package.json`.
 *
 * @param directory - The absolute directory
 * @returns The parsed manifest, or null when there is none or it is not an object
 *
 * @example The fields are untyped until checked
 * ```typescript
 * const manifest = readPackageFile('/repo/libs/features')
 * const name = typeof manifest?.name === 'string' ? manifest.name : null // => '@hyperfrontend/features'
 * ```
 */
export function readPackageFile(directory: string): PackageFile | null {
  const known = manifests.get(directory)
  if (known !== undefined) return known
  const manifest = readObject(join(directory, 'package.json')) as PackageFile | null
  manifests.set(directory, manifest)
  return manifest
}

/**
 * Whether a project file describes a publishable library: a library with `build` and `publish`
 * targets.
 *
 * @param project - The parsed file
 * @returns True for a publishable library
 *
 * @example A library needs both targets
 * ```typescript
 * isPublishableProject({ projectType: 'library', targets: { build: {}, publish: {} } }) // => true
 * isPublishableProject({ projectType: 'library', targets: { build: {} } }) // => false
 * isPublishableProject({ projectType: 'application', targets: { build: {}, publish: {} } }) // => false
 * isPublishableProject(null) // => false
 * ```
 */
export function isPublishableProject(project: ProjectFile | null): boolean {
  return (
    project !== null &&
    project.projectType === 'library' &&
    project.targets?.['build'] !== undefined &&
    project.targets['publish'] !== undefined
  )
}

/**
 * Whether a directory holds a publishable library.
 *
 * @param directory - The absolute directory that would hold `project.json`
 * @returns True when the project is a library with `build` and `publish` targets
 *
 * @example Gating a rule to publishable libraries
 * ```typescript
 * const root = projectRootOf(dirname(context.file.path))
 * if (root === null || !isPublishableLibrary(root)) return {}
 * ```
 */
export function isPublishableLibrary(directory: string): boolean {
  return isPublishableProject(readProjectFile(directory))
}
