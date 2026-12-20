'use client'

import type { SizeDocs } from '@/lib/size/docs'
import type { CodeEntry } from '@/lib/size/entries'
import type { Compression } from '@/lib/size/metrics'
import type { SizeFile } from '@/lib/size/report'
import { useShortList } from '@/hooks/use-short-list'
import { API_KIND_LABELS, exportDocs } from '@/lib/size/docs'
import { compositionOf, medianExportShare } from '@/lib/size/entries'
import { formatShare, formatSize } from '@/lib/size/format'
import { sizeOf } from '@/lib/size/metrics'
import Link from 'next/link'
import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { FoldToggle, ListFilter, partsOf, ShareBar } from './size-parts'

/** How many exports are listed before the fold. */
const EXPORT_LIMIT = 8

/** Props for {@link SizeExports}. */
export interface SizeExportsProps {
  /** The open entry point */
  entry: CodeEntry
  /** How figures are compressed */
  compression: Compression
  /** The report's files, by path */
  files: ReadonlyMap<string, SizeFile>
  /** The package's documentation index */
  docs: SizeDocs
}

/**
 * An entry point's exports, each bundled alone and drawn against the whole entry point.
 *
 * A bar is the share of the entry point one import keeps, so a package that
 * tree-shakes well shows short bars and one that does not shows bars that
 * all reach the end. Exports share code, which is why the bars do not add
 * up. Each name wears the kind its reference gives it and links to it there.
 * @param props - See {@link SizeExportsProps}.
 * @param props.entry - The open entry point
 * @param props.compression - How figures are compressed
 * @param props.files - The report's files, by path
 * @param props.docs - The package's documentation index
 * @returns The list.
 */
export function SizeExports({ entry, compression, files, docs }: SizeExportsProps) {
  const list = useShortList(entry.exports, { limit: EXPORT_LIMIT, textOf: (item) => item.name })
  const whole = sizeOf(entry.sizes, compression)
  const median = medianExportShare(entry)

  return (
    <div className="size-detail__block">
      <h4 className="size-detail__title">
        {`${entry.exports.length} ${entry.exports.length === 1 ? 'export' : 'exports'}`}
        <span className="size-detail__note">each bundled alone, against the whole entry point</span>
        {median === null || entry.exports.length < 3 ? null : (
          <span className="size-detail__stat">{`median ${formatShare(median, 1)}`}</span>
        )}
      </h4>

      {list.filterable ? <ListFilter value={list.query} onChange={list.setQuery} label="Filter exports" /> : null}

      <ul className="size-exports">
        {list.shown.map((item) => {
          const found = exportDocs(docs, entry.subpath, item.name)
          const size = sizeOf(item.sizes, compression)
          return (
            <li key={item.name} className="size-exports__row">
              <span className="size-kind" data-kind={found.kind ?? 'none'}>
                {found.kind === null ? '' : API_KIND_LABELS[found.kind]}
              </span>
              {found.href === null ? (
                <code className="size-exports__name">{item.name}</code>
              ) : (
                <Link href={found.href} className="size-exports__name size-link">
                  <code>{item.name}</code>
                </Link>
              )}
              <ShareBar value={whole === 0 ? 0 : min(size / whole, 1)} parts={partsOf(compositionOf(item.bundle, files))} />
              <span className="size-exports__size">{formatSize(size)}</span>
            </li>
          )
        })}
      </ul>

      {list.query !== '' && list.shown.length === 0 ? <p className="size-empty">No export matches.</p> : null}
      <FoldToggle hidden={list.hidden} open={list.open} total={entry.exports.length} noun="exports" onToggle={list.setOpen} />
    </div>
  )
}
