import type { ApiModule } from './api-exports'
import type { Signature, TypeDocNode, TypeDocOutput } from './types'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { callSignatures, collectModules, groupMembers, hasModules, homeModules, listedKind } from './api-exports'
import { buildNodeLookup, resolveUniqueExports } from './type-utils'
import { ReflectionKind } from './types'

/** A name an entry exports that another entry documents, listed with a link to it. */
export interface ApiListing {
  /** The name this page exports it under, which carries this page's anchor */
  name: string
  /** The module that documents the declaration */
  owner: ApiModule
  /** The name the owner exports it under, which its page anchors */
  ownerName: string
  /** Whether this page anchors the name; false when another listing already does */
  anchored: boolean
}

/** What one entry point's page lists: its own declarations, its re-exports, and the entries below it. */
export interface EntryModel {
  /** The entry's module */
  module: ApiModule
  /** Declarations the entry owns: no entry below it exports them */
  own: TypeDocNode[]
  /** Exports an entry below owns, listed by name under that entry */
  reexports: ApiListing[]
  /** Every entry point below this one, in name order */
  children: ApiModule[]
}

/** One declaration as a page renders it, with whether it carries anchors. */
export interface RenderedNode {
  /** The declaration, under the name its module exports it */
  node: TypeDocNode
  /** Whether its heading and members carry ids; false when an earlier copy on the page holds them */
  anchored: boolean
}

/** One module of a package's landing page: its declarations in full, and the names it lists. */
export interface LandingModule {
  /** The module */
  module: ApiModule
  /** Declarations this module is home to */
  own: RenderedNode[]
  /** Names documented under a more specific module */
  listed: ApiListing[]
}

/**
 * The subpath of a module beneath its package: empty for the root.
 *
 * @param packageName - The package's npm name
 * @param moduleName - The module name TypeDoc recorded
 * @returns The subpath, without a leading slash
 */
export function moduleSubpath(packageName: string, moduleName: string): string {
  if (moduleName === packageName || moduleName === 'index') return ''
  return moduleName.startsWith(`${packageName}/`) ? moduleName.slice(packageName.length + 1) : moduleName
}

/**
 * How deep a subpath sits beneath its package.
 *
 * @param subpath - A subpath, empty for the root
 * @returns The number of segments
 */
function depthOf(subpath: string): number {
  return subpath === '' ? 0 : subpath.split('/').length
}

/**
 * The modules of a package that sit below a subpath, in name order.
 *
 * Works for any folder of the package, an entry point or not, so a page for a folder that is
 * no entry point can still say which entry points it holds.
 *
 * @param modules - The package's modules
 * @param packageName - The package's npm name
 * @param subpath - The folder, empty for the package root
 * @returns The modules below it
 */
export function modulesBelow(modules: ApiModule[], packageName: string, subpath: string): ApiModule[] {
  return modules.filter((module) => {
    const below = moduleSubpath(packageName, module.name)
    return below !== subpath && (subpath === '' || below.startsWith(`${subpath}/`))
  })
}

/**
 * The entry points a page for a folder that is no entry point lists: those inside it, or, for
 * a folder holding none, the entries its name ends, such as `browser/channel` and
 * `node/channel` for `channel`. The second case is the shared page of an isomorphic package,
 * documenting once what each platform's entry exports under its own path.
 *
 * @param modules - The package's modules
 * @param packageName - The package's npm name
 * @param subpath - The folder's subpath beneath the package
 * @returns The modules, in name order
 */
export function folderEntries(modules: ApiModule[], packageName: string, subpath: string): ApiModule[] {
  const below = modulesBelow(modules, packageName, subpath)
  if (below.length > 0 || subpath === '') return below
  return modules.filter((module) => moduleSubpath(packageName, module.name).endsWith(`/${subpath}`))
}

/**
 * The module of one entry point.
 *
 * @param modules - The package's modules
 * @param packageName - The package's npm name
 * @param subpath - The entry's subpath
 * @returns The module, or undefined when the bundle has none for it
 */
export function findModule(modules: ApiModule[], packageName: string, subpath: string): ApiModule | undefined {
  return modules.find((module) => moduleSubpath(packageName, module.name) === subpath)
}

/**
 * The name a module documents an export under: the same name when the module exports it
 * under that name too, else the module's own name for the declaration.
 *
 * @param module - The module documenting the declaration
 * @param node - The export as the listing page has it
 * @param name - The name the listing page exports it under
 * @returns The name the module's page anchors
 */
function nameIn(module: ApiModule, node: TypeDocNode, name: string): string {
  const documented = module.exports.find((candidate) => candidate.id === node.id || candidate.partner?.id === node.id)
  if (documented === undefined) return name
  return exportedNames(documented).includes(name) ? name : documented.name
}

/**
 * One listing per name an export is imported by, each pointing at its documentation.
 *
 * @param node - The export as the listing page has it
 * @param owner - The module documenting it
 * @param anchored - Whether a name takes this page's anchor
 * @returns A listing for its name and for each alias
 */
function listingsOf(node: TypeDocNode, owner: ApiModule, anchored: (name: string) => boolean): ApiListing[] {
  return exportedNames(node).map((name) => ({ name, owner, ownerName: nameIn(owner, node, name), anchored: anchored(name) }))
}

/**
 * The model of one entry point's page.
 *
 * A parent entry commonly re-exports what the entries below it declare. Each such export is
 * owned by the most specific entry below that exports it, and the parent lists it by name with
 * a link there, so every declaration is documented in full once, on the page of the entry that
 * owns it. The ownership rule is {@link homeModules}, restricted to the entry and those below.
 *
 * @param data - TypeDoc output for the package
 * @param packageName - The package's npm name
 * @param subpath - The entry's subpath beneath the package, such as `bundle/rollup`
 * @returns The model, or null when the bundle has no module for the subpath
 */
export function entryModel(data: TypeDocOutput, packageName: string, subpath: string): EntryModel | null {
  const modules = collectModules(data)
  const module = findModule(modules, packageName, subpath)
  if (module === undefined) return null
  const children = modulesBelow(modules, packageName, moduleSubpath(packageName, module.name))
  const homes = homeModules([module, ...children])
  const byName = createMap(children.map((child) => [child.name, child]))
  const own: TypeDocNode[] = []
  const reexports: ApiListing[] = []
  for (const node of module.exports) {
    const owner = byName.get(homes.get(node.id) ?? module.name)
    if (owner === undefined) own.push(node)
    else reexports.push(...listingsOf(node, owner, () => true))
  }
  return { module, own, reexports, children }
}

/**
 * The model of a multi-entry package's landing page: each declaration in full once, under its
 * home module, and listed by name under every other module exporting it.
 *
 * Every name the package exports gets one `api-` id on the page: the full declarations take
 * theirs first, then each listing takes the name it is exported under when no earlier part of
 * the page holds it. A declaration whose name an earlier one already holds, such as a twin
 * declared once per platform, is rendered without ids.
 *
 * @param modules - The package's modules, from {@link collectModules}
 * @returns The modules in name order
 */
export function landingModel(modules: ApiModule[]): LandingModule[] {
  const homes = homeModules(modules)
  const byName = createMap(modules.map((module) => [module.name, module]))
  const taken = createSet<string>()
  const claim = (name: string): boolean => {
    if (taken.has(name)) return false
    taken.add(name)
    return true
  }
  const pages = modules.map((module) => ({
    module,
    own: module.exports
      .filter((node) => homes.get(node.id) === module.name)
      .map((node) => {
        const anchored = claim(node.name)
        return { node: anchored ? { ...node, exportAliases: node.exportAliases?.filter(claim) } : node, anchored }
      }),
    listed: [] as ApiListing[],
  }))
  for (const page of pages) {
    for (const node of page.module.exports) {
      const home = homes.get(node.id)
      const owner = home === undefined ? undefined : byName.get(home)
      if (owner === undefined || owner === page.module) continue
      page.listed.push(...listingsOf(node, owner, claim))
    }
  }
  return pages
}

/** The deepest entries found so far that export one name. */
interface DeepestRoutes {
  /** How deep they sit beneath the package */
  depth: number
  /** Their pages */
  routes: Set<string>
}

/**
 * The page of a package that documents each name it exports: the deepest entry exporting the
 * name, or the landing page when several entries share that depth.
 *
 * This is the rule `lib-inline-code-links` links mentions by, so search, type links and the
 * lint fixer send a reader to the same page.
 *
 * @param data - TypeDoc output for the package
 * @param packageName - The package's npm name
 * @param packageHref - The package's landing page, with a trailing slash
 * @returns Each exported name with the page documenting it, with a trailing slash
 */
export function symbolRoutes(data: TypeDocOutput, packageName: string, packageHref: string): Record<string, string> {
  if (!hasModules(data)) {
    const routes: Record<string, string> = {}
    for (const name of resolveUniqueExports(data.children ?? [], buildNodeLookup(data)).flatMap(exportedNames)) routes[name] = packageHref
    return routes
  }
  const best = createMap<string, DeepestRoutes>()
  for (const module of collectModules(data)) {
    const subpath = moduleSubpath(packageName, module.name)
    const depth = depthOf(subpath)
    const route = subpath === '' ? packageHref : `${packageHref}${subpath}/`
    for (const name of module.exports.flatMap(exportedNames)) {
      const known = best.get(name)
      if (known === undefined || depth > known.depth) best.set(name, { depth, routes: createSet([route]) })
      else if (depth === known.depth) known.routes.add(route)
    }
  }
  const routes: Record<string, string> = {}
  for (const [name, { routes: pages }] of best) routes[name] = pages.size === 1 ? [...pages][0] : packageHref
  return routes
}

/**
 * Every name a resolved export is imported by.
 *
 * @param node - A resolved export
 * @returns Its name and its aliases
 */
function exportedNames(node: TypeDocNode): string[] {
  return [node.name, ...(node.exportAliases ?? [])]
}

/**
 * The ids a rendered declaration carries: its own, its aliases', its members' and its
 * parameters', exactly as the reference components assign them.
 *
 * @param node - The declaration, under the name its page exports it
 * @returns The ids, without the `#`
 */
export function declarationAnchors(node: TypeDocNode): string[] {
  const ids = exportedNames(node).map((name) => `api-${name}`)
  const parameters = (prefix: string, signature: Signature | undefined): string[] =>
    (signature?.parameters ?? []).map((parameter) => `api-${prefix}-param-${parameter.name}`)
  if (listedKind(node) === ReflectionKind.Function) return [...ids, ...parameters(node.name, callSignatures(node)[0])]
  if (node.kind === ReflectionKind.Namespace) return [...ids, ...(node.children ?? []).flatMap(declarationAnchors)]
  if (node.kind !== ReflectionKind.Class && node.kind !== ReflectionKind.Interface) return ids
  const members = groupMembers(node)
  return [
    ...ids,
    ...members.constructors.flatMap((member) => [
      `api-${node.name}-constructor`,
      ...parameters(`${node.name}-constructor`, member.signatures?.[0]),
    ]),
    ...[...members.properties, ...members.accessors].map((member) => `api-${node.name}-prop-${member.name}`),
    ...members.methods.flatMap((member) => [
      `api-${node.name}-method-${member.name}`,
      ...parameters(`${node.name}-method-${member.name}`, member.signatures?.[0]),
    ]),
  ]
}

/**
 * Every `api-` id an entry point's page carries.
 *
 * @param model - What the entry's page renders, from {@link entryModel}
 * @returns The ids, each once
 */
export function entryAnchors(model: EntryModel): Set<string> {
  return createSet([...model.own.flatMap(declarationAnchors), ...model.reexports.map((listing) => `api-${listing.name}`)])
}

/**
 * Every `api-` id a multi-entry package's landing page carries.
 *
 * @param pages - The landing model
 * @returns The ids, each once
 */
export function landingAnchors(pages: LandingModule[]): Set<string> {
  const ids = createSet<string>()
  for (const page of pages) {
    for (const { node, anchored } of page.own) if (anchored) declarationAnchors(node).forEach((id) => ids.add(id))
    for (const listing of page.listed) if (listing.anchored) ids.add(`api-${listing.name}`)
  }
  return ids
}

/**
 * Every `api-` id a library page carries, read from the models its reference renders, so a
 * link check holds a link to what the page shows rather than to what the sources export.
 *
 * @param data - TypeDoc output for the package
 * @param packageName - The package's npm name
 * @param subpath - The entry's subpath, empty for the package's landing page
 * @returns The ids, or null when the page renders no reference for the subpath
 */
export function pageAnchors(data: TypeDocOutput, packageName: string, subpath: string): Set<string> | null {
  if (subpath === '') {
    if (hasModules(data)) return landingAnchors(landingModel(collectModules(data)))
    return createSet(resolveUniqueExports(data.children ?? [], buildNodeLookup(data)).flatMap(declarationAnchors))
  }
  // why: a platform's page of a mirrored entry renders the shared module's reference
  const model = entryModel(data, packageName, mirrorPage(data, packageName, subpath)?.shared ?? subpath)
  return model === null ? null : entryAnchors(model)
}

/**
 * The entry points a package exports that its bundle has no module for, which would leave
 * their pages without a reference.
 *
 * @param data - TypeDoc output for the package
 * @param packageName - The package's npm name
 * @param subpaths - The subpaths its `exports` map names, empty for the root
 * @returns The subpaths with no module, in the order given
 */
export function missingEntryModules(data: TypeDocOutput, packageName: string, subpaths: string[]): string[] {
  // why: a package with one entry point is converted as that entry's declarations, with no module to name
  if (!hasModules(data)) return subpaths.length > 1 ? subpaths : []
  // why: a platform's module of a mirrored entry is an entry point's module, though the reference documents it through the shared module
  const subpathsWithModules = createSet(
    (data.children ?? []).filter((child) => child.kind === ReflectionKind.Module).map((child) => moduleSubpath(packageName, child.name))
  )
  return subpaths.filter((subpath) => !subpathsWithModules.has(subpath))
}

/** Where a platform's entry point is documented. */
export interface MirrorPage {
  /** The shared subpath, empty for the package root */
  shared: string
  /** The platform the entry point is for */
  runtime: string
}

/**
 * Whether a subpath is one platform's entry point of a mirrored entry, and which.
 *
 * @param data - TypeDoc output for the package, folded
 * @param packageName - The package's npm name
 * @param subpath - The entry's subpath beneath the package
 * @returns The shared subpath and the runtime, or null for an entry point no group mirrors
 */
export function mirrorPage(data: TypeDocOutput, packageName: string, subpath: string): MirrorPage | null {
  for (const child of data.children ?? []) {
    if (child.mirrorOf === undefined || moduleSubpath(packageName, child.name) !== subpath) continue
    const shared = (data.children ?? []).find((candidate) => candidate.mirrors?.some((mirror) => mirror.subpath === subpath))
    const runtime = shared?.mirrors?.find((mirror) => mirror.subpath === subpath)?.runtime
    return runtime === undefined ? null : { shared: child.mirrorOf, runtime }
  }
  return null
}

/**
 * The shared subpath a subpath at or below a platform's root stands for: the place the roots'
 * parent gives what lies below the root. It covers the platform entry points and the folders
 * holding them alike, so every page under a root can name the shared page it is a view of.
 *
 * @param data - TypeDoc output for the package, folded
 * @param subpath - A subpath beneath the package, such as `browser/channel`
 * @returns The shared subpath, empty for the package root, or null for a subpath under no platform's root
 *
 * @example
 * ```typescript
 * sharedPlace(networkProtocolApi, 'browser/channel') // 'channel'
 * sharedPlace(networkProtocolApi, 'browser') // ''
 * sharedPlace(networkProtocolApi, 'queue') // null
 * ```
 */
export function sharedPlace(data: TypeDocOutput, subpath: string): string | null {
  for (const child of data.children ?? []) {
    for (const { root } of child.mirrors ?? []) {
      if (subpath !== root && !subpath.startsWith(`${root}/`)) continue
      const parent = root.includes('/') ? root.slice(0, root.lastIndexOf('/')) : ''
      return [parent, subpath.slice(root.length + 1)].filter((part) => part !== '').join('/')
    }
  }
  return null
}
