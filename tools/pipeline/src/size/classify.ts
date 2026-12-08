/**
 * What each file of a package is for and what module format it is, read from its path and,
 * for an executable, its first bytes.
 *
 * @module size/classify
 */

import type { FileFormat, FileRole } from '@hyperfrontend/badges/size-report'
import { posix } from 'node:path'

/** What a file is, as the report states it. */
export interface Classified {
  /** What the file is for. */
  readonly role: FileRole
  /** The package a bundled dependency's file belongs to; null for any other role. */
  readonly owner: string | null
  /** The module format of a JS file; null for any other file. */
  readonly format: FileFormat | null
  /** Whether the file's name ends `.min.js`. */
  readonly minified: boolean
}

// note: the first bytes of an executable: ELF, Mach-O in both byte orders and widths, a universal Mach-O, and PE
const MAGIC: readonly (readonly number[])[] = [
  [0x7f, 0x45, 0x4c, 0x46],
  [0xfe, 0xed, 0xfa, 0xce],
  [0xfe, 0xed, 0xfa, 0xcf],
  [0xce, 0xfa, 0xed, 0xfe],
  [0xcf, 0xfa, 0xed, 0xfe],
  [0xca, 0xfe, 0xba, 0xbe],
  [0x4d, 0x5a],
]

/**
 * The module format of a file by its name.
 *
 * @param name - The file's base name.
 * @returns The format, or null for a file that is no JavaScript.
 */
function formatOf(name: string): FileFormat | null {
  if (name.endsWith('.mjs')) return 'esm'
  if (name.endsWith('.cjs')) return 'cjs'
  if (!name.endsWith('.js')) return null
  if (name.endsWith('.iife.js') || name.endsWith('.iife.min.js')) return 'iife'
  if (name.endsWith('.umd.js') || name.endsWith('.umd.min.js')) return 'umd'
  return 'script'
}

/**
 * The package a path under `_dependencies/` belongs to: one segment, or two for a scoped name.
 *
 * @param segments - The path's segments after `_dependencies`.
 * @returns The package's name.
 */
function ownerOf(segments: readonly string[]): string {
  const [first = '', second = ''] = segments
  return first.startsWith('@') ? `${first}/${second}` : first
}

/**
 * Classifies a file, rules tried in order: the manifest, declarations, licences, other Markdown, executables by their first bytes,
 * bundled workspace and npm packages under `_dependencies/`, code shared between entries under `_shared/`, any other JavaScript as the
 * package's own, and anything else as other.
 *
 * @param path - The path inside the package.
 * @param bytes - The file's bytes as the tarball holds them.
 * @returns Its role, owner, format and whether it is minified.
 *
 * @example A bundled workspace package's ESM file
 * ```typescript
 * classify('_dependencies/@hyperfrontend/json-utils/index.mjs', Buffer.from(''))
 * // => { role: 'workspace', owner: '@hyperfrontend/json-utils', format: 'esm', minified: false }
 * ```
 */
export function classify(path: string, bytes: Buffer): Classified {
  const segments = path.split(posix.sep)
  const name = segments[segments.length - 1] as string
  const format = formatOf(name)
  const minified = name.endsWith('.min.js')
  const as = (role: FileRole, owner: string | null = null, keep: FileFormat | null = format): Classified => ({
    role,
    owner,
    format: keep,
    minified,
  })
  if (path === 'package.json') return as('manifest', null, null)
  if (/\.d\.[cm]?ts(?:\.map)?$/.test(name)) return as('types', null, null)
  if (name.startsWith('LICENSE') || name.startsWith('THIRD_PARTY_LICENSES')) return as('licences', null, null)
  if (name.endsWith('.md')) return as('docs', null, null)
  if (MAGIC.some((magic) => magic.every((byte, index) => bytes[index] === byte))) return as('binary', null, null)
  if (segments[0] === '_dependencies' && segments.length > 2) {
    const owner = ownerOf(segments.slice(1))
    return as(owner.startsWith('@hyperfrontend/') ? 'workspace' : 'npm', owner)
  }
  if (segments[0] === '_shared') return as('shared')
  return format === null ? as('other') : as('own')
}
