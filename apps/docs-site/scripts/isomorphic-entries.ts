import type { MirroredEntry } from '../src/components/api-reference/api-isomorphic'
import type { TypeDocOutput } from '../src/components/api-reference/types'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { foldIsomorphic } from '../src/components/api-reference/api-isomorphic'

/** The part of a project's metadata that declares its isomorphic groups. */
interface IsomorphicMetadata {
  /** The isomorphic groups, as `workspace/lib-isomorphic-entries` validates them */
  isomorphic?: unknown
}

/** The part of a library's project file that declares its isomorphic groups. */
interface ProjectFile {
  /** The project's metadata */
  metadata?: IsomorphicMetadata
}

/** The part of a library's manifest that names its entry points. */
interface ExportsManifest {
  /** The `exports` map */
  exports?: unknown
}

/** The runtimes an isomorphic group may name. */
const RUNTIMES: readonly string[] = ['browser', 'node', 'webWorker']

/**
 * Reads a JSON file of a library, or nothing when it is missing.
 *
 * @param path - The file's absolute path
 * @returns The parsed value, or null
 */
function readJson(path: string): unknown {
  return existsSync(path) ? parse(readFileSync(path, 'utf-8')) : null
}

/**
 * The parent of an export key, `.` for a key one level down.
 *
 * @param key - An export key, such as `./v3/browser`
 * @returns Its parent, such as `./v3`
 */
function parentOf(key: string): string {
  const parent = posix.dirname(key)
  return parent === '.' ? '.' : parent
}

/**
 * The mirrored entries a library's isomorphic groups make of its exports map: for each place
 * below the roots of a group where every platform exports an entry point, those entry points
 * and the subpath they are documented under. The `metadata.isomorphic` groups of `project.json`
 * are read as `workspace/lib-isomorphic-entries` validates them; a group it would report is
 * skipped here, and so is a place a platform lacks.
 *
 * @param libPath - Absolute path to the library directory
 * @param packageName - The library's npm name
 * @returns The mirrored entries, in shared-subpath order
 */
export function isomorphicEntries(libPath: string, packageName: string): MirroredEntry[] {
  const project = readJson(join(libPath, 'project.json')) as ProjectFile | null
  const manifest = readJson(join(libPath, 'package.json')) as ExportsManifest | null
  const groups = project?.metadata?.isomorphic
  const exportsMap = manifest?.exports
  if (!isArray(groups) || exportsMap === null || typeof exportsMap !== 'object') return []
  const exportKeys = keys(exportsMap as Record<string, unknown>)
  const found: MirroredEntry[] = []
  for (const group of groups as unknown[]) {
    if (group === null || typeof group !== 'object' || isArray(group)) continue
    const platforms = entries(group as Record<string, unknown>)
    if (platforms.length < 2 || platforms.some(([runtime, root]) => !RUNTIMES.includes(runtime) || typeof root !== 'string')) continue
    const roots = platforms.map(([, root]) => root as string)
    if (createSet(roots.map(parentOf)).size !== 1) continue
    const rests = createSet<string>()
    for (const root of roots) {
      for (const key of exportKeys) {
        if (key === root) rests.add('')
        else if (key.startsWith(`${root}${posix.sep}`)) rests.add(key.slice(root.length))
      }
    }
    const parent = parentOf(roots[0] as string)
    for (const rest of rests) {
      if (roots.some((root) => !exportKeys.includes(`${root}${rest}`))) continue
      const sharedKey = rest === '' ? parent : parent === '.' ? `.${rest}` : `${parent}${rest}`
      found.push({
        shared: sharedKey === '.' ? '' : sharedKey.slice(2),
        mirrors: platforms.map(([runtime, root]) => {
          const subpath = `${root as string}${rest}`.slice(2)
          return { runtime, root: (root as string).slice(2), subpath, importPath: posix.join(packageName, subpath) }
        }),
      })
    }
  }
  return found.sort((a, b) => a.shared.localeCompare(b.shared))
}

/**
 * Folds the mirrored entries of a library into its generated API bundle, in place.
 *
 * @param bundlePath - The library's generated `api.json`
 * @param libPath - Absolute path to the library directory
 * @param packageName - The library's npm name
 */
export function foldBundle(bundlePath: string, libPath: string, packageName: string): void {
  const mirrored = isomorphicEntries(libPath, packageName)
  if (mirrored.length === 0) return
  const data = parse(readFileSync(bundlePath, 'utf-8')) as TypeDocOutput
  writeFileSync(bundlePath, stringify(foldIsomorphic(data, packageName, mirrored)))
}
