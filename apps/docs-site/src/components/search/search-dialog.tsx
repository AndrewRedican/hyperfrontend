'use client'

import type { SearchDocument, SearchIndex } from '@/lib/search/search-contract'
import type { SearchAnswer, SearchGroup, SearchGroupId, SearchResult } from '@/lib/search/search-engine'
import type { CSSProperties } from 'react'
import { packageAccentHue } from '@/components/package/package-accents'
import { PackageIcon } from '@/components/package/package-icon'
import { trackSearchOpen } from '@/lib/analytics-events'
import { buildGuidesHref } from '@/lib/guide-filters'
import { SEARCH_INDEX_PATH } from '@/lib/search/search-contract'
import { searchGrouped } from '@/lib/search/search-engine'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'

type IconProps = { className?: string }

const KIND_LABELS = {
  page: 'Page',
  library: 'Library',
  submodule: 'Module',
  architecture: 'Architecture',
  guide: 'Guide',
  article: 'Article',
  api: 'API',
} as const

/** The answer shown before the index has loaded. */
const EMPTY_ANSWER: SearchAnswer = { groups: [], total: 0, partial: false }

// why: The index is fetched once per page life, on first open, and shared by every subsequent search
let indexPromise: Promise<SearchDocument[]> | null = null

function loadIndex(): Promise<SearchDocument[]> {
  if (!indexPromise) {
    indexPromise = fetch(SEARCH_INDEX_PATH)
      .then((response) => {
        if (!response.ok) throw createError(`search index request failed: ${response.status}`)
        return response.json()
      })
      .then((index: SearchIndex) => {
        if (index.schemaVersion !== 1) throw createError(`unsupported search index version: ${index.schemaVersion}`)
        return index.documents
      })
      .catch((error: Error) => {
        indexPromise = null
        throw error
      })
  }
  return indexPromise
}

/**
 * The search shortcut as this visitor's keyboard labels it: Command on Apple
 * platforms, Control everywhere else. Both work on every platform; the label
 * only names the one a reader will look for.
 * @returns The shortcut's label
 */
function shortcutLabel(): string {
  return /Mac|iPhone|iPad|iPod/.test(navigator.userAgent) ? '⌘K' : 'Ctrl K'
}

/**
 * Site-wide search: a keyboard-first dialog over the build-time search index.
 *
 * Opens from the header button or Ctrl/Cmd+K, fetches the static index lazily
 * on first open, and matches deterministically (whole words, every word
 * required, no fuzziness), listing results grouped by kind of destination.
 * @returns The search trigger button and its dialog portal
 */
export function SearchControl() {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen((wasOpen) => !wasOpen)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (open) {
      trackSearchOpen()
    }
  }, [open])

  const close = useCallback(() => {
    setOpen(false)
    triggerRef.current?.focus()
  }, [])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search documentation"
        aria-keyshortcuts="Meta+K Control+K"
        className="search-trigger nav-light"
      >
        <SearchIcon className="h-4 w-4 shrink-0" />
        <span className="hidden sm:inline">Search</span>
        {/* why: the hint is a quieter tone of the control rather than a box inside a box; it names the key this visitor's keyboard has, once the platform is known */}
        <kbd className="search-trigger__keys hidden md:inline-flex">{mounted ? shortcutLabel() : '⌘K'}</kbd>
      </button>
      {mounted && open ? createPortal(<SearchDialog onClose={close} />, document.body) : null}
    </>
  )
}

interface SearchDialogProps {
  /** Closes the dialog and restores focus to the trigger */
  onClose: () => void
}

/** A row that opens one result. */
interface ResultRow {
  /** Discriminant */
  type: 'result'
  /** The result the row opens */
  result: SearchResult
}

/** A row that lists the rest of a capped group in place. */
interface MoreRow {
  /** Discriminant */
  type: 'more'
  /** The group the row expands */
  group: SearchGroup
}

/** A row that carries the query into the guide catalogue's full-text search. */
interface GuidesRow {
  /** Discriminant */
  type: 'guides'
  /** The guide catalogue, filtered by the query */
  href: string
}

/** One row of the results list. */
type SearchRow = ResultRow | MoreRow | GuidesRow

/** A row with its place in the whole list, which arrow-key selection counts by. */
interface PositionedRow {
  /** The row */
  row: SearchRow
  /** Zero-based position across every group */
  position: number
}

/** A group as the dialog lists it. */
interface ListedGroup {
  /** The group */
  group: SearchGroup
  /** Its rows */
  rows: PositionedRow[]
}

/** The whole results list. */
interface RowLayout {
  /** Each group's rows, in listing order */
  groups: ListedGroup[]
  /** The closing hand-off to the guide catalogue */
  guides: PositionedRow
  /** How many rows there are in all */
  count: number
}

/**
 * Lay the answer out as the rows the dialog lists, in order.
 *
 * @param answer - The grouped answer
 * @param query - The reader's query, carried into the guide catalogue
 * @returns Each group's rows, and the closing hand-off row with its position
 */
function layoutRows(answer: SearchAnswer, query: string): RowLayout {
  let position = 0
  const groups = answer.groups.map((group): ListedGroup => {
    const rows: PositionedRow[] = group.results.map((result) => ({ row: { type: 'result', result }, position: position++ }))
    if (group.results.length < group.total) rows.push({ row: { type: 'more', group }, position: position++ })
    return { group, rows }
  })
  const guides: PositionedRow = { row: { type: 'guides', href: buildGuidesHref({ query }) }, position: position++ }
  return { groups, guides, count: position }
}

function SearchDialog({ onClose }: SearchDialogProps) {
  const [documents, setDocuments] = useState<SearchDocument[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<SearchGroupId[]>([])
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    loadIndex()
      .then((docs) => {
        if (!cancelled) setDocuments(docs)
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    inputRef.current?.focus()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [])

  const answer = useMemo(() => (documents ? searchGrouped(documents, query, { expanded }) : EMPTY_ANSWER), [documents, query, expanded])
  const layout = useMemo(() => layoutRows(answer, query), [answer, query])
  const hasResults = answer.total > 0
  const rowCount = hasResults ? layout.count : 0

  useEffect(() => {
    setSelected(0)
    setExpanded([])
  }, [query])

  useEffect(() => {
    document.getElementById(`search-result-${selected}`)?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const rowAt = (position: number): SearchRow | undefined => {
    if (position === layout.guides.position) return layout.guides.row
    for (const group of layout.groups) {
      const found = group.rows.find((entry) => entry.position === position)
      if (found) return found.row
    }
    return undefined
  }

  const activate = (row: SearchRow) => {
    if (row.type === 'more') {
      // why: The expanded group's next result takes the place of the row that asked for it, so the selection stays where the reader is
      setExpanded((current) => [...current, row.group.id])
      return
    }
    // why: Assigning location handles both route and same-page hash destinations without router juggling
    window.location.assign(row.type === 'result' ? row.result.href : row.href)
    onClose()
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      setSelected((current) => (rowCount === 0 ? 0 : (current + 1) % rowCount))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setSelected((current) => (rowCount === 0 ? 0 : (current - 1 + rowCount) % rowCount))
    } else if (event.key === 'Enter') {
      const target = hasResults ? rowAt(selected) : undefined
      if (target) {
        event.preventDefault()
        activate(target)
      }
    } else if (event.key === 'Tab') {
      trapFocus(event)
    }
  }

  /**
   * Keeps Tab inside the dialog by cycling the real focusable descendants,
   * so every result link and the failure fallback stay keyboard reachable.
   * @param event - The keyboard event carrying the Tab press
   */
  function trapFocus(event: React.KeyboardEvent) {
    // why: Result links are reached with the arrow keys, not Tab (they carry tabIndex -1), so the trap must cycle only the genuinely tabbable stops
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'a[href]:not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"]), input'
    )
    if (!focusable || focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement
    if (event.shiftKey && active === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const trimmed = query.trim()
  const status = loadFailed
    ? 'Search is unavailable'
    : trimmed === '' || documents === null
      ? ''
      : hasResults
        ? `${answer.total} ${answer.total === 1 ? 'result' : 'results'}${answer.partial ? ' containing all but one of your words' : ''}`
        : 'No results'

  const renderRow = ({ row, position }: PositionedRow) => {
    const isSelected = position === selected
    const rowClass = `flex min-h-[44px] w-full items-center gap-3 px-4 py-2 text-left ${isSelected ? 'bg-primary-50 dark:bg-primary-950/40' : ''}`
    const common = {
      role: 'option' as const,
      'aria-selected': isSelected,
      id: `search-result-${position}`,
      onMouseEnter: () => setSelected(position),
    }
    if (row.type === 'more') {
      return (
        <div key={`more-${row.group.id}`} {...common}>
          <button
            type="button"
            tabIndex={-1}
            onClick={() => activate(row)}
            className={`${rowClass} text-xs font-medium text-primary-700 dark:text-primary-300`}
          >
            <span className="hidden w-20 shrink-0 sm:block" aria-hidden="true" />
            <span className="w-4 shrink-0" aria-hidden="true" />
            Show all {row.group.total} in {row.group.label}
          </button>
        </div>
      )
    }
    if (row.type === 'guides') {
      return (
        <div key="guides" {...common}>
          <Link href={row.href} tabIndex={-1} onClick={onClose} className={`${rowClass} text-xs text-slate-600 dark:text-slate-300`}>
            <span className="hidden w-20 shrink-0 sm:block" aria-hidden="true" />
            <span className="w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate">
              Search the full text of every guide for <span className="font-medium text-slate-900 dark:text-white">“{trimmed}”</span>
            </span>
          </Link>
        </div>
      )
    }
    const { result } = row
    const showMark = result.group === 'packages' && result.package
    return (
      <div key={result.href} {...common}>
        <Link href={result.href} tabIndex={-1} onClick={onClose} className={rowClass}>
          {/* why: on a narrow screen the group heading already names the kind, and the column would take a fifth of the row from the title */}
          <span className="hidden w-20 shrink-0 text-right text-[11px] font-medium uppercase tracking-wide text-slate-400 sm:block dark:text-slate-500">
            {KIND_LABELS[result.kind]}
          </span>
          {/* why: the slot is kept on every row so titles align whether or not the row carries a mark */}
          <span
            className="w-4 shrink-0 text-[hsl(var(--search-mark-hue)_62%_44%)] dark:text-[hsl(var(--search-mark-hue)_72%_66%)]"
            style={showMark ? ({ '--search-mark-hue': packageAccentHue(result.package as string) } as CSSProperties) : undefined}
          >
            {showMark ? <PackageIcon packageName={result.package as string} className="h-4 w-4" /> : null}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-slate-900 dark:text-white">{result.title}</span>
            {result.context ? <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{result.context}</span> : null}
          </span>
        </Link>
      </div>
    )
  }

  return (
    <div
      ref={backdropRef}
      onMouseDown={(event) => {
        if (event.target === backdropRef.current) onClose()
      }}
      className="fixed inset-0 z-160 flex items-start justify-center bg-slate-900/50 p-4 pt-[12vh] backdrop-blur-xs sm:pt-[18vh]"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search documentation"
        className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 dark:border-slate-700">
          <SearchIcon className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={hasResults}
            aria-controls="search-results"
            aria-activedescendant={hasResults ? `search-result-${selected}` : undefined}
            aria-label="Search documentation"
            placeholder="Search packages, guides, APIs, articles…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            className="w-full bg-transparent py-3.5 text-sm text-slate-900 placeholder-slate-400 outline-hidden dark:text-white dark:placeholder-slate-500"
          />
        </div>

        <p className="sr-only" role="status" aria-live="polite">
          {status}
        </p>

        <div id="search-results" role="listbox" aria-label="Search results" className="max-h-[55vh] overflow-y-auto overscroll-contain">
          {loadFailed ? (
            <p className="px-4 py-6 text-sm text-slate-500 dark:text-slate-400">
              Search is unavailable right now. Try the{' '}
              <Link href="/docs" className="text-primary-600 hover:underline dark:text-primary-400" onClick={onClose}>
                docs sidebar
              </Link>{' '}
              instead.
            </p>
          ) : trimmed === '' ? (
            <p className="px-4 py-6 text-sm text-slate-500 dark:text-slate-400">
              Search packages, guides, API symbols and articles by name, keyword or heading.
            </p>
          ) : documents === null ? (
            <p className="px-4 py-6 text-sm text-slate-500 dark:text-slate-400">Loading the index…</p>
          ) : !hasResults ? (
            <div className="space-y-2 px-4 py-6 text-sm text-slate-500 dark:text-slate-400">
              <p>
                Nothing is named <span className="font-medium text-slate-900 dark:text-white">“{trimmed}”</span>. Search matches the names,
                keywords and headings of packages, guides, API symbols and articles.
              </p>
              <p>
                <Link
                  href={buildGuidesHref({ query })}
                  onClick={onClose}
                  className="text-primary-600 hover:underline dark:text-primary-400"
                >
                  Search the full text of every guide
                </Link>{' '}
                or{' '}
                <Link href="/docs/libraries" onClick={onClose} className="text-primary-600 hover:underline dark:text-primary-400">
                  browse the libraries
                </Link>
                .
              </p>
            </div>
          ) : (
            <div className="py-1">
              {answer.partial ? (
                <p className="px-4 pb-1 pt-2 text-xs text-slate-500 dark:text-slate-400">
                  No result contains every word. These contain all but one.
                </p>
              ) : null}
              {layout.groups.map(({ group, rows }) => (
                <div key={group.id} role="group" aria-labelledby={`search-group-${group.id}`} className="pb-1">
                  <div
                    id={`search-group-${group.id}`}
                    role="presentation"
                    className="flex items-baseline justify-between px-4 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
                  >
                    <span>{group.label}</span>
                    <span className="font-normal normal-case tracking-normal text-slate-400 dark:text-slate-500">{group.total}</span>
                  </div>
                  {rows.map(renderRow)}
                </div>
              ))}
              <div className="border-t border-slate-100 pt-1 dark:border-slate-800">{renderRow(layout.guides)}</div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2 text-[11px] text-slate-400 dark:border-slate-700 dark:text-slate-500">
          <span>↑↓ navigate · Enter open · Esc close</span>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            onKeyDown={(event) => {
              if (event.key === 'Tab') {
                event.preventDefault()
                inputRef.current?.focus()
              } else if (event.key === 'Escape') {
                event.preventDefault()
                onClose()
              }
            }}
            className="rounded-sm px-2 py-1 hover:text-slate-600 dark:hover:text-slate-300"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}

function SearchIcon({ className }: IconProps) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 0113 0z" />
    </svg>
  )
}
