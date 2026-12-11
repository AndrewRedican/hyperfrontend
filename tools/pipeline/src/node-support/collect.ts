/**
 * Reads what the Node.js support check is held against from the workspace's files: every
 * publishable library with the floor it declares, whether it declares a command, the first
 * Node.js built-in its sources import and its first-party dependencies; and the releases the
 * workspace itself pins.
 *
 * @module node-support/collect
 */

import type { BuiltinImport, SupportedApplication, SupportedPackage, WorkspacePins } from './models'
import { relative, sep, posix } from 'node:path'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { exists, join, readDirectory, readFileContent, readFileIfExists, readJsonFileIfExists } from '@hyperfrontend/project-scope/core'
import { publishableLibraryDirectories } from '../compatibility-matrix/collect'
import { CONTAINER_FILE, GENERATOR_FILE, PIN_FILE, ROOT_MANIFEST } from './check'

/** The directory the applications of the workspace live under, workspace-relative. */
const APPLICATIONS_DIRECTORY = 'apps'

/** How many directories below the applications directory a manifest may sit. */
const APPLICATION_DEPTH = 3

/** The scope a first-party package is published under. */
const FIRST_PARTY_SCOPE = '@hyperfrontend/'

/** The directories of a library's sources that hold no code the package ships. */
const SKIPPED_DIRECTORIES = ['node_modules', '__test-utils__']

/** The endings of a source file the scan reads. */
const SOURCE_ENDINGS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs']

/** What marks a file as a test or a declaration, which no package ships as code. */
const UNSHIPPED_MARKS = ['.spec.', '.test.', '.d.ts']

/** What precedes the generators' default floor in their source, up to its opening quote. */
const GENERATOR_MARK = "DEFAULT_NODE_ENGINE = '"

/** The words that bring a module in, each followed directly by the module's name in quotes. */
const IMPORT_WORDS = ['from ', 'import ', 'import(', 'require(']

/** The members of a manifest the check reads. */
interface Manifest {
  /** The package's name. */
  readonly name?: unknown
  /** The commands the package installs. */
  readonly bin?: unknown
  /** The runtimes the package declares. */
  readonly engines?: Readonly<Record<string, unknown>>
  /** Runtime dependencies. */
  readonly dependencies?: Readonly<Record<string, unknown>>
  /** Peer dependencies. */
  readonly peerDependencies?: Readonly<Record<string, unknown>>
}

/** The members of the development container's definition the check reads. */
interface ContainerDefinition {
  /** The features the container installs, each with its options. */
  readonly features?: Readonly<Record<string, Readonly<Record<string, unknown>>>>
}

/**
 * A path with forward slashes, relative to the workspace.
 *
 * @param root - The workspace root, absolute
 * @param path - An absolute path below it
 * @returns The workspace-relative path
 */
function workspacePath(root: string, path: string): string {
  return relative(root, path).split(sep).join(posix.sep)
}

/**
 * A text when a value is one, else null.
 *
 * @param value - Any value
 * @returns The text, or null for anything else and for an empty text
 */
function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

/**
 * The Node.js built-in a line of source brings in.
 *
 * @param line - One line of a source file
 * @returns The built-in, such as `node:fs`, or null when the line brings none in or is a comment
 */
export function builtinOf(line: string): string | null {
  const text = line.trimStart()
  if (text.startsWith('*') || text.startsWith('//')) return null
  for (const word of IMPORT_WORDS) {
    for (const quote of ["'", '"']) {
      const start = text.indexOf(`${word}${quote}node:`)
      if (start !== -1) return text.slice(start + word.length + 1, text.indexOf(quote, start + word.length + 1))
    }
  }
  return null
}

/**
 * Finds the first source file under a directory that imports a Node.js built-in, leaving out
 * tests, test utilities and declarations.
 *
 * @param root - The workspace root, absolute
 * @param directory - The directory to search, absolute
 * @returns The file and the built-in, or null when no source imports one
 */
function firstBuiltin(root: string, directory: string): BuiltinImport | null {
  if (!exists(directory)) return null
  const entries = readDirectory(directory).sort((left, right) => (left.name < right.name ? -1 : 1))
  for (const entry of entries) {
    if (entry.isDirectory) {
      const found = SKIPPED_DIRECTORIES.includes(entry.name) ? null : firstBuiltin(root, entry.path)
      if (found !== null) return found
    } else if (SOURCE_ENDINGS.some((ending) => entry.name.endsWith(ending)) && !UNSHIPPED_MARKS.some((mark) => entry.name.includes(mark))) {
      for (const line of readFileContent(entry.path).split(/\r?\n/)) {
        const module = builtinOf(line)
        if (module !== null) return { file: workspacePath(root, entry.path), module }
      }
    }
  }
  return null
}

/**
 * Reads every publishable library of the workspace as the check needs it.
 *
 * @param root - The workspace root, absolute
 * @returns The libraries that carry a package name, sorted by it
 */
export function collectPackages(root: string): SupportedPackage[] {
  const packages: SupportedPackage[] = []
  for (const directory of publishableLibraryDirectories(root)) {
    const manifest = readJsonFileIfExists<Manifest>(join(directory, 'package.json'))
    const name = textOrNull(manifest?.name)
    if (manifest === null || name === null) continue
    packages.push({
      name,
      manifest: workspacePath(root, join(directory, 'package.json')),
      engine: textOrNull(manifest.engines?.['node']),
      command: manifest.bin !== undefined,
      builtin: firstBuiltin(root, join(directory, 'src')),
      dependencies: [...keys(manifest.dependencies ?? {}), ...keys(manifest.peerDependencies ?? {})].filter((dependency) =>
        dependency.startsWith(FIRST_PARTY_SCOPE)
      ),
    })
  }
  return packages.sort((left, right) => (left.name < right.name ? -1 : 1))
}

/**
 * Finds the manifests under a directory that declare a Node.js range, down to a depth.
 *
 * @param root - The workspace root, absolute
 * @param directory - The directory to search, absolute
 * @param depth - How many levels below it are still searched
 * @returns The applications, sorted by manifest
 */
function applicationsUnder(root: string, directory: string, depth: number): SupportedApplication[] {
  if (!exists(directory)) return []
  const found: SupportedApplication[] = []
  const engine = textOrNull(readJsonFileIfExists<Manifest>(join(directory, 'package.json'))?.engines?.['node'])
  if (engine !== null) found.push({ manifest: workspacePath(root, join(directory, 'package.json')), engine })
  const entries = depth === 0 ? [] : readDirectory(directory).sort((left, right) => (left.name < right.name ? -1 : 1))
  for (const entry of entries) {
    if (entry.isDirectory && !entry.name.startsWith('.') && !SKIPPED_DIRECTORIES.includes(entry.name)) {
      found.push(...applicationsUnder(root, entry.path, depth - 1))
    }
  }
  return found
}

/**
 * Reads every application of the workspace whose manifest declares a Node.js range.
 *
 * @param root - The workspace root, absolute
 * @returns The applications, sorted by manifest
 */
export function collectApplications(root: string): SupportedApplication[] {
  return applicationsUnder(root, join(root, APPLICATIONS_DIRECTORY), APPLICATION_DEPTH)
}

/**
 * Reads the releases the workspace itself declares: the one its version file pins, the range of
 * its root manifest, the one its development container installs and the range its generators
 * give a package that declares none.
 *
 * @param root - The workspace root, absolute
 * @returns The four, each null where the file is missing or names none
 */
export function readPins(root: string): WorkspacePins {
  const pinned = (readFileIfExists(join(root, PIN_FILE)) ?? '').trim()
  const features = readJsonFileIfExists<ContainerDefinition>(join(root, CONTAINER_FILE))?.features ?? {}
  const feature = keys(features).find((name) => name.includes('/node:'))
  const generator = readFileIfExists(join(root, GENERATOR_FILE)) ?? ''
  const marked = generator.indexOf(GENERATOR_MARK)
  return {
    pin: textOrNull(pinned.startsWith('v') ? pinned.slice(1) : pinned),
    engine: textOrNull(readJsonFileIfExists<Manifest>(join(root, ROOT_MANIFEST))?.engines?.['node']),
    container: feature === undefined ? null : textOrNull(features[feature]['version']),
    generated:
      marked === -1 ? null : generator.slice(marked + GENERATOR_MARK.length, generator.indexOf("'", marked + GENERATOR_MARK.length)),
  }
}
