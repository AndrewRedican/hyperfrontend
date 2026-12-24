/**
 * The prettier configuration a new workspace starts from: the style the generators write code
 * in, written where the repository has none of its own in a place prettier reads.
 *
 * @module generators/workspace/prettier
 */

import type { Tree } from '../../runner/contract'
import type { Prettier } from '../shared/format'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { findUpwardWhere, readFileIfExists } from '@hyperfrontend/project-scope/core'

/** The file of the prettier configuration a new workspace is given. */
export const PRETTIER_FILE = '.prettierrc'

/** How the generators write code, which formatting keeps: single quotes, no semicolons, lines up to 140 characters. */
export const PRETTIER_CONFIG = { semi: false, singleQuote: true, trailingComma: 'es5', printWidth: 140 } as const

/** The files of a directory that prettier reads a configuration from, beside a field of its manifests. */
const PRETTIER_FILES: readonly string[] = [
  PRETTIER_FILE,
  ...['json', 'json5', 'yaml', 'yml', 'toml', 'js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map((extension) => `${PRETTIER_FILE}.${extension}`),
  ...['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map((extension) => `prettier.config.${extension}`),
]

/** A top-level `prettier` key of a YAML manifest. */
const YAML_FIELD = /^prettier\s*:/m

/** How the files of one directory are read. */
interface DirectoryReader {
  /** Whether a file of the directory exists. */
  readonly exists: (file: string) => boolean
  /** A file of the directory, or null where there is none. */
  readonly read: (file: string) => string | null
}

/**
 * Whether a JSON manifest holds a `prettier` field.
 *
 * @param text - The manifest, or null where there is none
 * @returns True for a manifest that parses and names prettier
 */
function namesPrettier(text: string | null): boolean {
  if (text === null) return false
  try {
    return (parse(text) as Record<string, unknown>)['prettier'] !== undefined
  } catch {
    return false
  }
}

/**
 * Whether a directory holds a prettier configuration: a file of its own, or a field of its
 * `package.json` or `package.yaml`.
 *
 * @param directory - How its files are read
 * @returns True when prettier reads a configuration there
 */
function configuredIn(directory: DirectoryReader): boolean {
  if (PRETTIER_FILES.some((file) => directory.exists(file))) return true
  return namesPrettier(directory.read('package.json')) || YAML_FIELD.test(directory.read('package.yaml') ?? '')
}

/**
 * How the files of a directory on disk are read.
 *
 * @param path - The directory, absolute
 * @returns Its reader
 */
function onDisk(path: string): DirectoryReader {
  return { exists: (file) => existsSync(join(path, file)), read: (file) => readFileIfExists(join(path, file)) }
}

/**
 * Whether prettier would read a configuration for the workspace: at its root, as the tree holds
 * it, or, where the workspace is not the root of its repository, in a directory above it up to
 * that root.
 *
 * @param tree - The tree, rooted at the workspace
 * @returns True when the repository configures prettier already
 *
 * @example A workspace in a directory of a repository whose root configures prettier
 * ```typescript
 * prettierConfigured(tree) // => true for /repo/tools/workspace when /repo/.prettierrc exists
 * ```
 */
export function prettierConfigured(tree: Tree): boolean {
  if (configuredIn({ exists: (file) => tree.exists(file), read: (file) => tree.read(file, 'utf-8') })) return true
  if (existsSync(join(tree.root, '.git'))) return false
  const found = findUpwardWhere(dirname(tree.root), (path) => existsSync(join(path, '.git')) || configuredIn(onDisk(path)))
  return found !== null && configuredIn(onDisk(found))
}

/**
 * Whether the workspace holds no code of its own yet: it is in no repository, its repository has
 * no commit, or git tracks nothing in it but the root manifest. Code committed before the
 * workspace was set up was formatted by some other rule, which a configuration written now would
 * rewrite.
 *
 * @param root - The workspace root, absolute
 * @returns True when nothing in the workspace is tracked beyond its root manifest
 *
 * @example A repository whose code was committed before the workspace was set up
 * ```typescript
 * untrackedWorkspace('/repo') // => false once /repo/src/index.ts is committed; true in a fresh git init
 * ```
 */
export function untrackedWorkspace(root: string): boolean {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: root, stdio: 'ignore' })
  } catch {
    return true
  }
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  return tracked.split('\0').every((file) => file === '' || file === 'package.json')
}

/**
 * Prettier reading the configuration a run writes, which is not on disk until the tree is
 * committed, over what it finds there.
 *
 * @param prettier - The workspace's prettier
 * @returns The same prettier, with the written configuration applying to every file
 *
 * @example Formatting what a run wrote by the configuration it wrote beside it
 * ```typescript
 * await formatFiles(tree, withWrittenConfig(prettierOf(tree.root)))
 * ```
 */
export function withWrittenConfig(prettier: Prettier): Prettier {
  return {
    format: (source, options) => prettier.format(source, options),
    getFileInfo: (file, options) => prettier.getFileInfo(file, options),
    resolveConfig: async (file, options) => ({ ...(await prettier.resolveConfig(file, options)), ...PRETTIER_CONFIG }),
  }
}
