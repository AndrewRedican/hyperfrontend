'use client'

import type { DemoFilter } from '@/lib/demo-catalogue'
import type { DemoCapability, DemoManifestEntry } from '@/lib/demo-manifest'
import { catalogueShelves, legacyHashTarget, offeredCapabilities, readFilter, writeFilter } from '@/lib/demo-catalogue'
import { CAPABILITY_LABELS } from '@/lib/demo-manifest'
import { useEffect, useId, useState } from 'react'
import { DemoCatalogueCard, PlannedDemoCard } from './demo-catalogue-card'

/** Props for {@link DemosCatalogue}. */
export interface DemosCatalogueProps {
  /** The demo manifest, in catalogue order. */
  entries: readonly DemoManifestEntry[]
}

/** The unfiltered catalogue, which the server renders and every visit starts from. */
const EVERYTHING: DemoFilter = { query: '' }

/**
 * The demos catalogue: the featured demo, the other live demos, then what is
 * in planning, narrowed by a search box and one capability filter at a time.
 *
 * The server renders every card, so the catalogue reads complete before any
 * script runs; the filter is read from the address once mounted and written
 * back as it changes, so a narrowed catalogue can be linked. No card mounts a
 * live feature: a demo runs only on its own page.
 *
 * The catalogue is also where `/demos/#<slug>` links arrive from when every
 * demo lived in one carousel. A fragment naming a live demo forwards to that
 * demo's page, replacing the old address in history so Back does not bounce
 * the visitor forward again; a fragment naming a planned demo is answered by
 * its card's id.
 * @param props - See {@link DemosCatalogueProps}.
 * @param props.entries - The demo manifest, in catalogue order
 * @returns The catalogue.
 */
export function DemosCatalogue({ entries }: DemosCatalogueProps) {
  const [filter, setFilter] = useState<DemoFilter>(EVERYTHING)
  const [ready, setReady] = useState(false)
  const [arrivedAt, setArrivedAt] = useState('')
  const searchId = useId()

  useEffect(() => {
    const forward = legacyHashTarget(entries, window.location.hash)
    if (forward !== null) {
      window.location.replace(forward)
      return
    }
    // why: The browser forgets which element a fragment named once the router rewrites the history entry on hydration, so `:target` cannot be relied on to show the visitor the card they were sent to.
    setArrivedAt(window.location.hash.slice(1))
    setFilter(readFilter(window.location.search))
    setReady(true)
  }, [entries])

  // why: replaceState keeps a narrowed catalogue linkable without stacking a history entry per keystroke; it waits for the mount so the server's unfiltered render never overwrites the address the visitor arrived with.
  useEffect(() => {
    if (!ready) return
    const next = `${window.location.pathname}${writeFilter(filter)}${window.location.hash}`
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(null, '', next)
    }
  }, [filter, ready])

  const shelves = catalogueShelves(entries, filter)
  const found = (shelves.featured ? 1 : 0) + shelves.live.length + shelves.planned.length
  const narrowed = filter.query.trim() !== '' || filter.shows !== undefined

  const choose = (shows: DemoCapability | undefined) => setFilter((current) => ({ query: current.query, ...(shows ? { shows } : {}) }))

  return (
    <div className="flex flex-col gap-10">
      <div role="search" className="flex flex-col gap-4">
        <label htmlFor={searchId} className="sr-only">
          Search demos
        </label>
        <input
          id={searchId}
          type="search"
          value={filter.query}
          onChange={(event) => setFilter((current) => ({ ...current, query: event.target.value }))}
          placeholder="Search by framework, capability or name"
          className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary-500 focus:outline-hidden focus:ring-2 focus:ring-primary-500/40 dark:border-slate-700 dark:bg-slate-900 dark:text-white sm:max-w-md"
        />
        <div role="group" aria-label="Show demos of" className="flex flex-wrap gap-2">
          <FilterChip label="All demos" pressed={filter.shows === undefined} onPress={() => choose(undefined)} />
          {offeredCapabilities(entries).map((key) => (
            <FilterChip
              key={key}
              label={CAPABILITY_LABELS[key]}
              pressed={filter.shows === key}
              onPress={() => choose(filter.shows === key ? undefined : key)}
            />
          ))}
        </div>
        {/* note: Announced politely so a screen-reader user hears what their search left without the result list stealing focus. */}
        <p aria-live="polite" className={`text-sm text-slate-500 dark:text-slate-400 ${narrowed ? '' : 'sr-only'}`}>
          {found === 0 ? 'No demo matches.' : `${found} ${found === 1 ? 'demo matches' : 'demos match'}.`}
          {narrowed ? (
            <>
              {' '}
              <button
                type="button"
                onClick={() => setFilter(EVERYTHING)}
                className="font-medium text-primary-600 hover:text-primary-500 dark:text-primary-400"
              >
                Clear the search
              </button>
            </>
          ) : null}
        </p>
      </div>
      {shelves.featured ? <DemoCatalogueCard entry={shelves.featured} variant="featured" /> : null}
      {shelves.live.length > 0 ? (
        <Shelf title="Live demos">
          {shelves.live.map((entry) => (
            <DemoCatalogueCard key={entry.slug} entry={entry} variant="live" />
          ))}
        </Shelf>
      ) : null}
      {shelves.planned.length > 0 ? (
        <Shelf title="In planning" compact>
          {shelves.planned.map((entry) => (
            <PlannedDemoCard key={entry.slug} entry={entry} highlighted={entry.slug === arrivedAt} />
          ))}
        </Shelf>
      ) : null}
    </div>
  )
}

/** Props for {@link FilterChip}. */
interface FilterChipProps {
  /** What the chip narrows to. */
  label: string
  /** `true` while the chip's filter is applied. */
  pressed: boolean
  /** Applies or lifts the chip's filter. */
  onPress: () => void
}

/**
 * One toggle in the capability filter row.
 * @param props - See {@link FilterChipProps}.
 * @param props.label - What the chip narrows to
 * @param props.pressed - Whether its filter is applied
 * @param props.onPress - Applies or lifts its filter
 * @returns The chip.
 */
function FilterChip({ label, pressed, onPress }: FilterChipProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onPress}
      className={`rounded-full border px-3 py-1 text-sm font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500 ${
        pressed
          ? 'border-primary-600 bg-primary-600 text-white dark:border-primary-500 dark:bg-primary-500'
          : 'border-slate-300 text-slate-600 hover:border-slate-400 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:text-white'
      }`}
    >
      {label}
    </button>
  )
}

/** Props for {@link Shelf}. */
interface ShelfProps {
  /** The shelf's heading. */
  title: string
  /** `true` for a shelf of short cards, which fit more to a row. */
  compact?: boolean
  /** The cards on the shelf. */
  children: React.ReactNode
}

/**
 * A headed grid of cards.
 * @param props - See {@link ShelfProps}.
 * @param props.title - The shelf's heading
 * @param props.compact - Whether its cards are the short kind
 * @param props.children - The cards on it
 * @returns The shelf.
 */
function Shelf({ title, compact = false, children }: ShelfProps) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">{title}</h2>
      <div className={`grid sm:grid-cols-2 ${compact ? 'gap-4 lg:grid-cols-4' : 'gap-6 lg:grid-cols-3'}`}>{children}</div>
    </section>
  )
}
