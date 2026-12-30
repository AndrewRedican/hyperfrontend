import type { TypeDocOutput } from '../src/components/api-reference/types'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { missingEntryModules } from '../src/components/api-reference/api-entries'

/** The part of a library manifest that names its entry points. */
interface ExportsManifest {
  /** The `exports` map */
  exports?: unknown
}

/**
 * The subpaths a library's `exports` map names, the root as an empty string; the manifest and
 * patterns are no entry points.
 *
 * @param libPath - Absolute path to the library directory
 * @returns The subpaths, without the leading `./`
 */
function exportedSubpaths(libPath: string): string[] {
  const manifest = parse(readFileSync(join(libPath, 'package.json'), 'utf-8')) as ExportsManifest
  if (!manifest.exports || typeof manifest.exports !== 'object') return []
  return keys(manifest.exports)
    .filter((key) => (key === '.' || key.startsWith('./')) && key !== './package.json' && !key.includes('*'))
    .map((key) => (key === '.' ? '' : key.slice(2)))
}

/**
 * Fail when a library exports an entry point its API bundle has no module for, which would
 * publish the entry's page with no reference.
 *
 * @param bundlePath - The library's generated `api.json`
 * @param libPath - Absolute path to the library directory
 * @param name - The library's display name, for the message
 * @param packageName - The library's npm name
 * @throws {Error} When an exported entry has no module
 */
export function assertEntryModules(bundlePath: string, libPath: string, name: string, packageName: string): void {
  const missing = missingEntryModules(parse(readFileSync(bundlePath, 'utf-8')) as TypeDocOutput, packageName, exportedSubpaths(libPath))
  if (missing.length > 0) {
    throw createError(`The API bundle of ${name} has no module for ${missing.map((subpath) => `'./${subpath}'`).join(', ')}`)
  }
}
