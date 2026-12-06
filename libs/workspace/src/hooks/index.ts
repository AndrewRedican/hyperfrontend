/**
 * The resolution hook that loads a workspace's TypeScript from source: the path aliases of
 * `tsconfig.base.json`, and extensionless relative imports completed the way the compiler does.
 *
 * @remarks
 * Importing this module installs the hook for the workspace this file lives in and for the
 * workspace above the working directory, with the source overrides that workspace's clone keeps
 * in `hf.local.json`: packages it installs from a registry, loaded instead from the sources of a
 * repository checked out beside it. It runs before the aliases exist, so it imports nothing but
 * Node's own modules and reads `tsconfig.base.json` through Node's JSON loading.
 *
 * @module @hyperfrontend/workspace/hooks
 */

/* lint-disable workspace/lib-require-jsdoc-example */

import { existsSync, realpathSync, statSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { dirname, join, posix, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** The compiler options this module reads. */
interface BaseCompilerOptions {
  /** The path aliases, each mapped to the source files it names. */
  readonly paths?: Readonly<Record<string, readonly string[]>>
}

/** The shape of `tsconfig.base.json` this module reads. */
interface BaseTsconfig {
  /** The compiler options, which hold the aliases. */
  readonly compilerOptions?: BaseCompilerOptions
}

/** The sources of one workspace, as the hook resolves them. */
export interface WorkspaceSources {
  /** The workspace root, absolute. */
  readonly root: string
  /** The path aliases, each mapped to the source files it names, workspace-relative. */
  readonly aliases: Readonly<Record<string, readonly string[]>>
}

/**
 * The sources a workspace takes from a directory outside it: a repository checked out beside it,
 * or one package that stands alone. Inside the root every alias applies, as it does where those
 * sources are at home; outside it only the overridden packages are reached, by their names.
 */
export interface LinkedSources extends WorkspaceSources {
  /** The packages the workspace overrides from this root, by name. */
  readonly packages: readonly string[]
}

/** What the local file of a clone says about source overrides. */
export interface OverrideReading {
  /** The linked sources, by root; none when the clone declares none, when a problem was found, or in continuous integration. */
  readonly linked: readonly LinkedSources[]
  /** What keeps the local file from being used, each as one sentence; none when it reads. */
  readonly problems: readonly string[]
  /** Whether the clone keeps a local file that was left unread because the process runs in continuous integration. */
  readonly ignored: boolean
}

/** The manifest members this module reads. */
interface Manifest {
  /** The package's name. */
  readonly name?: unknown
  /** The entries the package exposes. */
  readonly exports?: unknown
  /** Where the package's declarations start, for a package without an export map. */
  readonly types?: unknown
  /** The ES module entry, for a package without an export map. */
  readonly module?: unknown
  /** The entry, for a package without an export map. */
  readonly main?: unknown
}

/** The file that marks a workspace root. */
const WORKSPACE_FILE = 'hf.json'

/** The file that holds one clone's preferences, at the workspace root and never tracked. */
export const LOCAL_FILE = 'hf.local.json'

/** The member of the local file that maps a package's name to the directory of its sources. */
const OVERRIDES = 'sourceOverrides'

/** The file that names a package. */
const MANIFEST = 'package.json'

/** The variable that marks a process tree in which the note on continuous integration was written. */
const NOTED_VAR = 'HF_LOCAL_FILE_NOTED'

/** The values of `CI` that mean it is not set. */
const CI_UNSET = ['', '0', 'false']

/** The conditions of an export map read for the file an entry names, in order. */
const CONDITIONS = ['import', 'default', 'require'] as const

/** Each emitted extension with the source extensions tried for it, in order. */
const EMITTED: readonly (readonly [string, readonly string[]])[] = [
  ['.d.ts', ['.ts']],
  ['.js', ['.ts', '.tsx']],
  ['.mjs', ['.mts']],
  ['.cjs', ['.cts']],
]

/** The file that holds the path aliases. */
const BASE_TSCONFIG = 'tsconfig.base.json'

/** The suffixes tried, in order, for a relative import that names no file as written. */
const COMPLETIONS = ['.ts', '.tsx', `${sep}index.ts`] as const

/**
 * The workspace root above a directory.
 *
 * @param directory - Where to start, absolute
 * @returns The nearest directory at or above it that holds the workspace file, or null when none does
 */
export function workspaceRootFrom(directory: string): string | null {
  if (existsSync(join(directory, WORKSPACE_FILE))) return directory
  const parent = dirname(directory)
  return parent === directory ? null : workspaceRootFrom(parent)
}

/**
 * The sources of a workspace.
 *
 * @param root - The workspace root, absolute
 * @returns The root with the path aliases of its base tsconfig, none when it has no such file or the file declares none
 */
export function readSources(root: string): WorkspaceSources {
  const file = join(root, BASE_TSCONFIG)
  const tsconfig = existsSync(file) ? (createRequire(import.meta.url)(/* hf-graph: opaque */ file) as BaseTsconfig) : {}
  return { root, aliases: tsconfig.compilerOptions?.paths ?? {} }
}

/**
 * The file an alias names.
 *
 * @param sources - The workspace whose aliases are read
 * @param specifier - An import specifier
 * @returns The absolute file the alias maps to, or null when the specifier is no alias
 */
export function aliasTarget(sources: WorkspaceSources, specifier: string): string | null {
  const first = sources.aliases[specifier]?.[0]
  return first === undefined ? null : resolve(sources.root, first)
}

/**
 * Whether a file is workspace TypeScript whose relative imports are completed.
 *
 * @param root - The workspace root, absolute
 * @param file - An absolute path
 * @returns True for `.ts` and `.tsx` files inside the workspace and outside `node_modules`
 */
export function isWorkspaceSource(root: string, file: string): boolean {
  return file.startsWith(`${root}${sep}`) && !file.includes(`${sep}node_modules${sep}`) && (file.endsWith('.ts') || file.endsWith('.tsx'))
}

/**
 * Whether a path is an existing regular file.
 *
 * @param path - An absolute path
 * @returns True for a file
 */
function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile()
}

/**
 * Completes an extensionless relative import the way the compiler does: the file with `.ts` or
 * `.tsx` appended, or the directory's `index.ts`.
 *
 * @param specifier - The import specifier
 * @param parentFile - The absolute path of the importing file
 * @returns The completed absolute path, or null when the specifier is not relative, names a file as written, or completes to nothing
 *
 * @example The three completions, and the cases the hook leaves to Node
 * ```typescript
 * const parent = '/repo/libs/features/src/index.ts'
 * completeRelative('./host/open', parent) // => '/repo/libs/features/src/host/open.ts'
 * completeRelative('./host', parent) // => '/repo/libs/features/src/host/index.ts', when host/ is a directory
 * completeRelative('./host/open.ts', parent) // => null, the file exists as written
 * completeRelative('@hyperfrontend/nexus', parent) // => null, not relative
 * ```
 */
export function completeRelative(specifier: string, parentFile: string): string | null {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return null
  const base = resolve(dirname(parentFile), specifier)
  if (isFile(base)) return null
  return COMPLETIONS.map((suffix) => `${base}${suffix}`).find(isFile) ?? null
}

/**
 * Resolves one specifier the way the hook does.
 *
 * @param sources - The workspace whose sources are resolved
 * @param specifier - The import specifier
 * @param parentURL - The importing module's URL, when there is one
 * @returns The file URL to load, or null when the hook has nothing to say
 *
 * @example An alias resolves from anywhere, a relative import only from workspace TypeScript
 * ```typescript
 * const sources = readSources('/repo')
 * resolveWorkspace(sources, '@hyperfrontend/nexus', undefined) // => 'file:///repo/libs/nexus/src/index.ts'
 * resolveWorkspace(sources, './host', 'file:///repo/libs/features/src/index.ts') // => 'file:///repo/libs/features/src/host/index.ts'
 * resolveWorkspace(sources, './host', 'file:///repo/node_modules/pkg/index.js') // => null
 * resolveWorkspace(sources, 'typescript', 'file:///repo/libs/features/src/index.ts') // => null, Node resolves it
 * ```
 */
export function resolveWorkspace(sources: WorkspaceSources, specifier: string, parentURL: string | undefined): string | null {
  const target = aliasTarget(sources, specifier)
  if (target !== null) return pathToFileURL(target).href
  if (parentURL === undefined || !parentURL.startsWith('file:')) return null
  const parentFile = fileURLToPath(parentURL)
  if (!isWorkspaceSource(sources.root, parentFile)) return null
  const completed = completeRelative(specifier, parentFile)
  return completed === null ? null : pathToFileURL(completed).href
}

/**
 * The module format of a URL, when this module knows it: workspace TypeScript is always an ES
 * module, which saves Node from parsing each file twice to find out.
 *
 * @param root - The workspace root, absolute
 * @param url - The module's URL
 * @returns `module-typescript` for workspace sources, null otherwise
 */
export function formatOf(root: string, url: string): string | null {
  return url.startsWith('file:') && isWorkspaceSource(root, fileURLToPath(url)) ? 'module-typescript' : null
}

/**
 * What a JSON file holds, read through Node's own loading.
 *
 * @param file - The file, absolute, with the `.json` extension
 * @returns The object the file holds, or null when it does not parse or holds something else
 */
function objectIn(file: string): Readonly<Record<string, unknown>> | null {
  try {
    const value = createRequire(import.meta.url)(/* hf-graph: opaque */ file) as unknown
    return typeof value === 'object' && value !== null && !(value instanceof Array) ? (value as Readonly<Record<string, unknown>>) : null
  } catch {
    return null
  }
}

/**
 * Whether the environment says the process runs in continuous integration, where nothing may
 * depend on a checkout beside the workspace.
 *
 * @param env - The environment
 * @returns True when `CI` is set to anything but an empty text, `0` or `false`
 */
export function inContinuousIntegration(env: Readonly<Record<string, string | undefined>>): boolean {
  return !CI_UNSET.includes(env['CI'] ?? '')
}

/**
 * The file an entry of an export map names.
 *
 * @param entry - The entry's value: a path, a list of them, or conditions
 * @returns The path as the manifest writes it, or null when the entry names none
 */
function exportedFile(entry: unknown): string | null {
  if (typeof entry === 'string') return entry
  if (typeof entry !== 'object' || entry === null) return null
  const conditions = entry as Readonly<Record<string, unknown>>
  const nested: unknown[] = CONDITIONS.map((condition) => conditions[condition])
  for (const condition in conditions) nested.push(conditions[condition])
  return nested.map(exportedFile).find((file) => file !== null) ?? null
}

/**
 * The sources behind a file a manifest names: the TypeScript an emitted file is compiled from,
 * then the file as written.
 *
 * @param file - The path as the manifest writes it
 * @returns The candidates, in the order they are tried
 */
function sourcesBehind(file: string): string[] {
  const emitted = EMITTED.find(([extension]) => file.endsWith(extension))
  return emitted === undefined ? [file] : [...emitted[1].map((extension) => `${file.slice(0, -emitted[0].length)}${extension}`), file]
}

/**
 * The aliases a package's manifest gives its sources: one for each entry of its export map, or
 * one for the package's name where it has no map.
 *
 * @param name - What the package is imported as
 * @param directory - The package's directory, relative to the root its aliases resolve from
 * @param manifest - The package's manifest
 * @returns Each specifier a consumer writes, mapped to the sources tried for it
 *
 * @example An export map that names emitted files resolves to the TypeScript behind them
 * ```typescript
 * aliasesOfManifest('@acme/data', 'libs/data', { exports: { '.': './src/index.js', './csv': { import: './src/csv/index.js' } } })
 * // => { '@acme/data': ['libs/data/src/index.ts', 'libs/data/src/index.tsx', 'libs/data/src/index.js'],
 * //      '@acme/data/csv': ['libs/data/src/csv/index.ts', 'libs/data/src/csv/index.tsx', 'libs/data/src/csv/index.js'] }
 * ```
 */
export function aliasesOfManifest(name: string, directory: string, manifest: Readonly<Record<string, unknown>>): Record<string, string[]> {
  const { exports, types, module, main } = manifest as Manifest
  let subpaths = false
  if (typeof exports === 'object' && exports !== null) for (const key in exports) subpaths ||= key.startsWith('.')
  const map = subpaths ? (exports as Readonly<Record<string, unknown>>) : { '.': exports ?? types ?? module ?? main ?? './index.js' }
  const aliases: Record<string, string[]> = {}
  for (const subpath in map) {
    const file = exportedFile(map[subpath])
    if (file !== null) aliases[posix.join(name, subpath)] = sourcesBehind(file).map((source) => posix.join(directory, source))
  }
  return aliases
}

/**
 * The sources one overridden package is taken from.
 *
 * @param root - The workspace root, absolute
 * @param name - What the workspace imports the package as
 * @param written - Its directory as the local file writes it: absolute, or relative to the workspace root, with either separator
 * @returns The root its sources resolve from with that root's aliases, which is the workspace above the directory or the directory itself; or what is wrong, as a sentence
 */
function linkedPackage(root: string, name: string, written: string): LinkedSources | string {
  const named = resolve(root, written.split('\\').join(sep))
  const manifest = existsSync(join(named, MANIFEST)) ? objectIn(join(named, MANIFEST)) : null
  if (manifest === null) return `${OVERRIDES} names ${named} for ${name}, which holds no ${MANIFEST} that reads`
  if (manifest['name'] !== name) return `${OVERRIDES} names ${named} for ${name}, which holds another package`
  // why: Node names a module by its real path, so the sources are recognised by the real path of their root
  const directory = realpathSync(named)
  const above = workspaceRootFrom(directory) ?? directory
  if (above === root) return `${OVERRIDES} names ${named} for ${name}, a directory of this workspace`
  const { aliases } = readSources(above)
  let own = false
  for (const alias in aliases) own ||= alias === name || alias.startsWith(`${name}/`)
  const derived = own ? {} : aliasesOfManifest(name, relative(above, directory).split(sep).join(posix.sep), manifest)
  return { root: above, packages: [name], aliases: { ...aliases, ...derived } }
}

/**
 * Reads the source overrides of a workspace: what its clone's local file takes from directories
 * outside it, gathered by the root each package resolves from. Nothing is read in continuous
 * integration, where nothing may depend on a checkout beside the workspace.
 *
 * @param root - The workspace root, absolute
 * @param env - The environment; the process's when omitted
 * @returns The linked sources, or what keeps the file from being used
 *
 * @example Two packages of one repository checked out beside the workspace
 * ```typescript
 * // hf.local.json: { "sourceOverrides": { "@acme/data": "../acme/libs/data", "@acme/report": "../acme/libs/report" } }
 * readOverrides('/repos/product')
 * // => { linked: [{ root: '/repos/acme', packages: ['@acme/data', '@acme/report'], aliases: { ...the paths of /repos/acme/tsconfig.base.json } }], problems: [], ignored: false }
 * readOverrides('/repos/product', { CI: 'true' }) // => { linked: [], problems: [], ignored: true }
 * ```
 */
export function readOverrides(root: string, env: Readonly<Record<string, string | undefined>> = process.env): OverrideReading {
  const file = join(root, LOCAL_FILE)
  if (!existsSync(file)) return { linked: [], problems: [], ignored: false }
  if (inContinuousIntegration(env)) return { linked: [], problems: [], ignored: true }
  const local = objectIn(file)
  if (local === null) return { linked: [], problems: ['the file must hold a JSON object'], ignored: false }
  const problems: string[] = []
  for (const member in local) if (member !== OVERRIDES) problems.push(`the file has a member it does not know; it holds ${OVERRIDES} alone`)
  const declared = local[OVERRIDES] ?? {}
  if (typeof declared !== 'object' || declared instanceof Array)
    return {
      linked: [],
      problems: [...problems, `${OVERRIDES} must map each package name to the directory of its sources`],
      ignored: false,
    }
  const linked: LinkedSources[] = []
  for (const name in declared) {
    const written = (declared as Readonly<Record<string, unknown>>)[name]
    const next =
      typeof written === 'string' && written !== '' ? linkedPackage(root, name, written) : `${OVERRIDES} names no directory for ${name}`
    const known = typeof next === 'string' ? undefined : linked.find((other) => other.root === next.root)
    if (typeof next === 'string') problems.push(next)
    else if (known === undefined) linked.push(next)
    else
      linked[linked.indexOf(known)] = {
        root: known.root,
        packages: [...known.packages, name],
        aliases: { ...known.aliases, ...next.aliases },
      }
  }
  return { linked: problems.length === 0 ? linked : [], problems, ignored: false }
}

/**
 * The targets of the alias a specifier matches: the alias of that name, else the alias with the
 * longest text before its wildcard that the specifier fits.
 *
 * @param aliases - The path aliases
 * @param specifier - An import specifier
 * @returns The targets with the wildcard filled in, none when no alias matches
 */
function matchedTargets(aliases: Readonly<Record<string, readonly string[]>>, specifier: string): readonly string[] {
  const exact = aliases[specifier]
  if (exact !== undefined) return exact
  let fitting: readonly [string, string, string] | null = null
  for (const alias in aliases) {
    const [before, after] = alias.split('*')
    const fits =
      after !== undefined && specifier.length >= before.length + after.length && specifier.startsWith(before) && specifier.endsWith(after)
    if (fits && (fitting === null || before.length > fitting[1].length)) fitting = [alias, before, after]
  }
  if (fitting === null) return []
  const [alias, before, after] = fitting
  return (aliases[alias] as readonly string[]).map((target) =>
    target.replace('*', specifier.slice(before.length, specifier.length - after.length))
  )
}

/**
 * The package a specifier names: its first segment, or its first two for a scoped package.
 *
 * @param specifier - A bare import specifier
 * @returns The package name, scope included
 */
function packageOf(specifier: string): string {
  return specifier.split('/', specifier.startsWith('@') ? 2 : 1).join('/')
}

/**
 * Resolves one specifier against linked sources. From a source inside their root every alias of
 * that root applies and a relative import is completed, as where those sources are at home; from
 * anywhere else only an overridden package is answered, by the alias of the name written.
 *
 * @param linked - The linked sources
 * @param specifier - The import specifier
 * @param parentURL - The importing module's URL, when there is one
 * @returns The file URL to load, or null when the linked sources have nothing to say
 *
 * @example An overridden package from the workspace, and its own imports from inside the checkout beside it
 * ```typescript
 * const [linked] = linkedSources('/repos/product')
 * resolveLinked(linked, '@acme/data/csv', 'file:///repos/product/libs/app/src/index.ts') // => 'file:///repos/acme/libs/data/src/csv/index.ts'
 * resolveLinked(linked, '@acme/text', 'file:///repos/acme/libs/data/src/index.ts') // => 'file:///repos/acme/libs/text/src/index.ts'
 * resolveLinked(linked, '@acme/text', 'file:///repos/product/libs/app/src/index.ts') // => null, the installed package
 * ```
 */
export function resolveLinked(linked: LinkedSources, specifier: string, parentURL: string | undefined): string | null {
  const parentFile = parentURL !== undefined && parentURL.startsWith('file:') ? fileURLToPath(parentURL) : null
  const inside = parentFile !== null && isWorkspaceSource(linked.root, parentFile)
  if (inside || linked.packages.includes(packageOf(specifier))) {
    const target = matchedTargets(linked.aliases, specifier)
      .map((path) => resolve(linked.root, path))
      .flatMap((path) => [path, ...COMPLETIONS.map((suffix) => `${path}${suffix}`)])
      .find(isFile)
    if (target !== undefined) return pathToFileURL(target).href
  }
  const completed = inside ? completeRelative(specifier, parentFile) : null
  return completed === null ? null : pathToFileURL(completed).href
}

/** The workspaces the hooks resolve, in the order they were installed. */
const installed: WorkspaceSources[] = []

/** The linked sources the hooks resolve, ahead of the workspaces, with the workspace roots whose overrides were read. */
const links: LinkedSources[] = []
const overridden: string[] = []

/**
 * Registers the hooks with Node, once: the linked sources are asked first, then each workspace.
 */
function register(): void {
  if (installed.length + overridden.length > 1) return
  registerHooks({
    resolve(specifier, context, nextResolve) {
      for (const linked of links) {
        const url = resolveLinked(linked, specifier, context.parentURL)
        if (url !== null) return { url, shortCircuit: true }
      }
      for (const sources of installed) {
        const url = resolveWorkspace(sources, specifier, context.parentURL)
        if (url !== null) return { url, shortCircuit: true }
      }
      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      const format = [...installed, ...links].map((sources) => formatOf(sources.root, url)).find((found) => found !== null)
      return format === undefined ? nextLoad(url, context) : nextLoad(url, { ...context, format })
    },
  })
}

/**
 * Installs the hooks for a workspace. A workspace installed twice is resolved once, and one
 * installed after another is asked after it.
 *
 * @param root - The workspace root, absolute
 *
 * @example Running a workspace's TypeScript from source
 * ```bash
 * node --import @hyperfrontend/workspace/hooks tools/scripts/report.ts
 * ```
 * Importing the module installs the hooks for the workspace above the working directory; call
 * `installAliases` only for a second workspace, which is asked after the first.
 *
 * @example Lending a script the aliases of another workspace
 * ```typescript
 * import { installAliases } from '@hyperfrontend/workspace/hooks'
 *
 * installAliases('/repos/other-workspace')
 * installAliases('/repos/other-workspace') // a second call for the same root changes nothing
 * const { buildGraph } = await import('@other/graph') // an alias of the other workspace's tsconfig.base.json
 * ```
 */
export function installAliases(root: string): void {
  if (installed.some((sources) => sources.root === root)) return
  installed.push(readSources(root))
  register()
}

/**
 * Installs the source overrides of a workspace: the packages its clone's local file takes from
 * directories outside it, which resolve to those sources wherever the workspace imports them. A
 * workspace's overrides are installed once. None is installed in continuous integration, and none
 * from a local file with a problem, which the reading names.
 *
 * @param root - The workspace root, absolute
 * @param env - The environment; the process's when omitted
 * @returns What the local file says, as {@link readOverrides} reads it
 *
 * @example A script that refuses to run on a broken local file
 * ```typescript
 * import { installOverrides, LOCAL_FILE } from '@hyperfrontend/workspace/hooks'
 *
 * const { linked, problems } = installOverrides(process.cwd())
 * if (problems.length > 0) throw new Error(`${LOCAL_FILE}: ${problems.join('; ')}`)
 * linked.flatMap((sources) => sources.packages) // => ['@acme/data'], now loaded from ../acme/libs/data
 * ```
 */
export function installOverrides(root: string, env: Readonly<Record<string, string | undefined>> = process.env): OverrideReading {
  const reading = readOverrides(root, env)
  if (overridden.includes(root)) return reading
  overridden.push(root)
  links.push(...reading.linked)
  register()
  return reading
}

/**
 * Installs the hooks for the workspace above a directory, when there is one, with the source
 * overrides its clone keeps.
 *
 * @param directory - Where to look from, absolute
 *
 * @example Installing for the workspace a file belongs to
 * ```typescript
 * installFrom(dirname(fileURLToPath(import.meta.url))) // finds the nearest hf.json above this file
 * installFrom('/tmp') // does nothing: no workspace above
 * ```
 */
export function installFrom(directory: string): void {
  const root = workspaceRootFrom(directory)
  if (root === null) return
  installAliases(root)
  installOverrides(root)
}

/**
 * The workspace a module of this package lives in as source: the one above its directory, unless
 * the package is installed, when it belongs to no workspace's sources.
 *
 * @param directory - The directory of the module, absolute
 * @returns The workspace root, or null for an installed package or a directory with no workspace above it
 */
export function homeOf(directory: string): string | null {
  return directory.split(sep).includes('node_modules') ? null : workspaceRootFrom(directory)
}

/**
 * Installs the hooks for the workspace a process starts in, with its clone's source overrides,
 * and says what the local file left undone: each problem that keeps it from being used, and, once
 * for a process and the processes it starts, that it was left unread in continuous integration.
 *
 * @param directory - Where the process starts, absolute
 * @param env - The environment, which is marked once the note on continuous integration is written
 * @param note - Writes one line for whoever started the process
 * @returns False when the local file has a problem, so that the process stops rather than run on sources its clone did not choose
 *
 * @example What importing the entry does
 * ```typescript
 * if (!installForProcess(process.cwd(), process.env, (line) => void process.stderr.write(`${line}\n`))) process.exit(1)
 * ```
 */
export function installForProcess(directory: string, env: Record<string, string | undefined>, note: (line: string) => void): boolean {
  const root = workspaceRootFrom(directory)
  if (root === null) return true
  installAliases(root)
  const reading = installOverrides(root, env)
  for (const problem of reading.problems) note(`${LOCAL_FILE}: ${problem}`)
  if (reading.ignored && env[NOTED_VAR] === undefined) {
    note(`${LOCAL_FILE}: source overrides are ignored, because CI is set`)
    env[NOTED_VAR] = '1'
  }
  return reading.problems.length === 0
}

// why: the workspace these sources live in comes first, so a command line run from source in another workspace still finds its own libraries; then the workspace it was started in, whose executors, generators and configurations it loads
// why: the CommonJS build of this module has no import.meta.dirname, and the ES module, which the specs load, has no __dirname
/* node:coverage ignore next 1 */
const home = homeOf(typeof __dirname === 'string' ? __dirname : import.meta.dirname)
if (home !== null) installAliases(home)
// why: a local file that cannot be used stops the process, so that nothing runs on installed packages where the clone asked for sources
/* node:coverage ignore next 1 */
if (!installForProcess(process.cwd(), process.env, (line) => void process.stderr.write(`${line}\n`))) process.exit(1)
