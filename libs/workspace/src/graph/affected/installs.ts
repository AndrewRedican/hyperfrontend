/**
 * What a change to the root `package-lock.json` comes to: the packages installed differently, and
 * for each the files that load it, so a task is selected only where it answers to one. A package
 * is compared by what it installs wherever it sits: itself and everything it reaches through its
 * dependencies, each resolved the way Node.js resolves it.
 *
 * The comparison follows what the imports and the manifests of the workspace show. A package of
 * types alone is loaded only where a file imports what it describes. Any other package can also be
 * loaded where no import shows it, by a preload or a worker of the project that imports it, so it
 * answers for every task using that project. A package that reaches a task some other way answers
 * to no file, and the change then selects every task: one that ships a command, one a target runs
 * as its executor, and one that is declared yet imported nowhere by name.
 *
 * @module graph/affected/installs
 */

import type { WorkspaceGraph } from '../build'
import type { LockEntry, LockFile } from '../lockfile'
import type { EdgePath, PackageManifest, ProjectRecord } from '../model'
import { posix } from 'node:path'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { entries, fromEntries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { compareText } from '../order'
import { registryPackages } from '../own-install'
import { packageNameOf } from '../resolve'

/** The lock file of the workspace, whose change is judged package by package when its previous content is at hand. */
export const LOCK_FILE = 'package-lock.json'

/** The root manifest, whose change is judged apart from the packages it asks for when its previous content is at hand. */
export const ROOT_MANIFEST = 'package.json'

/** The directory packages are installed in. */
const MODULES = 'node_modules'

/** What separates the directory an install serves from the name of the package installed there. */
const INSTALLED = `${MODULES}/`

/** The fields of a lock file entry naming the packages it loads. */
const DEPENDENCY_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies'] as const

/** The manifest sections whose packages a project depends on. */
const DEPENDENCY_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const

/** The fields of a root manifest that ask for packages, which the lock file answers. */
const REQUESTS = [...DEPENDENCY_SECTIONS, 'overrides'] as const

/** What stands for the dependency of a link on the directory it points at. */
const LINKED = 'link'

/** The prefix of the id of an installed package. */
const EXTERNAL = 'external:'

/** The scope of the packages that hold the types of another. */
const TYPES_SCOPE = '@types/'

/** What separates the scope from the name in a types package of a scoped package. */
const SCOPE_SEPARATOR = '__'

/** A place a package is installed for the files of the workspace. */
export interface Install {
  /** The package. */
  readonly name: string
  /** The directory whose files load the package from there, with its trailing slash; empty for the workspace itself. */
  readonly under: string
}

/** One load of a package installed differently. */
export interface PackageLoad {
  /** The package installed differently. */
  readonly name: string
  /** What the loading file writes: the specifier it imports, or the manifest key declaring the package. */
  readonly written: string
  /** The project owning the loading file. */
  readonly project: string
  /** Whether the loading file is a manifest declaring the package, as against a file importing it. */
  readonly declared: boolean
  /** Whether the package holds code that runs, as against types alone, which only the files importing what they describe load. */
  readonly runs: boolean
}

/** A package installed differently that no file answers for. */
export interface Unattributed {
  /** The package. */
  readonly name: string
  /** Why any task may load it. */
  readonly why: string
}

/** What the packages installed differently come to. */
export interface Attribution {
  /** The first package no file answers for, or null when the loads account for every one. */
  readonly unattributed: Unattributed | null
  /** The first load of each loading file, the files sorted; none when a package is unattributed. */
  readonly loads: ReadonlyMap<string, PackageLoad>
}

/** What the attribution reads besides the graph: the lock files and the root manifests at the base and at the head. */
export interface InstallRecords {
  /** The lock files compared. */
  readonly locks: readonly LockFile[]
  /** The root manifests, where they could be read. */
  readonly manifests: readonly (PackageManifest | null | undefined)[]
}

/** A dependency of a lock file entry: the name it is depended on by, and the entry it resolves to. */
type Dependency = readonly [name: string, path: string]

/** A lock file's entries, with the dependencies resolved so far. */
interface Installed {
  /** The entries by path. */
  readonly packages: ReadonlyMap<string, LockEntry>
  /** The resolved dependencies of each entry asked about. */
  readonly dependencies: Map<string, readonly Dependency[]>
}

/**
 * The entries of a lock file, ready to have their dependencies resolved.
 *
 * @param packages - The entries as the lock file writes them
 * @returns The entries by path, with no dependency resolved yet
 */
function installedBy(packages: Readonly<Record<string, LockEntry>>): Installed {
  // why: the file is read as it was written, and an entry that is no object installs nothing
  return { packages: createMap(entries(packages).map(([path, entry]) => [path, { ...entry }])), dependencies: createMap() }
}

/**
 * What an entry is, wherever it sits: the name of its package, its version, and the checksum of
 * what was fetched or, without one, where it was fetched from.
 *
 * @param packages - The entries by path
 * @param path - The entry's path
 * @returns The identity, the same for one package at two paths
 */
function identityOf(packages: ReadonlyMap<string, LockEntry>, path: string): string {
  const entry = packages.get(path) as LockEntry
  return [path.split(INSTALLED).pop(), entry.version, entry.integrity ?? entry.resolved].join(' ')
}

/**
 * The entry a dependency of an entry resolves to, as Node.js resolves it: the `node_modules` of
 * the entry itself, then that of each directory above it.
 *
 * @param packages - The entries by path
 * @param from - The path of the depending entry
 * @param name - The package depended on
 * @returns The path of the entry, or undefined when the lock file installs none
 */
function resolve(packages: ReadonlyMap<string, LockEntry>, from: string, name: string): string | undefined {
  const directories = [from]
  // why: the directory above the topmost one is itself, whether the path is relative or rooted
  for (let directory = from; directory !== posix.dirname(directory); directory = posix.dirname(directory)) {
    directories.push(posix.dirname(directory))
  }
  return directories.map((directory) => posix.join(directory, MODULES, name)).find((candidate) => packages.has(candidate))
}

/**
 * The dependencies of an entry, each with the entry it resolves to. A dependency no entry
 * resolves, such as an optional one the platform lacks, is left out.
 *
 * @param installed - The lock file's entries
 * @param path - The entry's path
 * @returns The resolved dependencies, remembered
 */
function dependenciesOf(installed: Installed, path: string): readonly Dependency[] {
  const known = installed.dependencies.get(path)
  if (known !== undefined) return known
  const { packages } = installed
  const entry = packages.get(path) as LockEntry
  // why: a link installs nothing itself; what loads through it is the directory it points at, where the lock file has an entry for it
  const targets: (readonly [string, string | undefined])[] =
    entry.link === true
      ? [[LINKED, packages.has(entry.resolved as string) ? entry.resolved : undefined]]
      : DEPENDENCY_FIELDS.flatMap((field) => keys(entry[field] ?? {})).map((name) => [name, resolve(packages, path, name)])
  const found = targets.filter((target): target is Dependency => target[1] !== undefined)
  installed.dependencies.set(path, found)
  return found
}

/**
 * What a lock file installs for one entry: the entry and every dependency link reachable from it,
 * each end named by what it is. Two lock files that install the same for an entry give the same
 * text, wherever they place the packages.
 *
 * @param installed - The lock file's entries
 * @param path - The entry's path
 * @returns The installation as one comparable text, or null when the lock file has no such entry
 */
function installationOf(installed: Installed, path: string): string | null {
  const { packages } = installed
  if (!packages.has(path)) return null
  const lines = createSet([identityOf(packages, path)])
  const seen = createSet([path])
  const pending = [path]
  for (let from = pending.pop(); from !== undefined; from = pending.pop()) {
    for (const [name, target] of dependenciesOf(installed, from)) {
      lines.add(`${identityOf(packages, from)} > ${name} > ${identityOf(packages, target)}`)
      // why: a package that depends on one already followed, itself included, ends there
      if (seen.has(target)) continue
      seen.add(target)
      pending.push(target)
    }
  }
  return [...lines].sort(compareText).join('\n')
}

/**
 * The packages two lock files install differently for the files of the workspace: each package
 * its own `node_modules` holds, or that of a directory in it, whose installation differs or which
 * only one of them installs. Where a package sits below another does not count.
 *
 * @param previous - The lock file at the base of the change
 * @param current - The lock file at the head
 * @returns The installs that differ, sorted, or null when the two cannot be compared: one has no `packages`, or their `lockfileVersion` differs
 *
 * @example A bump of a package another depends on is a different install of both
 * ```typescript
 * const dom = { version: '2.0.0', dependencies: { parser: '^8.0.0' } }
 * const before = { lockfileVersion: 3, packages: { 'node_modules/dom': dom, 'node_modules/parser': { version: '8.0.0' } } }
 * const after = { lockfileVersion: 3, packages: { 'node_modules/dom': dom, 'node_modules/parser': { version: '8.1.1' } } }
 * installedDifferently(before, after) // => [{ name: 'dom', under: '' }, { name: 'parser', under: '' }]
 * ```
 *
 * @example A package moved below the one that depends on it is installed the same
 * ```typescript
 * const nested = { lockfileVersion: 3, packages: { 'node_modules/dom': dom, 'node_modules/dom/node_modules/parser': { version: '8.0.0' } } }
 * installedDifferently(nested, before) // => [{ name: 'parser', under: '' }], which only one of them holds for the workspace's files
 * installedDifferently(before, { ...after, lockfileVersion: 2 }) // => null
 * ```
 */
export function installedDifferently(previous: LockFile, current: LockFile): readonly Install[] | null {
  if (!previous.packages || !current.packages || previous.lockfileVersion !== current.lockfileVersion) return null
  const before = installedBy(previous.packages)
  const after = installedBy(current.packages)
  // why: a file loads a package from the node_modules of a directory above it, never from one below another package
  const served = [...createSet([...before.packages.keys(), ...after.packages.keys()])].filter((path) => path.split(INSTALLED).length === 2)
  return served
    .filter((path) => installationOf(before, path) !== installationOf(after, path))
    .sort(compareText)
    .map((path) => ({ name: path.slice(path.indexOf(INSTALLED) + INSTALLED.length), under: path.slice(0, path.indexOf(INSTALLED)) }))
}

/**
 * The package a types package describes, which whatever imports that package loads the types of.
 *
 * @param name - A package name
 * @returns The described package, or none for a package that is not under the types scope
 */
function describedBy(name: string): string[] {
  if (!name.startsWith(TYPES_SCOPE)) return []
  const [scope, ...rest] = name.slice(TYPES_SCOPE.length).split(SCOPE_SEPARATOR)
  return [rest.length === 0 ? (scope as string) : `@${scope}/${rest.join(SCOPE_SEPARATOR)}`]
}

/**
 * Whether a lock file installs a command with an entry, its own or that of the directory it links.
 *
 * @param lock - The lock file
 * @param path - The entry's path
 * @returns True when an install links a command any task can run
 */
function shipsCommand(lock: LockFile, path: string): boolean {
  const packages = lock.packages ?? {}
  const entry = packages[path]
  return (entry?.link === true ? packages[entry.resolved as string] : entry)?.bin !== undefined
}

/**
 * Who loads the packages installed differently. A file loads a package when it imports it, and a
 * project's manifest when it declares it; a types package is loaded by whatever loads the package
 * it describes. A load counts where the install serves the file's directory and the file's
 * project does not take the package from an install of its own. The root manifest answers for no
 * package, since it declares all of them.
 *
 * A package is attributed to its loads when a file imports it, it ships no command and no target
 * runs it as an executor. Any other package that something declares or loads is unattributed. One
 * that nothing declares and nothing loads is reached only through the packages that depend on
 * it, which are installed differently themselves.
 *
 * @param graph - The graph at the head of the change
 * @param installs - The installs that differ
 * @param records - The lock files and the root manifests at the base and at the head
 * @returns The loads by loading file, or the first package no file answers for
 *
 * @example The importers of a package, and of the package its types describe
 * ```typescript
 * attributeInstalls(graph, [{ name: '@types/dom', under: '' }], { locks, manifests })
 * // => { unattributed: null, loads: Map { 'libs/view/src/index.ts' => { name: '@types/dom', written: 'dom', project: 'lib-view', declared: false, runs: false } } }
 * ```
 *
 * @example A package that ships a command answers to no file
 * ```typescript
 * attributeInstalls(graph, [{ name: 'typescript', under: '' }], { locks, manifests }).unattributed
 * // => { name: 'typescript', why: 'typescript ships a command any task may run' }
 * ```
 */
export function attributeInstalls(graph: WorkspaceGraph, installs: readonly Install[], records: InstallRecords): Attribution {
  const places = createMap<string, string[]>()
  const subjects = createMap<string, string[]>()
  const imports = createMap<string, Map<string, PackageLoad>>()
  const declarations = createMap<string, Map<string, PackageLoad>>()
  for (const { name, under } of installs) {
    if (!places.has(name)) {
      for (const loaded of [name, ...describedBy(name)]) subjects.set(loaded, [...(subjects.get(loaded) ?? []), name])
      imports.set(name, createMap())
      declarations.set(name, createMap())
    }
    places.set(name, [...(places.get(name) ?? []), under])
  }
  const serves = (name: string, path: string): boolean => (places.get(name) as string[]).some((under) => path.startsWith(under))
  const declared = createSet<string>()
  for (const manifest of records.manifests) {
    for (const loaded of DEPENDENCY_SECTIONS.flatMap((section) => keys(manifest?.[section] ?? {}))) {
      for (const name of subjects.get(loaded) ?? []) if (serves(name, ROOT_MANIFEST)) declared.add(name)
    }
  }
  const executors = createMap<string, string>()
  for (const node of graph.nodes.values()) {
    if (node.kind === 'tool' && node.project === null) executors.set(packageNameOf(node.id.split(':')[0] as string), node.id)
  }
  for (const edge of graph.records) {
    const { file } = edge.evidence
    // why: the root manifest declares every package the workspace installs, so it tells no task from another
    if (!edge.target.startsWith(EXTERNAL) || file === ROOT_MANIFEST) continue
    const project = graph.projectOf(file) as ProjectRecord
    const declares = edge.evidence.kind === 'configuration'
    const written = edge.evidence.kind === 'configuration' ? edge.evidence.key : (edge.path as EdgePath).specifier
    for (const name of subjects.get(edge.target.slice(EXTERNAL.length, edge.target.lastIndexOf('@'))) ?? []) {
      const found = (declares ? declarations : imports).get(name) as Map<string, PackageLoad>
      if (found.has(file) || !serves(name, file) || registryPackages(graph.root, graph.files, project).has(name)) continue
      found.set(file, { name, written, project: project.name, declared: declares, runs: !name.startsWith(TYPES_SCOPE) })
    }
  }
  const loads = createMap<string, PackageLoad>()
  // why: a file keeps its first load, and a package that runs answers for more tasks than one of types alone
  const names = [...places.keys()].sort(
    (left, right) => Number(left.startsWith(TYPES_SCOPE)) - Number(right.startsWith(TYPES_SCOPE)) || compareText(left, right)
  )
  for (const name of names) {
    const importing = imports.get(name) as Map<string, PackageLoad>
    const declaring = declarations.get(name) as Map<string, PackageLoad>
    const executor = executors.get(name)
    const command = records.locks.some((lock) =>
      (places.get(name) as string[]).some((under) => shipsCommand(lock, `${under}${INSTALLED}${name}`))
    )
    const why = command
      ? `${name} ships a command any task may run`
      : executor !== undefined
        ? `a target runs ${executor}`
        : importing.size === 0
          ? 'nothing imports it by name'
          : null
    if (why === null) {
      for (const [file, load] of [...importing, ...declaring]) if (!loads.has(file)) loads.set(file, load)
    } else if (importing.size > 0 || declaring.size > 0 || executor !== undefined || declared.has(name)) {
      return { unattributed: { name, why }, loads: createMap() }
    }
  }
  return { unattributed: null, loads: createMap([...loads].sort(([left], [right]) => compareText(left, right))) }
}

/**
 * Whether two root manifests say the same besides the packages they ask for: their dependency
 * sections and their overrides, which the lock file answers.
 *
 * @param previous - The manifest at the base of the change
 * @param current - The manifest at the head
 * @returns True when every other field is as it was
 *
 * @example A bumped dependency asks for a package; a changed script does not
 * ```typescript
 * const before = { name: '@acme/root', scripts: { test: 'hf run-many -t test' }, devDependencies: { jsdom: '26.0.0' } }
 * sameBesidesRequests(before, { ...before, devDependencies: { jsdom: '27.0.0' } }) // => true
 * sameBesidesRequests(before, { ...before, scripts: { test: 'hf run-many -t test --all' } }) // => false
 * ```
 */
export function sameBesidesRequests(previous: PackageManifest, current: PackageManifest): boolean {
  // why: a key holding undefined is left out of the text, so the requests drop out and every other field stays
  const [before, after] = [previous, current].map((manifest) =>
    stringify({ ...manifest, ...fromEntries(REQUESTS.map((field) => [field, undefined])) })
  )
  return before === after
}
