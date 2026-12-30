import type { ImportMirror } from '@/lib/runtime-imports'
import type { ApiModule } from './api-exports'
import type { IsomorphicMirror, PlatformDeclaration, TypeDocNode, TypeDocOutput } from './types'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { moduleSubpath } from './api-entries'
import { buildNodeLookup, resolveReference } from './type-utils'
import { ReflectionKind } from './types'

/**
 * One mirrored entry of an isomorphic package: the entry points of one place below the roots
 * of an isomorphic group, one per platform, and the subpath they are documented under.
 */
export interface MirroredEntry {
  /** The shared subpath beneath the package, such as `channel`, empty for the package root */
  shared: string
  /** Each platform's entry point, in the order the group names them */
  mirrors: IsomorphicMirror[]
}

/** How each runtime reads on the page. */
export const RUNTIME_LABELS: Readonly<Record<string, string>> = { browser: 'Browser', node: 'Node.js', webWorker: 'Web Worker' }

/**
 * The label of a runtime.
 *
 * @param runtime - `browser`, `node` or `webWorker`
 * @returns How the page names it, the runtime itself for one it does not know
 */
export function runtimeLabel(runtime: string): string {
  return RUNTIME_LABELS[runtime] ?? runtime
}

/** How each runtime reads inside a sentence. */
const RUNTIME_NAMES: Readonly<Record<string, string>> = { browser: 'browser', node: 'Node.js', webWorker: 'web worker' }

/**
 * The name of a runtime inside a sentence.
 *
 * @param runtime - `browser`, `node` or `webWorker`
 * @returns How a sentence names it, the runtime itself for one it does not know
 */
export function runtimeName(runtime: string): string {
  return RUNTIME_NAMES[runtime] ?? runtime
}

/** Kinds a consumer imports as types only, which may share a name with a value. */
const TYPE_KINDS: ReadonlySet<number> = createSet([ReflectionKind.Interface, ReflectionKind.TypeAlias])

/**
 * The largest id anywhere in a bundle, signatures and parameters included, so the ids the
 * fold adds collide with none.
 *
 * @param value - Any part of the bundle
 * @returns The largest id found, 0 when there is none
 */
function largestId(value: unknown): number {
  if (value === null || typeof value !== 'object') return 0
  let largest = 0
  for (const [key, inner] of entries(value)) {
    if (key === 'id' && typeof inner === 'number') largest = max(largest, inner)
    else largest = max(largest, largestId(inner))
  }
  return largest
}

/** One name a platform's module exports, with the declaration behind it. */
interface PlatformExport {
  /** The platform's index in the mirrored entry */
  platform: number
  /** The name the module exports it under */
  name: string
  /** The declaration, references resolved */
  declaration: TypeDocNode
}

/**
 * Folds each mirrored entry of an isomorphic package into one shared module, so the site
 * documents the conceptual API once while every platform keeps its own documented declaration.
 *
 * The shared module, named after the shared subpath, refers to one declaration per exported
 * name. A name every platform resolves to the same declaration is platform-neutral and is
 * referred to plainly. A name each platform declares for itself refers to the first platform's
 * declaration, whose documentation every other platform's repeats, and carries `platforms`:
 * each platform's import path and the source of its own declaration. A name only some
 * platforms export carries just those platforms.
 *
 * Nothing is removed. Each platform's module stays in the bundle, marked with `mirrorOf`, so
 * every id it holds still resolves, and its page can render the shared module in its context.
 *
 * @param data - TypeDoc output for the package
 * @param packageName - The package's npm name
 * @param entries - Its mirrored entries
 * @returns The bundle with one shared module per mirrored entry whose platforms all have a module
 * @throws {Error} When a module already sits at an entry's shared subpath
 */
export function foldIsomorphic(data: TypeDocOutput, packageName: string, entries: readonly MirroredEntry[]): TypeDocOutput {
  const children = data.children ?? []
  const modules = children.filter((child) => child.kind === ReflectionKind.Module)
  const bySubpath = createMap(modules.map((module) => [moduleSubpath(packageName, module.name), module]))
  const lookup = buildNodeLookup(data)
  let nextId = largestId(data) + 1
  const marked = createMap<number, string>()
  const shared: TypeDocNode[] = []
  for (const entry of entries) {
    const platforms = entry.mirrors.map((mirror) => bySubpath.get(mirror.subpath))
    if (platforms.some((module) => module === undefined)) continue
    if (bySubpath.has(entry.shared))
      throw createError(`'${packageName}' has a module at '${entry.shared || '.'}', the shared subpath of its mirrored entries`)
    const byKey = createMap<string, PlatformExport[]>()
    platforms.forEach((module, platform) => {
      for (const child of (module as TypeDocNode).children ?? []) {
        const declaration = resolveReference(child, lookup)
        const key = `${child.name}\u0000${TYPE_KINDS.has(declaration.kind) ? 'type' : 'value'}`
        byKey.set(key, [...(byKey.get(key) ?? []), { platform, name: child.name, declaration }])
      }
    })
    const references: TypeDocNode[] = []
    for (const found of byKey.values()) {
      const [first] = found as [PlatformExport, ...PlatformExport[]]
      const neutral = found.length === entry.mirrors.length && found.every(({ declaration }) => declaration.id === first.declaration.id)
      const declarations: PlatformDeclaration[] = found.map(({ platform, declaration }) => ({
        ...(entry.mirrors[platform] as IsomorphicMirror),
        ...(declaration.sources ? { sources: declaration.sources } : {}),
      }))
      references.push({
        id: nextId++,
        name: first.name,
        variant: 'reference',
        kind: ReflectionKind.Reference,
        flags: {},
        target: first.declaration.id,
        ...(neutral ? {} : { platforms: declarations }),
        ...(found.length < entry.mirrors.length ? { exclusive: true } : {}),
      })
    }
    platforms.forEach((module) => marked.set((module as TypeDocNode).id, entry.shared))
    shared.push({
      id: nextId++,
      name: entry.shared === '' ? packageName : `${packageName}/${entry.shared}`,
      variant: 'declaration',
      kind: ReflectionKind.Module,
      flags: {},
      children: references,
      mirrors: entry.mirrors,
    })
  }
  return {
    ...data,
    children: [...children.map((child) => (marked.has(child.id) ? { ...child, mirrorOf: marked.get(child.id) } : child)), ...shared],
  }
}

/**
 * Each mirrored entry of a folded bundle as its import path on each platform: the table a page
 * translates its code by when the reader picks a runtime.
 *
 * @param data - TypeDoc output for the package, folded
 * @returns One row per mirrored entry, its platforms in the order its group names them
 *
 * @example
 * ```typescript
 * mirrorTable(networkProtocolApi)[0] // [{ runtime: 'browser', importPath: '@hyperfrontend/network-protocol/browser/channel' }, { runtime: 'node', … }]
 * ```
 */
export function mirrorTable(data: TypeDocOutput): ImportMirror[][] {
  return (data.children ?? []).flatMap((child) =>
    child.mirrors === undefined ? [] : [child.mirrors.map(({ runtime, importPath }) => ({ runtime, importPath }))]
  )
}

/**
 * Whether a shared module has an export its platforms declare separately, which makes it an
 * isomorphic API rather than a platform-neutral one every platform re-exports.
 *
 * @param module - A module of the package
 * @returns True when any export carries its platforms
 */
export function hasPlatformDeclarations(module: ApiModule): boolean {
  return module.exports.some((node) => node.platforms !== undefined)
}

/**
 * The sentence naming where each platform imports a mirrored entry or one of its exports from,
 * for the markdown counterparts.
 *
 * @param mirrors - Each platform's entry point or declaration
 * @returns The specifiers, each with its runtime: `` `a` in the browser or `b` in Node.js ``
 */
export function importPathsPhrase(mirrors: readonly IsomorphicMirror[]): string {
  const parts = mirrors.map((mirror) => `\`${mirror.importPath}\` (${runtimeName(mirror.runtime)})`)
  return parts.length <= 2 ? parts.join(' or ') : `${parts.slice(0, -1).join(', ')} or ${parts[parts.length - 1]}`
}
