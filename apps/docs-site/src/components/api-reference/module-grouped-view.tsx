'use client'

import type { ApiListing, LandingModule } from './api-entries'
import type { KindGroups } from './api-exports'
import type { ApiHeadingLevel } from './heading-level'
import type { TypeDocOutput, TypeDocNode } from './types'
import { Fragment, useState, useMemo, useEffect, useCallback, useRef } from 'react'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { requestAnimationFrame, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { AnchorLink } from '../anchor-link'
import { ApiAnchors, useApiAnchor } from './api-anchors'
import { landingModel, moduleSubpath } from './api-entries'
import { collectModules, groupByKind, moduleImportPath } from './api-exports'
import { hasPlatformDeclarations } from './api-isomorphic'
import { CopyButton } from './copy-button'
import { FunctionSignature } from './function-signature'
import { headingTag } from './heading-level'
import { HighlightMatch } from './highlight-match'
import { PlatformImport } from './platform-notes'
import { TypeDefinition } from './type-definition'
import { ReflectionKind } from './types'

interface ModuleGroupedViewProps {
  data: TypeDocOutput
  /** The package's landing page, trailing slash included, which each entry's page sits below */
  libraryHref: string
  searchQuery?: string
  initialHash?: string
}

/** One module as the grouped view lists it, after the search filter. */
interface ModuleGroup {
  /** The module and what it renders */
  page: LandingModule
  /** Declarations this module is home to that match the search */
  own: LandingModule['own']
  /** Names documented under another module that match the search */
  listed: ApiListing[]
}

/** The attribute naming the module a contents panel belongs to, so a hash can open the right one. */
const MODULE_ATTRIBUTE = 'data-module'

/**
 * Renders API documentation grouped by module/entry-point
 * Used for libraries with multiple entry points like network-protocol, state-machine, ui-utils
 *
 * Each declaration is documented once, under its home module (see `landingModel`), and listed
 * by name under every other module exporting it, so each `api-` id is on the page once.
 * @param props - Component props
 * @param props.data - TypeDoc output data to render
 * @param props.libraryHref - The package's landing page, which each entry's page sits below
 * @param props.searchQuery - Optional search query to filter exports
 * @param props.initialHash - Optional URL hash to auto-expand module and scroll to element
 */
export function ModuleGroupedView({ data, libraryHref, searchQuery = '', initialHash }: ModuleGroupedViewProps) {
  const [expandedModules, setExpandedModules] = useState<Set<string>>(createSet())

  const pages = useMemo(() => landingModel(collectModules(data)), [data])

  const modules = useMemo(() => {
    const query = searchQuery.toLowerCase()
    const matches = (name: string) => !query || name.toLowerCase().includes(query)
    const groups: ModuleGroup[] = []
    for (const page of pages) {
      const own = page.own.filter(({ node }) => matches(node.name))
      const listed = page.listed.filter((listing) => matches(listing.name))
      if (own.length + listed.length > 0) groups.push({ page, own, listed })
    }
    return groups
  }, [pages, searchQuery])

  const toggleModule = (moduleName: string) => {
    setExpandedModules((prev) => {
      const next = createSet(prev)
      if (next.has(moduleName)) {
        next.delete(moduleName)
      } else {
        next.add(moduleName)
      }
      return next
    })
  }

  const expandAll = () => {
    setExpandedModules(createSet(modules.map((m) => m.page.module.name)))
  }

  const collapseAll = () => {
    setExpandedModules(createSet())
  }

  /**
   * Opens the module whose contents hold the element a hash names, then scrolls to the element
   * and highlights it for a moment.
   */
  const reveal = useCallback((hash: string) => {
    const element = document.getElementById(decodeURIComponent(hash.replace(/^#/, '')))
    if (!element) return
    const owner = element.closest(`[${MODULE_ATTRIBUTE}]`)?.getAttribute(MODULE_ATTRIBUTE)
    if (owner) setExpandedModules((prev) => (prev.has(owner) ? prev : createSet([...prev, owner])))
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        element.scrollIntoView({ behavior: 'smooth', block: 'start' })
        element.classList.add('ring-2', 'ring-primary-500', 'ring-offset-2')
        setTimeout(() => {
          element.classList.remove('ring-2', 'ring-primary-500', 'ring-offset-2')
        }, 2000)
      })
    })
  }, [])

  useEffect(() => {
    if (initialHash) reveal(initialHash)
  }, [initialHash, reveal])

  const prevSearchQuery = useRef(searchQuery)

  useEffect(() => {
    if (searchQuery && searchQuery !== prevSearchQuery.current) {
      setExpandedModules(createSet(modules.map((m) => m.page.module.name)))
    }
    prevSearchQuery.current = searchQuery
  }, [searchQuery, modules])

  useEffect(() => {
    const handleHashChange = () => {
      if (window.location.hash) reveal(window.location.hash)
    }
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [reveal])

  if (modules.length === 0) {
    return <div className="text-sm text-slate-500 dark:text-slate-400 py-4">No modules found in this package.</div>
  }

  const totalDeclarations = modules.reduce((sum, m) => sum + m.own.length, 0)
  const allExpanded = expandedModules.size === modules.length
  const noneExpanded = expandedModules.size === 0

  return (
    <div className="module-grouped-view">
      {/* Module overview */}
      <div className="mb-6 p-4 bg-slate-50 dark:bg-slate-800/50 rounded-lg">
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">Module Structure</p>
          <div className="flex gap-2">
            <button
              onClick={expandAll}
              disabled={allExpanded}
              className="text-xs text-primary-600 dark:text-primary-400 hover:underline disabled:opacity-50 disabled:no-underline"
            >
              Expand all
            </button>
            <span className="text-slate-300 dark:text-slate-600">|</span>
            <button
              onClick={collapseAll}
              disabled={noneExpanded}
              className="text-xs text-primary-600 dark:text-primary-400 hover:underline disabled:opacity-50 disabled:no-underline"
            >
              Collapse all
            </button>
          </div>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {modules.length} modules · {totalDeclarations} declarations, each documented under the most specific module exporting it
        </p>
      </div>

      {/* Module list */}
      <div className="space-y-4">
        {modules.map(({ page, own, listed }) => {
          const module = page.module
          const isExpanded = expandedModules.has(module.name)
          const groups = groupByKind(own.map(({ node }) => node))
          const anchored = createSet(own.filter((entry) => entry.anchored).map((entry) => entry.node))
          const fullImportPath = moduleImportPath(data.name, module.name)
          const importStatement = `import {} from '${fullImportPath}'`
          const moduleId = `module-${module.name.replace(/\//g, '-')}`
          const subpath = moduleSubpath(data.name, module.name)

          return (
            <div key={module.name} className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden" id={moduleId}>
              {/* why: the disclosure is a real button inside the module's heading, so it is operable without a role of its own and the copy control beside it is not nested inside another control; the bar around them still toggles on a pointer click so the whole row stays a target */}
              <div
                onClick={(event) => {
                  if (event.target instanceof Element && event.target.closest('button, a')) return
                  toggleModule(module.name)
                }}
                className="w-full px-4 py-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                {/* why: the badges and the copy control keep to a column beside the name where the row has room, and step under it as a row of their own where it does not, so the name is never squeezed to a word a line */}
                <div className="min-w-0 flex-1 basis-56">
                  <h3 className="api-module text-slate-900 dark:text-white">
                    <button
                      type="button"
                      onClick={() => toggleModule(module.name)}
                      aria-expanded={isExpanded}
                      aria-controls={`${moduleId}-contents`}
                      className="flex w-full items-center gap-3 text-left"
                    >
                      <ChevronIcon expanded={isExpanded} />
                      <ImportPath path={fullImportPath} />
                    </button>
                  </h3>
                  {module.mirrors && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 ml-7 max-w-lg">
                      Imported from {module.mirrors.map((mirror) => mirror.importPath).join(' or ')}
                    </p>
                  )}
                  {module.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 ml-7 max-w-lg">{module.description}</p>
                  )}
                </div>
                <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                  <ExportBadges
                    functions={groups.functions.length}
                    classes={groups.classes.length}
                    interfaces={groups.interfaces.length}
                    types={groups.types.length}
                    variables={groups.variables.length}
                    namespaces={groups.namespaces.length}
                    listed={listed.length}
                  />
                  <div className="flex items-center gap-2">
                    {/* why: a shared module is no specifier of its own; its contents open with each platform's */}
                    {!module.mirrors && <CopyButton text={importStatement} size="sm" />}
                    {/* why: the package page is the page above every entry's, so each card links down to the entry it summarises and a crawler reaches every entry page from here; the root entry is this page */}
                    {subpath !== '' && (
                      <a
                        href={`${libraryHref}${subpath}/`}
                        aria-label={`${fullImportPath} page`}
                        className="flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-primary-600 transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-primary-400 dark:hover:bg-slate-700"
                      >
                        Page
                        <span aria-hidden="true">→</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>

              {/* why: the contents are in the document whether or not the module is open, hidden rather than absent, so the reference is there for a crawler and for find-in-page and opening a module reveals rather than renders */}
              <div
                id={`${moduleId}-contents`}
                {...{ [MODULE_ATTRIBUTE]: module.name }}
                hidden={!isExpanded}
                className="p-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700"
              >
                {module.mirrors && <PlatformImport mirrors={module.mirrors} isomorphic={hasPlatformDeclarations(module)} />}
                {KIND_HEADINGS.map(([key, heading, iconClass, icon]) =>
                  groups[key].length === 0 ? null : (
                    <div key={key} className="mb-6 last:mb-0">
                      <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2 flex items-center gap-2">
                        <span className={iconClass}>{icon}</span> {heading}
                      </h4>
                      <div className="divide-y divide-slate-200 dark:divide-slate-800">
                        {groups[key].map((node) => (
                          <ApiAnchors key={node.id} enabled={anchored.has(node)}>
                            {key === 'functions' ? (
                              <FunctionSignature node={node} searchQuery={searchQuery} level={5} />
                            ) : key === 'namespaces' ? (
                              <NamespaceSection node={node} searchQuery={searchQuery} level={5} />
                            ) : (
                              <TypeDefinition node={node} searchQuery={searchQuery} level={5} />
                            )}
                          </ApiAnchors>
                        ))}
                      </div>
                    </div>
                  )
                )}

                {listed.length > 0 && <ListedNames listed={listed} packageName={data.name} />}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** The kind sections a module's contents list, in page order: group, heading, glyph colour, glyph. */
const KIND_HEADINGS: Array<[keyof KindGroups, string, string, string]> = [
  ['functions', 'Functions', 'text-blue-500', 'ƒ'],
  ['classes', 'Classes', 'text-amber-500', '◇'],
  ['interfaces', 'Interfaces', 'text-purple-500', '◈'],
  ['types', 'Types', 'text-teal-500', '◆'],
  ['variables', 'Variables', 'text-green-500', '●'],
  ['enums', 'Enums', 'text-orange-500', '⬡'],
  ['namespaces', 'Namespaces', 'text-orange-500', '⧫'],
]

/** Props for {@link ListedNames}. */
interface ListedNamesProps {
  /** Names documented under another module */
  listed: ApiListing[]
  /** The package's npm name */
  packageName: string
}

/**
 * The names a module exports that another module documents, grouped by that module, each a
 * jump to its documentation and, where the page holds no other anchor for the name, its anchor.
 * @param props - See {@link ListedNamesProps}.
 * @param props.listed - Names documented under another module
 * @param props.packageName - The package's npm name
 * @returns The list
 */
function ListedNames({ listed, packageName }: ListedNamesProps) {
  const owners = [...createSet(listed.map((listing) => listing.owner))].sort((a, b) => a.name.localeCompare(b.name))
  return (
    <div className="mb-6 last:mb-0">
      <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2 flex items-center gap-2">
        <span className="text-slate-400">↗</span> Also exported here
      </h4>
      <dl className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
        {owners.map((owner) => (
          <div key={owner.name} className="py-2">
            <dt className="font-mono text-slate-500 dark:text-slate-400 break-all">{moduleImportPath(packageName, owner.name)}</dt>
            <dd className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
              {listed
                .filter((listing) => listing.owner === owner)
                .map((listing) => (
                  <a
                    key={listing.name}
                    id={listing.anchored ? `api-${listing.name}` : undefined}
                    href={`#api-${listing.ownerName}`}
                    className="font-mono text-slate-700 hover:text-primary-600 hover:underline dark:text-slate-300 dark:hover:text-primary-400"
                  >
                    {listing.name}
                  </a>
                ))}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** Props for {@link ImportPath}. */
interface ImportPathProps {
  /** The full import specifier, e.g. `@hyperfrontend/network-protocol/browser/channel` */
  path: string
}

/**
 * An import path that folds at its own separators.
 *
 * A specifier is one word to the line breaker, so on a narrow screen it would
 * be broken wherever the line happened to end. A break opportunity after each
 * slash lets it fold segment by segment instead, and the segments stay whole.
 * @param props - See {@link ImportPathProps}.
 * @param props.path - The full import specifier
 * @returns The path with a soft break after every separator
 */
function ImportPath({ path }: ImportPathProps) {
  const segments = path.split('/')
  return (
    <span>
      {segments.map((segment, index) => (
        <Fragment key={index}>
          {index > 0 ? (
            <>
              /<wbr />
            </>
          ) : null}
          {segment}
        </Fragment>
      ))}
    </span>
  )
}

type ChevronIconProps = { expanded: boolean }

/**
 *
 * @param root0
 * @param root0.expanded
 */
function ChevronIcon({ expanded }: ChevronIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={2}
      stroke="currentColor"
      className={`w-4 h-4 text-slate-400 transition-transform ${expanded ? 'rotate-90' : ''}`}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
    </svg>
  )
}

interface ExportBadgesProps {
  functions: number
  classes: number
  interfaces: number
  types: number
  variables: number
  namespaces: number
  /** Names documented under another module */
  listed: number
}

/**
 *
 * @param root0
 * @param root0.functions
 * @param root0.classes
 * @param root0.interfaces
 * @param root0.types
 * @param root0.variables
 * @param root0.namespaces
 * @param root0.listed
 */
function ExportBadges({ functions, classes, interfaces, types, variables, namespaces, listed }: ExportBadgesProps) {
  return (
    <div className="flex flex-wrap gap-1">
      {functions > 0 && (
        <span className="px-1.5 py-0.5 text-xs rounded-sm bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-400">
          {functions} fn
        </span>
      )}
      {classes > 0 && (
        <span className="px-1.5 py-0.5 text-xs rounded-sm bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-400">
          {classes} cls
        </span>
      )}
      {interfaces > 0 && (
        <span className="px-1.5 py-0.5 text-xs rounded-sm bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-400">
          {interfaces} int
        </span>
      )}
      {types > 0 && (
        <span className="px-1.5 py-0.5 text-xs rounded-sm bg-teal-100 text-teal-700 dark:bg-teal-900/50 dark:text-teal-400">
          {types} type
        </span>
      )}
      {variables > 0 && (
        <span className="px-1.5 py-0.5 text-xs rounded-sm bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-400">
          {variables} var
        </span>
      )}
      {namespaces > 0 && (
        <span className="px-1.5 py-0.5 text-xs rounded-sm bg-orange-100 text-orange-700 dark:bg-orange-900/50 dark:text-orange-400">
          {namespaces} ns
        </span>
      )}
      {listed > 0 && (
        <span className="px-1.5 py-0.5 text-xs rounded-sm bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300">
          {listed} also
        </span>
      )}
    </div>
  )
}

interface NamespaceSectionProps {
  node: TypeDocNode
  searchQuery?: string
  /** Heading level of the namespace's own heading; its members sit one under it */
  level?: ApiHeadingLevel
}

/**
 * Renders a namespace with its children collapsed by default.
 * Namespaces are created by `export * as name from './module'` patterns.
 * @param root0
 * @param root0.node
 * @param root0.searchQuery
 * @param root0.level
 */
function NamespaceSection({ node, searchQuery = '', level = 3 }: NamespaceSectionProps) {
  const [isExpanded, setIsExpanded] = useState(false)
  const Symbol = headingTag(level)
  const contentsId = `api-${node.name}-members`

  const childCount = node.children?.length ?? 0
  const id = useApiAnchor(`api-${node.name}`)

  return (
    <div className="pt-8 pb-3 first:pt-0" id={id}>
      <div className="flex items-center gap-2 group">
        {id && <AnchorLink id={id} />}
        {/* why: the disclosure is a button inside the namespace's heading, so the outline names the namespace and the control that opens it is operable as one */}
        <Symbol className="api-symbol min-w-0 flex-1 text-slate-900 dark:text-white">
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            aria-expanded={isExpanded}
            aria-controls={contentsId}
            className="flex w-full items-center gap-2 text-left"
          >
            <ChevronIcon expanded={isExpanded} />
            <HighlightMatch text={node.name} query={searchQuery} />
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">({childCount} exports)</span>
          </button>
        </Symbol>
      </div>

      {isExpanded && node.children && (
        <div id={contentsId} className="mt-3 ml-6 pl-4 border-l-2 border-slate-200 dark:border-slate-700">
          {node.children.map((child) => {
            if (child.kind === ReflectionKind.Function) {
              return <FunctionSignature key={child.id} node={child} searchQuery={searchQuery} level={level} />
            }
            return <TypeDefinition key={child.id} node={child} searchQuery={searchQuery} level={level} />
          })}
        </div>
      )}
    </div>
  )
}
