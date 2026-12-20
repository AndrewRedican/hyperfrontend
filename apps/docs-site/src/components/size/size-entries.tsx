'use client'

import type { SizeDocs } from '@/lib/size/docs'
import type { CodeEntry, EntryView } from '@/lib/size/entries'
import type { Compression } from '@/lib/size/metrics'
import type { SizeFile } from '@/lib/size/report'
import { useShortList } from '@/hooks/use-short-list'
import { formatSize } from '@/lib/size/format'
import { sizeOf } from '@/lib/size/metrics'
import { useId } from 'react'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { SizeEntryDetail } from './size-entry-detail'
import { Chevron, FoldToggle, ListFilter, partsOf, ShareBar } from './size-parts'

/** How many entry points are listed before the fold. */
const ENTRY_LIMIT = 10

/**
 * The id of an entry point's row, by which the page brings it into view.
 * @param subpath - The entry point's subpath
 * @returns The id its row carries
 */
export function entryRowId(subpath: string): string {
  return `size-entry-${subpath}`
}

/** Props for {@link SizeEntries}. */
export interface SizeEntriesProps {
  /** The entry points whose bundles hold code, largest first */
  entries: readonly CodeEntry[]
  /** The entry points that bundle to nothing: no `import` condition, or declarations alone */
  bare: readonly EntryView[]
  /** How figures are compressed */
  compression: Compression
  /** The subpath of the open entry point, or null */
  open: string | null
  /** Called with the subpath to open, or null to close the open one */
  onOpen: (subpath: string | null) => void
  /** The report's files, by path */
  files: ReadonlyMap<string, SizeFile>
  /** The package's documentation index */
  docs: SizeDocs
}

/**
 * Every entry point as a ranked bar, each opening to what its bundle is made of.
 *
 * The bars share one linear scale, so a subpath a tenth the size of the
 * largest is a tenth as long, and each is split into the package's own code
 * and the copies of other packages it carries. One entry point is open at a
 * time; the rest stay a line each.
 * @param props - See {@link SizeEntriesProps}.
 * @param props.entries - The entry points whose bundles hold code
 * @param props.bare - The entry points that bundle to nothing
 * @param props.compression - How figures are compressed
 * @param props.open - The subpath of the open entry point
 * @param props.onOpen - Called with the subpath to open, or null
 * @param props.files - The report's files, by path
 * @param props.docs - The package's documentation index
 * @returns The list.
 */
export function SizeEntries({ entries, bare, compression, open, onOpen, files, docs }: SizeEntriesProps) {
  const baseId = useId()
  const list = useShortList(entries, { limit: ENTRY_LIMIT, textOf: (entry) => entry.subpath, keep: (entry) => entry.subpath === open })
  const largest = entries.reduce((most, entry) => max(most, sizeOf(entry.sizes, compression)), 0)

  return (
    <div className="size-entries">
      {list.filterable ? <ListFilter value={list.query} onChange={list.setQuery} label="Filter entry points" /> : null}

      <ul className="size-entries__list">
        {list.shown.map((entry) => {
          const isOpen = entry.subpath === open
          const size = sizeOf(entry.sizes, compression)
          const panelId = `${baseId}-${entry.subpath}`
          return (
            <li key={entry.subpath} id={entryRowId(entry.subpath)} className="size-entry" data-open={isOpen}>
              <button
                type="button"
                className="size-entry__summary"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => onOpen(isOpen ? null : entry.subpath)}
              >
                <Chevron />
                <span className="size-entry__name">
                  {entry.subpath}
                  {entry.subpath === '.' ? <span className="size-entry__root">root</span> : null}
                </span>
                <span className="size-entry__count">{`${entry.exports.length} ${entry.exports.length === 1 ? 'export' : 'exports'}`}</span>
                <ShareBar value={largest === 0 ? 0 : size / largest} parts={partsOf(entry.composition)} />
                <span className="size-entry__size">{formatSize(size)}</span>
              </button>
              {isOpen ? (
                <div id={panelId} className="size-entry__panel" role="region" aria-label={`${entry.specifier} bundle`}>
                  <SizeEntryDetail entry={entry} compression={compression} files={files} docs={docs} />
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>

      {list.query !== '' && list.shown.length === 0 ? <p className="size-empty">No entry point matches.</p> : null}
      <FoldToggle hidden={list.hidden} open={list.open} total={entries.length} noun="entry points" onToggle={list.setOpen} />

      {bare.length > 0 ? (
        <p className="size-entries__bare">
          <span>No runtime code</span>
          {bare.map((entry) => (
            <code key={entry.subpath}>{entry.subpath}</code>
          ))}
        </p>
      ) : null}
    </div>
  )
}
