/**
 * The isomorphic groups a publishable library declares, and what they make of its entry points.
 *
 * A group is one object of the `metadata.isomorphic` array in the library's project.json, naming
 * a runtime and the root of its entry points for each platform the group spans:
 * `{ "browser": "./browser", "node": "./node" }`. The roots are siblings, and every entry point
 * at or below one root mirrors the entry point at the same place below every other root, to any
 * depth: `./browser/channel` and `./node/channel` are one mirrored entry. Its shared subpath is
 * the place the roots' parent gives it, `./channel`, or `.` for the roots themselves, and is the
 * subpath the documentation site documents the mirrored entry under.
 *
 * Within a mirrored entry, an export each platform resolves to the same declaration is
 * platform-neutral, and an export each platform declares for itself is isomorphic: one contract,
 * one implementation per platform. The rules hold the second kind to the contract: the same
 * names, one shared declaration for each type, the same documentation, and types the compiler
 * proves identical in the file this module writes.
 *
 * @module rules/workspace/shared/isomorphic
 */

import type { Node } from '@hyperfrontend/linter'
import type { ModuleExport } from '@hyperfrontend/workspace/lint'
import { join, posix, relative, sep } from 'node:path'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { moduleExports, parsedModule, readPackageFile, readProjectFile } from '@hyperfrontend/workspace/lint'

/** The runtimes a group may name, as `metadata.compatibility` names them. */
export const RUNTIMES: readonly string[] = ['browser', 'node', 'webWorker']

/** How each runtime reads in a message. */
export const RUNTIME_NAMES: Readonly<Record<string, string>> = { browser: 'browser', node: 'Node.js', webWorker: 'web worker' }

/** The file, below the library's root, holding the compiler's proof that mirrored types are identical. */
export const PARITY_FILE = 'src/isomorphic-types.spec.ts'

/** One platform of a group: a runtime and the root of its entry points. */
export interface Platform {
  /** The runtime, one of {@link RUNTIMES}. */
  readonly runtime: string
  /** The export key its entry points sit at or below, such as `./browser`. */
  readonly root: string
}

/** One platform's entry point of a mirrored entry. */
export interface Mirror {
  /** The runtime. */
  readonly runtime: string
  /** The export key, such as `./browser/channel`. */
  readonly subpath: string
  /** The absolute path of its source module, or null when the manifest's target is not a relative path. */
  readonly source: string | null
}

/** The entry points of one place below a group's roots. */
export interface MirroredEntry {
  /** The subpath the mirrored entry is documented under, such as `./channel`, or `.` for the roots. */
  readonly shared: string
  /** The platforms' entry points the manifest exports, in the group's order. */
  readonly mirrors: readonly Mirror[]
  /** The export keys the group expects and the manifest lacks. */
  readonly missing: readonly string[]
}

/** A well-formed group and the mirrored entries of the manifest's exports. */
export interface IsomorphicGroup {
  /** The platforms, in the order the group names them. */
  readonly platforms: readonly Platform[]
  /** The mirrored entries, in shared-subpath order. */
  readonly entries: readonly MirroredEntry[]
}

/** One name a mirrored entry exports, read on one platform. */
export interface MirroredExport {
  /** The runtime. */
  readonly runtime: string
  /** The entry's export key. */
  readonly subpath: string
  /** The declarations behind the name, more than one for an overloaded function. */
  readonly declarations: readonly ModuleExport[]
  /** Whether the entry exports the name as a type only. */
  readonly typeOnly: boolean
}

/** One name of a mirrored entry, as each platform that exports it has it. */
export interface MirroredName {
  /** The exported name. */
  readonly name: string
  /** The name on each platform exporting it, in the group's order. */
  readonly platforms: readonly MirroredExport[]
}

/**
 * Whether a declared root is well formed: an export key below the package root, with no pattern and no trailing slash.
 *
 * @param root - The value given for a runtime
 * @returns Whether the root names a place in the exports map
 */
export function isRoot(root: unknown): root is string {
  return typeof root === 'string' && root.startsWith(`.${posix.sep}`) && root.length > 2 && !root.endsWith(posix.sep) && !root.includes('*')
}

/**
 * The groups a `metadata.isomorphic` value declares that are well formed: objects naming two or
 * more known runtimes, each with a root, the roots siblings and distinct. A malformed group is
 * left out here; `workspace/lib-isomorphic-entries` reports it.
 *
 * @param value - The value of `metadata.isomorphic`
 * @returns Each well-formed group's platforms, in the order it names them
 */
export function parseGroups(value: unknown): Platform[][] {
  if (!isArray(value)) return []
  const groups: Platform[][] = []
  for (const group of value as unknown[]) {
    if (group === null || typeof group !== 'object' || isArray(group)) continue
    const record = group as Readonly<Record<string, unknown>>
    const platforms = keys(record).map((runtime) => ({ runtime, root: record[runtime] }))
    if (platforms.length < 2 || platforms.some(({ runtime, root }) => !RUNTIMES.includes(runtime) || !isRoot(root))) continue
    const roots = platforms.map(({ root }) => root as string)
    if (createSet(roots).size !== roots.length || createSet(roots.map(parentOf)).size !== 1) continue
    groups.push(platforms as Platform[])
  }
  return groups
}

/**
 * The parent of an export key.
 *
 * @param subpath - An export key, such as `./v3/browser`
 * @returns Its parent, such as `./v3`, or `.` for a key one level down
 */
export function parentOf(subpath: string): string {
  const parent = posix.dirname(subpath)
  return parent === '.' ? '.' : parent.startsWith('./') ? parent : `./${parent}`
}

/**
 * The place an export key holds below a root.
 *
 * @param subpath - An export key
 * @param root - A group's root
 * @returns The rest after the root, empty for the root itself and starting with `/` below it, or null when the key is not at or below the root
 */
export function restBelow(subpath: string, root: string): string | null {
  if (subpath === root) return ''
  return subpath.startsWith(`${root}${posix.sep}`) ? subpath.slice(root.length) : null
}

/**
 * The shared subpath of a place below a group's roots.
 *
 * @param root - Any root of the group
 * @param rest - The place below it, from {@link restBelow}
 * @returns The subpath, such as `./channel`, or `.` for the roots themselves
 */
export function sharedSubpath(root: string, rest: string): string {
  const parent = parentOf(root)
  if (rest === '') return parent
  return parent === '.' ? `.${rest}` : `${parent}${rest}`
}

/**
 * The file an export's target names, read through `import`, `require` and `default` for a
 * condition object.
 *
 * @param target - The export's value
 * @returns The target path, or null
 */
export function targetOf(target: unknown): string | null {
  if (typeof target === 'string') return target
  if (target === null || typeof target !== 'object') return null
  const conditions = target as Readonly<Record<string, unknown>>
  const chosen = conditions['import'] ?? conditions['require'] ?? conditions['default']
  return typeof chosen === 'string' ? chosen : null
}

/**
 * The source module an export's target is built from.
 *
 * @param libraryRoot - The library's absolute root
 * @param target - The export's value
 * @returns The absolute path of the TypeScript source, or null for a target that is not a relative JavaScript path
 */
function sourceFor(libraryRoot: string, target: unknown): string | null {
  const path = targetOf(target)
  if (path === null || !path.startsWith(`.${posix.sep}`)) return null
  const source = path.replace(/\.(m?js|cjs)$/, (extension) => ({ '.js': '.ts', '.mjs': '.mts', '.cjs': '.cts' })[extension] as string)
  return join(libraryRoot, ...source.slice(2).split(posix.sep))
}

const groupsByLibrary = /*#__PURE__*/ createMap<string, readonly IsomorphicGroup[]>()

/**
 * The well-formed groups a library declares, with the mirrored entries of its manifest.
 *
 * @param libraryRoot - The library's absolute root
 * @returns The groups, none when the library declares none or has no exports map
 */
export function isomorphicGroups(libraryRoot: string): readonly IsomorphicGroup[] {
  const known = groupsByLibrary.get(libraryRoot)
  if (known !== undefined) return known
  const exportsMap = readPackageFile(libraryRoot)?.exports
  const map = exportsMap !== null && typeof exportsMap === 'object' ? (exportsMap as Readonly<Record<string, unknown>>) : {}
  const exportKeys = keys(map)
  const groups = parseGroups(readProjectFile(libraryRoot)?.metadata?.['isomorphic']).map((platforms): IsomorphicGroup => {
    const rests = createSet<string>()
    for (const { root } of platforms) {
      for (const key of exportKeys) {
        const rest = restBelow(key, root)
        if (rest !== null) rests.add(rest)
      }
    }
    const entries = [...rests]
      .map((rest): MirroredEntry => {
        const mirrors: Mirror[] = []
        const missing: string[] = []
        for (const { runtime, root } of platforms) {
          const subpath = `${root}${rest}`
          if (subpath in map) mirrors.push({ runtime, subpath, source: sourceFor(libraryRoot, map[subpath]) })
          else missing.push(subpath)
        }
        return { shared: sharedSubpath(platforms[0]?.root as string, rest), mirrors, missing }
      })
      .sort((a, b) => a.shared.localeCompare(b.shared))
    return { platforms, entries }
  })
  groupsByLibrary.set(libraryRoot, groups)
  return groups
}

/**
 * The names an entry module exports as types only: through `export type { … }`, or a specifier
 * marked `type`.
 *
 * @param program - The entry module's program
 * @returns The exported names
 */
function typeOnlyNames(program: Node | null): Set<string> {
  const names = createSet<string>()
  for (const statement of program === null ? [] : (program.body as readonly Node[])) {
    if (statement.kind !== 'ExportNamedDeclaration') continue
    for (const specifier of statement.specifiers as readonly Node[]) {
      if (statement.exportKind !== 'type' && specifier.exportKind !== 'type') continue
      const exported = specifier.exported as Node
      names.add(exported.kind === 'Identifier' ? (exported.name as string) : (exported.value as string))
    }
  }
  return names
}

/**
 * Whether an export is a type only: exported as one, or declared as an interface or a type alias.
 *
 * @param declarations - The declarations behind the name
 * @param exportedAsType - Whether the entry exports it as a type only
 * @returns Whether the name carries no value
 */
function isTypeExport(declarations: readonly ModuleExport[], exportedAsType: boolean): boolean {
  return exportedAsType || declarations.every(({ kind }) => kind === 'interface' || kind === 'type')
}

/**
 * Every name a mirrored entry exports, as each platform has it.
 *
 * @param entry - The mirrored entry whose platforms' entry points are read
 * @returns The names, in name order
 */
export function mirroredNames(entry: MirroredEntry): MirroredName[] {
  const byName = createMap<string, MirroredExport[]>()
  for (const { runtime, subpath, source } of entry.mirrors) {
    if (source === null) continue
    const typeOnly = typeOnlyNames(parsedModule(source))
    const declarations = createMap<string, ModuleExport[]>()
    for (const item of moduleExports(source)) declarations.set(item.name, [...(declarations.get(item.name) ?? []), item])
    for (const [name, found] of declarations) {
      const platforms = byName.get(name) ?? []
      platforms.push({ runtime, subpath, declarations: found, typeOnly: isTypeExport(found, typeOnly.has(name)) })
      byName.set(name, platforms)
    }
  }
  return [...byName].map(([name, platforms]) => ({ name, platforms })).sort((a, b) => (a.name < b.name ? -1 : 1))
}

/**
 * Where a declaration the module graph found sits, as one key.
 *
 * @param declaration - A declaration behind an exported name, its node found
 * @returns The file and offset
 */
function declarationKey(declaration: ModuleExport): string {
  return `${declaration.file}:${(declaration.node as Node).start}`
}

/**
 * Whether every platform resolves a name to one and the same declaration, which makes it
 * platform-neutral.
 *
 * @param name - The name, as each platform has it
 * @returns True when the declarations are shared, false when any platform declares its own or one was not found
 */
export function isShared(name: MirroredName): boolean {
  const first = name.platforms[0]
  if (first === undefined || name.platforms.some(({ declarations }) => declarations.some(({ node }) => node === null))) return false
  const expected = first.declarations.map(declarationKey).join('|')
  return name.platforms.every(({ declarations }) => declarations.map(declarationKey).join('|') === expected)
}

/**
 * A workspace-relative path with forward slashes, for a message.
 *
 * @param workspaceRoot - The workspace's absolute root
 * @param path - An absolute path
 * @returns The path below the root
 */
export function displayPath(workspaceRoot: string, path: string): string {
  return relative(workspaceRoot, path).split(sep).join(posix.sep)
}

/**
 * An identifier for a mirror's namespace import in the parity file: its export key in camel case.
 *
 * @param subpath - The export key, such as `./browser/channel`
 * @returns The identifier, such as `browserChannel`
 */
export function namespaceOf(subpath: string): string {
  const words = subpath
    .slice(2)
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== '')
  const name = words.map((word, index) => (index === 0 ? word : `${word[0]?.toUpperCase()}${word.slice(1)}`)).join('')
  return /^[0-9]/.test(name) ? `_${name}` : name
}

/**
 * The text of the parity file: the compiler's proof that every isomorphic export of every
 * mirrored entry has one type on every platform. Each value an entry's platforms declare
 * separately is compared, by its `typeof`, with the first platform's; a type is shared by
 * construction, because the exports rule requires every type to resolve to one declaration.
 *
 * @param libraryRoot - The library's absolute root
 * @returns The file's text, or null when the library declares no group with a mirrored entry
 */
export function parityText(libraryRoot: string): string | null {
  const imports: string[] = []
  const assertions: string[] = []
  const taken = createMap<string, string>()
  const alias = (mirror: Mirror): string => {
    const known = taken.get(mirror.subpath)
    if (known !== undefined) return known
    let name = namespaceOf(mirror.subpath)
    while ([...taken.values()].includes(name)) name = `${name}_`
    taken.set(mirror.subpath, name)
    const specifier = posix
      .relative(
        'src',
        relative(libraryRoot, mirror.source as string)
          .split(sep)
          .join(posix.sep)
      )
      .replace(/\.([cm]?)ts$/, (_extension, module: string) => (module === '' ? '' : `.${module}js`))
    imports.push(`import type * as ${name} from '${specifier.startsWith('.') ? specifier : `./${specifier}`}'`)
    return name
  }
  let entries = 0
  for (const group of isomorphicGroups(libraryRoot)) {
    for (const entry of group.entries) {
      if (entry.mirrors.length < 2 || entry.mirrors.some(({ source }) => source === null)) continue
      entries += 1
      const compared = mirroredNames(entry).filter(
        (name) => name.platforms.length === entry.mirrors.length && !name.platforms.some(({ typeOnly }) => typeOnly) && !isShared(name)
      )
      if (compared.length === 0) continue
      const [first, ...others] = entry.mirrors as [Mirror, ...Mirror[]]
      for (const { name } of compared) {
        for (const other of others) assertions.push(`  Holds<Same<typeof ${alias(first)}.${name}, typeof ${alias(other)}.${name}>>,`)
      }
    }
  }
  if (entries === 0) return null
  return [
    '/**',
    " * The compiler's proof that every isomorphic export of this package has one type on every",
    ' * platform: the typecheck target fails when a mirrored value differs. Written from the',
    ' * `isomorphic` groups of project.json by `workspace/lib-isomorphic-exports --fix`; edit those instead.',
    ' *',
    ' * @module isomorphic-types',
    ' */',
    ...imports.sort(),
    '',
    '/** True when `A` and `B` are the same type, overloads, optionality and readonly included. */',
    'type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false',
    '',
    '/** Compiles only for `true`. */',
    'type Holds<T extends true> = T',
    '',
    '/** One holding identity per isomorphic export and platform. */',
    ...(assertions.length === 0 ? ['export type Parity = []'] : ['export type Parity = [', ...assertions, ']']),
    '',
  ].join('\n')
}
