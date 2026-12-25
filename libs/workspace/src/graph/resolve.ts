/**
 * What an import specifier names, seen from a file: a workspace project through a path alias,
 * a package name or a relative path, an npm package, a Node built-in, or nothing known. A path
 * alias reaches every file but those of a project that takes the package from a registry for
 * itself, where the name means the installed package.
 *
 * @module graph/resolve
 */

import type { Glob } from '@hyperfrontend/linter/helpers'
import type { EntryNode, ProjectRecord, Resolution } from './model'
import { existsSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { join, posix } from 'node:path'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { createWeakMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/weak-map'
import { matchesAny } from '@hyperfrontend/linter/helpers'
import { registryPackages } from './own-install'
import { Role, roleOf } from './roles'

/** The Node modules a bare name may import. */
const BUILTINS = /*#__PURE__*/ createSet<string>(builtinModules)

/** The extensions tried for a path written without one, in order. */
const EXTENSIONS = ['.ts', '.tsx', '.d.ts', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.json']

/** What the resolver knows of the workspace. */
export interface Resolver {
  /** The workspace root, absolute. */
  readonly root: string
  /** The files, workspace-relative. */
  readonly files: ReadonlySet<string>
  /** The projects by name. */
  readonly projects: ReadonlyMap<string, ProjectRecord>
  /** The path aliases, from `tsconfig.base.json`, each to its targets. */
  readonly aliases: ReadonlyMap<string, readonly string[]>
  /** The projects by package name. */
  readonly packages: ReadonlyMap<string, ProjectRecord>
  /** The entries every project exposes, by id. */
  readonly entries: ReadonlyMap<string, EntryNode>
}

/**
 * The file a path names, with an extension or an index file supplied when the path has none.
 *
 * @param files - The workspace's files
 * @param path - The workspace-relative path, POSIX
 * @returns The file, or null when none matches
 *
 * @example An emitted `.js` name finds the TypeScript source behind it
 * ```typescript
 * const files = new Set(['libs/features/src/index.ts', 'libs/features/src/host/open.tsx'])
 * fileOf(files, 'libs/features/src/index.js') // => 'libs/features/src/index.ts'
 * fileOf(files, 'libs/features/src') // => 'libs/features/src/index.ts'
 * fileOf(files, 'libs/features/src/host/open') // => 'libs/features/src/host/open.tsx'
 * fileOf(files, 'libs/features/src/missing') // => null
 * ```
 */
export function fileOf(files: ReadonlySet<string>, path: string): string | null {
  if (files.has(path)) return path
  const candidates = [
    ...EXTENSIONS.map((extension) => `${path}${extension}`),
    ...EXTENSIONS.map((extension) => posix.join(path, `index${extension}`)),
  ]
  // why: TypeScript sources import each other by their emitted `.js` names.
  const swapped = /\.(m|c)?js$/.exec(path)
  if (swapped !== null)
    candidates.unshift(path.replace(/\.(m|c)?js$/, swapped[1] === undefined ? '.ts' : `.${swapped[1]}ts`), path.replace(/\.js$/, '.tsx'))
  return candidates.find((candidate) => files.has(candidate)) ?? null
}

/**
 * A path pattern with its wildcard, the first `*`, standing for a value taken literally.
 *
 * @param pattern - The pattern, as a tsconfig path alias or target writes it
 * @param value - What the wildcard stands for
 * @returns The pattern with the value in place of its wildcard, or as is when it has none
 *
 * @example Filling the alias target for a wildcard alias
 * ```typescript
 * substituteWildcard('libs/features/src/*.ts', 'host/open') // => 'libs/features/src/host/open.ts'
 * substituteWildcard('libs/features/src/index.ts', 'host/open') // => 'libs/features/src/index.ts'
 * ```
 */
export function substituteWildcard(pattern: string, value: string): string {
  const star = pattern.indexOf('*')
  return star === -1 ? pattern : `${pattern.slice(0, star)}${value}${pattern.slice(star + 1)}`
}

/** Each project table's projects by root, built on first use. */
const rootIndexes = /*#__PURE__*/ createWeakMap<ReadonlyMap<string, ProjectRecord>, Map<string, ProjectRecord>>()

/**
 * The project owning a file: the one with the deepest root above it, the workspace itself last.
 *
 * @param projects - The projects by name
 * @param file - The workspace-relative path
 * @returns The project, or null when the workspace has no root project
 *
 * @example The deepest root wins, the workspace itself catches the rest
 * ```typescript
 * const { projects } = workspaceGraph(root)
 * projectOfFile(projects, 'libs/features/e2e/src/open.spec.ts')?.name // => 'e2e-lib-features'
 * projectOfFile(projects, 'libs/features/src/index.ts')?.name // => 'lib-features'
 * projectOfFile(projects, 'tsconfig.base.json')?.root // => '.'
 * ```
 */
export function projectOfFile(projects: ReadonlyMap<string, ProjectRecord>, file: string): ProjectRecord | null {
  let index = rootIndexes.get(projects)
  if (index === undefined) {
    index = createMap([...projects.values()].map((project) => [project.root, project] as const))
    rootIndexes.set(projects, index)
  }
  for (let path = file; path !== '.' && posix.dirname(path) !== path; path = posix.dirname(path)) {
    const project = index.get(path)
    if (project !== undefined) return project
  }
  return index.get('.') ?? null
}

/**
 * The projects importable by their package names: those the root manifest's `workspaces` globs
 * cover, since Nx resolves a package name to a workspace project only for a package-manager
 * workspace.
 *
 * @param workspaces - The globs of the root manifest's `workspaces`, compiled
 * @param projects - The projects by name
 * @returns The map, empty when the root declares no workspaces
 *
 * @example Only projects under a declared workspace glob are importable by package name
 * ```typescript
 * import { compileGlob } from '@hyperfrontend/linter/helpers'
 *
 * const { projects } = workspaceGraph(root)
 * packagesOf([compileGlob('libs/*')], projects).has('@hyperfrontend/features') // => true
 * packagesOf([], projects).size // => 0
 * ```
 */
export function packagesOf(workspaces: readonly Glob[], projects: ReadonlyMap<string, ProjectRecord>): Map<string, ProjectRecord> {
  const packages = createMap<string, ProjectRecord>()
  for (const project of projects.values()) {
    const name = project.manifest?.name
    if (name !== undefined && !packages.has(name) && matchesAny(workspaces, project.root)) packages.set(name, project)
  }
  return packages
}

/**
 * Resolves a specifier seen from a file: a relative path or an alias target names the project
 * whose root holds it, whether or not the file exists; an alias that names no project falls
 * through to the package lookup, where a package name resolves to the file of the entry it names.
 * An alias does not reach a file of a project that takes the package from a registry for itself:
 * there the name is the installed package, as it is for the tools that project runs.
 *
 * @param resolver - What is known of the workspace
 * @param from - The importing file, workspace-relative
 * @param specifier - The specifier as written
 * @returns What it names
 *
 * @example The four kinds a specifier resolves to
 * ```typescript
 * const graph = workspaceGraph(root)
 * const from = 'libs/features/src/index.ts'
 * resolveSpecifier(graph, from, './host/open') // => { kind: 'project', project: <lib-features>, file: 'libs/features/src/host/open.ts', path: 'libs/features/src/host/open' }
 * resolveSpecifier(graph, from, '@hyperfrontend/nexus') // => { kind: 'project', project: <lib-nexus>, file: 'libs/nexus/src/index.ts', path: null }
 * resolveSpecifier(graph, from, 'node:path') // => { kind: 'builtin' }
 * resolveSpecifier(graph, from, 'typescript/lib/tsserverlibrary') // => { kind: 'npm', name: 'typescript' }
 * // 'unknown' is answered only where no project, the workspace root included, holds the path
 * ```
 *
 * @example An aliased name means the installed package to a project that installs it for itself
 * ```typescript
 * // apps/site has its own package-lock.json taking @acme/data from the registry, and extends no tsconfig of the workspace
 * resolveSpecifier(graph, 'apps/site/src/main.ts', '@acme/data') // => { kind: 'npm', name: '@acme/data' }
 * resolveSpecifier(graph, 'libs/report/src/index.ts', '@acme/data') // => { kind: 'project', project: <lib-data>, ... }
 * // the lint command loads a lint configuration under the workspace's aliases, whatever its project installs
 * resolveSpecifier(graph, 'apps/site/lint.config.ts', '@acme/data') // => { kind: 'project', project: <lib-data>, ... }
 * ```
 *
 * @example A relative path to a file that does not exist still names its project
 * ```typescript
 * const resolution = resolveSpecifier(graph, from, './missing')
 * if (resolution.kind === 'project') resolution.file // => null, the project is lib-features all the same
 * ```
 */
export function resolveSpecifier(resolver: Resolver, from: string, specifier: string): Resolution {
  if (specifier.startsWith('./') || specifier.startsWith('../'))
    return locate(resolver, posix.normalize(posix.join(posix.dirname(from), specifier)))
  const aliased = viaAlias(resolver, specifier)
  if (aliased !== null) return fromOwnInstall(resolver, from, specifier) ?? aliased
  if (specifier.startsWith('node:') || BUILTINS.has(specifier)) return { kind: 'builtin' }
  const packageName = packageNameOf(specifier)
  const owner = resolver.packages.get(packageName)
  // why: Nx resolves a package the importing file can load from a node_modules directory as npm before it looks for a workspace project of that name.
  if (owner !== undefined && !isInstalled(resolver.root, from, packageName))
    return { kind: 'project', project: owner, file: resolver.entries.get(specifier)?.file ?? null, path: null }
  return { kind: 'npm', name: packageName }
}

/**
 * The installed package an aliased specifier names for the importing file, where its project
 * takes the package from a registry for itself.
 *
 * @param resolver - What is known of the workspace
 * @param from - The importing file, workspace-relative
 * @param specifier - A specifier an alias matches
 * @returns The npm resolution, or null where the alias applies
 */
function fromOwnInstall(resolver: Resolver, from: string, specifier: string): Resolution | null {
  const project = projectOfFile(resolver.projects, from)
  const name = packageNameOf(specifier)
  if (project === null || !registryPackages(resolver.root, resolver.files, project).has(name)) return null
  // why: the lint command loads a project's lint configuration under the workspace's aliases, whatever the project installs
  return roleOf(from, project.root) === Role.LintConfig ? null : { kind: 'npm', name }
}

/** Each resolver's alias resolutions by specifier, which do not depend on the importing file. */
const aliasResolutions = /*#__PURE__*/ createWeakMap<Resolver, Map<string, Resolution | null>>()

/**
 * The project the first alias target of a specifier names that some project holds.
 *
 * @param resolver - What is known of the workspace
 * @param specifier - A specifier that is not relative
 * @returns The resolution, or null when no alias target lies in a project
 */
function viaAlias(resolver: Resolver, specifier: string): Resolution | null {
  let memo = aliasResolutions.get(resolver)
  if (memo === undefined) {
    memo = createMap()
    aliasResolutions.set(resolver, memo)
  }
  const known = memo.get(specifier)
  if (known !== undefined) return known
  const targets = aliasTargets(resolver.aliases, specifier).map((target) => locate(resolver, target))
  const found = targets.find((resolution) => resolution.kind === 'project') ?? null
  memo.set(specifier, found)
  return found
}

/**
 * Whether a package is installed in a node_modules directory above a file, up to the workspace root.
 *
 * @param root - The workspace root, absolute
 * @param from - The importing file, workspace-relative
 * @param packageName - The package looked for
 * @returns Whether a directory for it exists
 */
function isInstalled(root: string, from: string, packageName: string): boolean {
  let directory = posix.dirname(from)
  for (;;) {
    if (existsSync(join(root, directory, 'node_modules', packageName, 'package.json'))) return true
    if (directory === '.') return false
    directory = posix.dirname(directory)
  }
}

/**
 * The project holding a path, with the file the path names when one exists.
 *
 * @param resolver - What is known of the workspace
 * @param path - The workspace-relative path
 * @returns The project, or nothing known when no project holds the path
 */
function locate(resolver: Resolver, path: string): Resolution {
  const project = projectOfFile(resolver.projects, path)
  return project === null ? { kind: 'unknown', path } : { kind: 'project', project, file: fileOf(resolver.files, path), path }
}

/**
 * The targets of the alias a specifier matches, exactly or through a wildcard.
 *
 * @param aliases - The path aliases
 * @param specifier - The specifier matched against the patterns
 * @returns The target paths, none when no alias matches
 */
function aliasTargets(aliases: ReadonlyMap<string, readonly string[]>, specifier: string): readonly string[] {
  const exact = aliases.get(specifier)
  if (exact !== undefined) return exact
  for (const [pattern, targets] of aliases) {
    const captured = wildcardCapture(pattern, specifier)
    if (captured !== null) return targets.map((target) => substituteWildcard(target, captured))
  }
  return []
}

/**
 * What the wildcard of an alias pattern stands for in a specifier the pattern matches.
 *
 * @param pattern - The alias, as a tsconfig path alias writes it
 * @param specifier - The specifier matched against it
 * @returns The text in the wildcard's place, or null when the pattern has no wildcard or does not match
 *
 * @example Only a pattern with a wildcard captures
 * ```typescript
 * wildcardCapture('@acme/data/*', '@acme/data/csv/read') // => 'csv/read'
 * wildcardCapture('@acme/data/*', '@acme/report') // => null
 * wildcardCapture('@acme/data', '@acme/data') // => null, an exact alias has nothing to capture
 * ```
 */
export function wildcardCapture(pattern: string, specifier: string): string | null {
  const star = pattern.indexOf('*')
  if (star === -1) return null
  const prefix = pattern.slice(0, star)
  const suffix = pattern.slice(star + 1)
  if (specifier.length < prefix.length + suffix.length || !specifier.startsWith(prefix) || !specifier.endsWith(suffix)) return null
  return specifier.slice(prefix.length, specifier.length - suffix.length)
}

/**
 * The package a specifier names: its first segment, or its first two for a scoped package.
 *
 * @param specifier - The bare specifier
 * @returns The package name, scope included
 *
 * @example Scoped and unscoped subpaths
 * ```typescript
 * packageNameOf('@hyperfrontend/features/host') // => '@hyperfrontend/features'
 * packageNameOf('typescript/lib/tsserverlibrary') // => 'typescript'
 * ```
 */
export function packageNameOf(specifier: string): string {
  const segments = specifier.split('/')
  return specifier.startsWith('@') ? segments.slice(0, 2).join('/') : (segments[0] as string)
}
