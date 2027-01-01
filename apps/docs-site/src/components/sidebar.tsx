'use client'

import type { NavItem as SharedNavItem } from '../lib/navigation'
import type { NavTreeEntry } from './nav-tree-row'
import { usePathname } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { requestAnimationFrame, cancelAnimationFrame } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { revealActiveEntry } from '../lib/nav-reveal'
import { docsNavigation, getNavIconKind, getNavLabel, navMarkPackage } from '../lib/navigation'
import { NavTreeBranch, NavTreeLeaf } from './nav-tree-row'

interface NavItem extends NavTreeEntry {
  children?: NavItem[]
}

/**
 * Converts shared navigation items to sidebar-specific format.
 * Titles come from the shared label helper, so the sidebar and the mobile
 * drawer shorten an entry the same way, and each entry bakes in its
 * package/submodule icon kind.
 * @param items - The shared navigation items to convert
 * @param insidePackage - Whether the items live inside a package subtree
 * @returns The converted navigation items for sidebar
 */
function convertToSidebarNav(items: SharedNavItem[], insidePackage = false): NavItem[] {
  return items.map((item) => ({
    title: getNavLabel(item),
    qualifier: item.qualifier,
    href: item.href,
    iconKind: getNavIconKind(item, insidePackage),
    markPackage: navMarkPackage(item),
    children: item.children ? convertToSidebarNav(item.children, insidePackage || Boolean(item.packageName)) : undefined,
  }))
}

const navigation = convertToSidebarNav(docsNavigation)

/** Context for managing which section is expanded (only one at a time per depth level) */
interface SidebarContextValue {
  expandedPath: string[]
  setExpandedPath: (path: string[]) => void
}

const SidebarContext = createContext<SidebarContextValue | null>(null)

function useSidebarContext() {
  const ctx = useContext(SidebarContext)
  if (!ctx) throw createError('SidebarItem must be used within Sidebar')
  return ctx
}

/**
 * Match descriptor used while resolving the current sidebar path: the chain of
 * titles, the matched href length, and whether it was an exact-path hit.
 */
type SidebarMatch = {
  path: string[]
  hrefLength: number
  exact: boolean
}

/**
 * Finds all potential matches for the current pathname and returns the most specific one.
 * @param items
 * @param pathname
 * @param currentPath
 */
function findAllMatches(items: NavItem[], pathname: string, currentPath: string[] = []): Array<SidebarMatch> {
  const normalizedPathname = pathname.replace(/\/$/, '')
  const matches: Array<SidebarMatch> = []

  for (const item of items) {
    const itemPath = [...currentPath, item.title]
    const normalizedHref = item.href?.replace(/\/$/, '') ?? ''

    // how: check exact match
    if (normalizedHref === normalizedPathname) {
      matches.push({ path: itemPath, hrefLength: normalizedHref.length, exact: true })
    }
    // how: check prefix match
    else if (normalizedHref && normalizedPathname.startsWith(normalizedHref + '/')) {
      matches.push({ path: itemPath, hrefLength: normalizedHref.length, exact: false })
    }

    // how: always search children too
    if (item.children) {
      matches.push(...findAllMatches(item.children, pathname, itemPath))
    }
  }

  return matches
}

/**
 * Returns the path to the currently active navigation item, allowing auto-expansion
 * of the section containing the current page.
 * Finds the most specific (longest href) match across all items.
 * @param items
 * @param pathname
 */
function getActivePath(items: NavItem[], pathname: string): string[] | null {
  const matches = findAllMatches(items, pathname)

  if (matches.length === 0) return null

  // how: prioritize exact matches, then longest href (most specific prefix)
  matches.sort((a, b) => {
    if (a.exact !== b.exact) return a.exact ? -1 : 1
    return b.hrefLength - a.hrefLength
  })

  return matches[0].path
}

/**
 * Normalizes a pathname by removing trailing slashes for comparison.
 * @param path - The path to normalize
 */
function normalizePath(path: string): string {
  return path.replace(/\/$/, '')
}

/** Local storage key for sidebar collapsed state */
const SIDEBAR_COLLAPSED_KEY = 'docs-sidebar-collapsed'

export function Sidebar() {
  const pathname = usePathname()
  const [isCollapsed, setIsCollapsed] = useState(false)

  useEffect(() => {
    const stored = localStorage.getItem(SIDEBAR_COLLAPSED_KEY)
    if (stored === 'true') setIsCollapsed(true)
  }, [])

  const toggleCollapsed = useCallback(() => {
    setIsCollapsed((prev) => {
      const next = !prev
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next))
      return next
    })
  }, [])

  const initialPath = useMemo(() => getActivePath(navigation, pathname) ?? [], [pathname])
  const [expandedPath, setExpandedPath] = useState<string[]>(initialPath)

  useEffect(() => {
    const newPath = getActivePath(navigation, pathname)
    if (newPath) {
      setExpandedPath(newPath)
    }
  }, [pathname])

  const contextValue = useMemo(() => ({ expandedPath, setExpandedPath }), [expandedPath])

  const navRef = useRef<HTMLElement>(null)
  // why: a page deep in a long package subtree has its entry far below the column's fold, so the column scrolls it into view once the subtree has opened; the reader then sees where they are without hunting for it
  useEffect(() => {
    const frame = requestAnimationFrame(() => revealActiveEntry(navRef.current))
    return () => cancelAnimationFrame(frame)
  }, [pathname])

  return (
    <div className="relative flex">
      {/* Sidebar content */}
      <div
        className={`border-r border-slate-200 pr-8 transition-all duration-300 ease-in-out dark:border-slate-700 ${isCollapsed ? 'w-0 overflow-hidden border-r-0 pr-0 opacity-0' : 'w-64 opacity-100'}`}
      >
        <SidebarContext.Provider value={contextValue}>
          {/* why: a collapsed column is clipped to nothing but its links would still take focus; inert takes them out of the tab order along with the reading order */}
          <nav
            ref={navRef}
            className="h-[calc(100vh-5rem)] w-64 shrink-0 overflow-y-auto py-10"
            aria-label="Documentation navigation"
            aria-hidden={isCollapsed}
            inert={isCollapsed}
          >
            <ul className="mr-3 space-y-2" role="list">
              {navigation.map((item) => (
                <SidebarItem key={item.title} item={item} pathname={pathname} path={[item.title]} />
              ))}
            </ul>
          </nav>
        </SidebarContext.Provider>
      </div>

      {/* Collapse/Expand toggle tab - positioned to the right of the border */}
      <button
        onClick={toggleCollapsed}
        className="sticky top-28 z-10 -ml-px flex h-16 w-5 items-center justify-center rounded-r-md border border-l-0 border-slate-200 bg-white text-slate-400 transition-all hover:bg-slate-50 hover:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
        aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        <CollapseIcon className={`h-4 w-4 transition-transform ${isCollapsed ? 'rotate-180' : ''}`} />
      </button>
    </div>
  )
}

/** Props for the inline {@link SidebarItem} renderer */
type SidebarItemProps = { item: NavItem; pathname: string; path: string[] }

function SidebarItem({ item, pathname, path }: SidebarItemProps) {
  const { expandedPath, setExpandedPath } = useSidebarContext()
  const hasChildren = item.children && item.children.length > 0
  const isActive = item.href ? normalizePath(item.href) === normalizePath(pathname) : false
  const depth = path.length - 1

  const isExpanded = expandedPath.length >= path.length && path.every((seg, i) => expandedPath[i] === seg)

  // why: a product entry holds its anchor package, which bears the same title, so only the chain of titles down to an entry tells two sections apart
  const sectionId = `sidebar-section-${path.map((title) => title.toLowerCase().replace(/\s+/g, '-')).join('--')}`

  // why: the expanded path runs down to the current page, so a branch above it is also an ancestor of something expanded; toggling by whether the branch itself is open keeps Collapse meaning collapse, where treating an ancestor specially left the press doing nothing visible
  const handleToggle = useCallback(() => {
    setExpandedPath(isExpanded ? path.slice(0, -1) : path)
  }, [isExpanded, path, setExpandedPath])

  if (hasChildren) {
    return (
      <li>
        <NavTreeBranch
          entry={item}
          depth={depth}
          active={isActive}
          expanded={isExpanded}
          onTrail={false}
          onToggle={handleToggle}
          controls={sectionId}
          surface="sidebar"
        />
        {isExpanded && (
          <ul id={sectionId} className="mt-1 space-y-1 border-l border-slate-200 pl-4 dark:border-slate-700" role="list">
            {item.children?.map((child) => (
              <SidebarItem key={child.title} item={child} pathname={pathname} path={[...path, child.title]} />
            ))}
          </ul>
        )}
      </li>
    )
  }

  return (
    <li>
      <NavTreeLeaf entry={item} active={isActive} />
    </li>
  )
}

/** Common props for sidebar icons */
type IconProps = { className?: string }

function CollapseIcon({ className }: IconProps) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
    </svg>
  )
}
