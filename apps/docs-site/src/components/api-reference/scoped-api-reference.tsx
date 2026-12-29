import type { MarkdownSection } from '../../lib/slug'
import type { EntryModel } from './api-entries'
import type { KindGroups } from './api-exports'
import type { EntryPointLink } from './entry-points'
import type { TypeDocNode } from './types'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { AnchorLink } from '../anchor-link'
import { H2, H3 } from '../heading-with-anchor'
import { moduleSubpath } from './api-entries'
import { countGroups, groupByKind, moduleImportPath } from './api-exports'
import { EntryPointList } from './entry-points'
import { FunctionSignature } from './function-signature'
import { TypeDefinition } from './type-definition'
import { ReflectionKind } from './types'

/** The kind sections in page order: group, heading, glyph colour, glyph, anchor slug. */
export const SCOPED_KIND_SECTIONS: Array<[keyof KindGroups, string, string, string, string]> = [
  ['functions', 'Functions', 'text-blue-500', 'ƒ', 'functions'],
  ['classes', 'Classes', 'text-amber-500', '◇', 'classes'],
  ['interfaces', 'Interfaces', 'text-purple-500', '◈', 'interfaces'],
  ['types', 'Types', 'text-teal-500', '◆', 'types'],
  ['variables', 'Variables', 'text-green-500', '●', 'variables'],
  ['enums', 'Enums', 'text-orange-500', '⬡', 'enums'],
  ['namespaces', 'Namespaces', 'text-orange-500', '⧫', 'namespaces'],
]

/** The anchor of the list of entry points below an entry or a folder. */
export const ENTRY_POINTS_ANCHOR = 'entry-points'

/** The anchor of the list of names an entry re-exports from the entries below it. */
export const REEXPORTS_ANCHOR = 'scoped-api-reexports'

interface ScopedApiReferenceProps {
  /** The entry's model, from `entryModel` */
  model: EntryModel
  /** Full npm package name (e.g., '@hyperfrontend/versioning'). */
  packageName: string
  /** The package's landing page, trailing slash included */
  libraryHref: string
  /** The entry points below this one, linked */
  entries: EntryPointLink[]
}

interface NamespaceListingProps {
  /** Namespace node to render */
  node: TypeDocNode
}

/**
 * Renders a namespace's children inline. Server-only — no toggle state.
 * @param props - Component props.
 * @param props.node - Namespace node whose children to render.
 */
function NamespaceListing({ node }: NamespaceListingProps) {
  if (!node.children || node.children.length === 0) return null

  return (
    <div className="pt-8 pb-3 first:pt-0" id={`api-${node.name}`}>
      <div className="flex items-center gap-2 group">
        <AnchorLink id={`api-${node.name}`} />
        <h4 className="api-symbol min-w-0 text-slate-900 dark:text-white">{node.name}</h4>
        <span className="text-xs text-slate-500 dark:text-slate-400">({node.children.length} exports)</span>
      </div>
      <div className="mt-3 ml-4 pl-4 border-l-2 border-slate-200 dark:border-slate-700">
        {node.children.map((child) =>
          child.kind === ReflectionKind.Function ? (
            <FunctionSignature key={child.id} node={child} level={4} />
          ) : (
            <TypeDefinition key={child.id} node={child} level={4} />
          )
        )}
      </div>
    </div>
  )
}

interface SectionProps {
  /** Section heading label */
  heading: string
  /** Hex glyph indicator color class */
  iconClass: string
  /** Section glyph */
  icon: string
  /** Anchor id slug, e.g., 'functions' renders to '#scoped-api-functions' */
  anchor: string
  /** Children to render below the heading */
  children: React.ReactNode
}

/**
 * Header + container for one Kind group within a scoped API reference.
 * @param props - Component props.
 * @param props.heading - Plain-text heading (e.g., "Functions").
 * @param props.iconClass - Tailwind text color class for the glyph.
 * @param props.icon - Glyph character.
 * @param props.anchor - Slug appended to `#scoped-api-` to form the section id.
 * @param props.children - Rendered exports.
 */
function Section({ heading, iconClass, icon, anchor, children }: SectionProps) {
  return (
    <section id={`scoped-api-${anchor}`} className="mb-6 last:mb-0">
      <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2 flex items-center gap-2">
        <span className={iconClass}>{icon}</span> {heading}
      </h3>
      <div className="divide-y divide-slate-200 dark:divide-slate-800">{children}</div>
    </section>
  )
}

/**
 * Whether an entry point's page has a reference section to show: exports of its own or
 * re-exported, or entry points below it.
 *
 * The page that mounts {@link ScopedApiReference} has to know this before it
 * renders: its document index lists the reference as a section, and an entry
 * pointing at a heading that never renders is a dead link.
 * @param model - The entry's model, or null when the bundle has no module for it
 * @returns True when the section renders
 * @example
 * ```typescript
 * hasScopedApiReference(entryModel(apiData, '@hyperfrontend/features', 'host'))  // true
 * ```
 */
export function hasScopedApiReference(model: EntryModel | null): model is EntryModel {
  return model !== null && model.own.length + model.reexports.length + model.children.length > 0
}

/**
 * The sections a page's document index offers for its reference: the reference itself, the
 * entry points below, each kind section and the re-exports, in page order.
 *
 * @param model - The entry's model
 * @returns Title, anchor and outline level of each section
 */
export function scopedReferenceSections(model: EntryModel): MarkdownSection[] {
  const groups = groupByKind(model.own)
  const sections: MarkdownSection[] = [{ title: 'API Reference', anchor: 'api-reference', level: 2 }]
  if (model.children.length > 0) sections.push({ title: 'Entry points', anchor: ENTRY_POINTS_ANCHOR, level: 3 })
  for (const [key, heading, , , anchor] of SCOPED_KIND_SECTIONS) {
    if (groups[key].length > 0) sections.push({ title: heading, anchor: `scoped-api-${anchor}`, level: 3 })
  }
  if (model.reexports.length > 0) sections.push({ title: 'Re-exported', anchor: REEXPORTS_ANCHOR, level: 3 })
  return sections
}

/** Props for {@link Reexports}. */
interface ReexportsProps {
  /** The entry's model */
  model: EntryModel
  /** The package's npm name */
  packageName: string
  /** The package's landing page, trailing slash included */
  libraryHref: string
}

/**
 * The names an entry re-exports from the entries below it, grouped by the entry that owns and
 * documents each, every name anchored here and linked to its documentation there.
 * @param props - See {@link ReexportsProps}.
 * @param props.model - The entry's model
 * @param props.packageName - The package's npm name
 * @param props.libraryHref - The package's landing page
 * @returns The section
 */
function Reexports({ model, packageName, libraryHref }: ReexportsProps) {
  const owners = [...createSet(model.reexports.map((listing) => listing.owner))].sort((a, b) => a.name.localeCompare(b.name))
  return (
    <section id={REEXPORTS_ANCHOR} className="mb-6 last:mb-0">
      <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2 flex items-center gap-2">
        <span className="text-slate-400">↗</span> Re-exported from the entry points below
      </h3>
      <dl className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
        {owners.map((owner) => {
          const page = `${libraryHref}${moduleSubpath(packageName, owner.name)}/`
          return (
            <div key={owner.name} className="py-2">
              <dt>
                <a href={page} className="font-mono text-primary-600 hover:underline dark:text-primary-400 break-all">
                  {moduleImportPath(packageName, owner.name)}
                </a>
              </dt>
              <dd className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                {model.reexports
                  .filter((listing) => listing.owner === owner)
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((listing) => (
                    <a
                      key={listing.name}
                      id={`api-${listing.name}`}
                      href={`${page}#api-${listing.ownerName}`}
                      className="font-mono text-slate-700 hover:text-primary-600 hover:underline dark:text-slate-300 dark:hover:text-primary-400"
                    >
                      {listing.name}
                    </a>
                  ))}
              </dd>
            </div>
          )
        })}
      </dl>
    </section>
  )
}

/** Props for {@link Contents}. */
interface ContentsProps {
  /** The entry's own declarations by kind */
  groups: KindGroups
  /** The entry's model */
  model: EntryModel
}

/**
 * The reference's contents line: how many declarations of each kind the entry holds, how many
 * names it re-exports and how many entry points sit below it, each a jump to its section.
 * @param props - See {@link ContentsProps}.
 * @param props.groups - The entry's own declarations by kind
 * @param props.model - The entry's model
 * @returns The navigation line
 */
function Contents({ groups, model }: ContentsProps) {
  const links: Array<[string, string]> = []
  if (model.children.length > 0) links.push([`#${ENTRY_POINTS_ANCHOR}`, `Entry points (${model.children.length})`])
  for (const [key, heading, , , anchor] of SCOPED_KIND_SECTIONS) {
    if (groups[key].length > 0) links.push([`#scoped-api-${anchor}`, `${heading} (${groups[key].length})`])
  }
  if (model.reexports.length > 0) links.push([`#${REEXPORTS_ANCHOR}`, `Re-exported (${model.reexports.length})`])
  return (
    <nav className="mb-6 pb-4 border-b border-slate-200 dark:border-slate-700" aria-label="API reference contents">
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
        {links.map(([href, label]) => (
          <a key={href} href={href} className="text-primary-600 hover:underline dark:text-primary-400">
            {label}
          </a>
        ))}
      </div>
    </nav>
  )
}

/**
 * Renders the reference of a single secondary entrypoint.
 *
 * Leads with the entry's `@module` description and a contents line, lists the entry points
 * below it, then documents each declaration the entry owns, grouped by kind, and lists the
 * names it re-exports from the entries below with links to where each is documented.
 * @param props - Component props.
 * @param props.model - The entry's model.
 * @param props.packageName - The library's npm package name.
 * @param props.libraryHref - The package's landing page.
 * @param props.entries - The entry points below this one, linked.
 * @returns The reference section.
 * @example
 * <ScopedApiReference model={entryModel(apiData, pkg, 'commits')} packageName={pkg} libraryHref="/docs/libraries/versioning/" entries={entries} />
 */
export function ScopedApiReference({ model, packageName, libraryHref, entries }: ScopedApiReferenceProps) {
  const groups = groupByKind(model.own)
  return (
    <div className="scoped-api-reference">
      {/* why: the same id and anchor the package page gives its reference, so one address form reaches it from anywhere it is published */}
      <H2
        id="api-reference"
        className="text-xl font-bold text-slate-900 dark:text-white mb-4 mt-8 pt-4 border-t border-slate-200 dark:border-slate-700"
      >
        API Reference
      </H2>

      {model.module.description && <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">{model.module.description}</p>}

      <Contents groups={groups} model={model} />

      {entries.length > 0 && (
        <>
          <H3 id={ENTRY_POINTS_ANCHOR} className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
            Entry points
          </H3>
          <EntryPointList entries={entries} parent={moduleImportPath(packageName, model.module.name)} />
        </>
      )}

      {countGroups(groups) === 0 && model.reexports.length === 0 && (
        <p className="text-sm text-slate-500 dark:text-slate-400 py-4 italic">This entry point exports no symbols of its own.</p>
      )}

      {SCOPED_KIND_SECTIONS.map(([key, heading, iconClass, icon, anchor]) =>
        groups[key].length === 0 ? null : (
          <Section key={key} heading={heading} iconClass={iconClass} icon={icon} anchor={anchor}>
            {groups[key].map((node) =>
              key === 'functions' ? (
                <FunctionSignature key={node.id} node={node} level={4} />
              ) : key === 'namespaces' ? (
                <NamespaceListing key={node.id} node={node} />
              ) : (
                <TypeDefinition key={node.id} node={node} level={4} />
              )
            )}
          </Section>
        )
      )}

      {model.reexports.length > 0 && <Reexports model={model} packageName={packageName} libraryHref={libraryHref} />}
    </div>
  )
}
