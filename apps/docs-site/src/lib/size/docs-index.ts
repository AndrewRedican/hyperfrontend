import type { TypeDocNode, TypeDocOutput } from '@/components/api-reference/types'
import type { NavItem } from '@/lib/navigation'
import type { ApiKind, EntryDocs, PackageLinks, SizeDocs } from './docs'
import { buildNodeLookup, resolveUniqueExports } from '@/components/api-reference/type-utils'
import { ReflectionKind } from '@/components/api-reference/types'
import { getLibraryApi, getManifest } from '@/lib/docs-loader'
import { docsNavigation } from '@/lib/navigation'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { NO_DOCS } from './docs'
import { sizeRouteOf } from './slugs'

/**
 * Builds the documentation index of a size page from the site's own
 * navigation and the reference data its documentation pages render. Read at
 * build time only.
 */

/**
 * The kind the reference gives each reflection that exists at run time. A size
 * report measures values, so an interface or a type alias is never looked up.
 */
const KINDS: Readonly<Record<number, ApiKind>> = {
  [ReflectionKind.Function]: 'function',
  [ReflectionKind.Class]: 'class',
  [ReflectionKind.Variable]: 'variable',
  [ReflectionKind.Enum]: 'enum',
  [ReflectionKind.Namespace]: 'namespace',
}

/**
 * Every package entry of the navigation, wherever it is nested.
 *
 * @param items - A level of the navigation
 * @returns The entries that name a package
 */
function packageItems(items: readonly NavItem[]): NavItem[] {
  return items.flatMap((item) => (item.packageName === undefined ? packageItems(item.children ?? []) : [item]))
}

/**
 * Every page below a navigation entry.
 *
 * @param item - A navigation entry
 * @returns The routes of its descendants, without a trailing slash
 */
function pagesBelow(item: NavItem): string[] {
  return (item.children ?? []).flatMap((child) => [...(child.href === undefined ? [] : [child.href]), ...pagesBelow(child)])
}

/**
 * Each documented declaration's kind, by name.
 *
 * @param nodes - Declarations, references resolved
 * @returns The kinds of those the reference lists
 */
function kindsOf(nodes: readonly TypeDocNode[]): Record<string, ApiKind> {
  const kinds: Record<string, ApiKind> = {}
  for (const node of nodes) {
    const kind = KINDS[node.kind]
    if (kind !== undefined) kinds[node.name] = kind
  }
  return kinds
}

/**
 * The entry points the reference data documents, by subpath.
 *
 * @param api - The package's reference data
 * @param packageName - The full name the reference's modules are named under
 * @param packageHref - The package's page, with a trailing slash
 * @param pages - The routes below the package's page, without a trailing slash
 * @returns Each entry point's page, reference and kinds
 */
function entriesOf(api: TypeDocOutput, packageName: string, packageHref: string, pages: ReadonlySet<string>): Record<string, EntryDocs> {
  const modules = (api.children ?? []).filter((child) => child.kind === ReflectionKind.Module)
  if (modules.length === 0) return { '.': { href: packageHref, reference: packageHref, kinds: kindsOf(api.children ?? []) } }
  const lookup = buildNodeLookup(api)
  const entries: Record<string, EntryDocs> = {}
  for (const module of modules) {
    const kinds = kindsOf(resolveUniqueExports(module.children ?? [], lookup))
    if (module.name === packageName || module.name === 'index') {
      entries['.'] = { href: packageHref, reference: packageHref, kinds }
      continue
    }
    const below = module.name.startsWith(`${packageName}/`) ? module.name.slice(packageName.length + 1) : module.name
    const page = `${packageHref}${below}`
    const href = pages.has(page) ? `${page}/` : null
    entries[`./${below}`] = { href, reference: href ?? packageHref, kinds }
  }
  return entries
}

/**
 * The documentation index of one package's size page.
 *
 * @param packageName - The package's full name
 * @returns The pages and references its size page links to; empty for a package the site does not document
 *
 * @example
 * ```typescript
 * sizeDocsOf('@hyperfrontend/forge').entries['./service']?.href // => '/docs/libraries/forge/service/'
 * ```
 */
export function sizeDocsOf(packageName: string): SizeDocs {
  const items = packageItems(docsNavigation).filter((item) => item.href !== undefined)
  const packages: Record<string, PackageLinks> = {}
  for (const item of items) {
    const sizes = sizeRouteOf(item.packageName as string)
    packages[item.packageName as string] = { docs: `${item.href}/`, sizes: sizes === null ? null : `${sizes}/` }
  }
  const own = items.find((item) => item.packageName === packageName)
  if (own === undefined) return { ...NO_DOCS, packages }
  const packageHref = `${own.href}/`
  const library = getManifest()?.libraries.find((candidate) => candidate.packageName === packageName)
  const api = library === undefined || !library.hasApi ? null : (getLibraryApi(library.slug) as TypeDocOutput | null)
  const pages = createSet(pagesBelow(own).map((page) => `${page}`))
  return { packageHref, entries: api === null ? {} : entriesOf(api, packageName, packageHref, pages), packages }
}
