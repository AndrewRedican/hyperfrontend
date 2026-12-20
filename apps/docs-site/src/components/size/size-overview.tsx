'use client'

import type { ContentNode } from '@/lib/size/contents'
import type { CodeEntry } from '@/lib/size/entries'
import type { Compression } from '@/lib/size/metrics'
import type { SizeReportView } from '@/lib/size/report'
import type { CSSProperties } from 'react'
import { vendoredShare } from '@/lib/size/entries'
import { formatShare, formatSize } from '@/lib/size/format'
import { BUNDLED_LABELS, PUBLISHED_LABELS, sizeOf } from '@/lib/size/metrics'
import { useState } from 'react'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { Swatch } from './size-parts'

/** Props for {@link SizeOverview}. */
export interface SizeOverviewProps {
  /** The version's size analysis */
  report: SizeReportView
  /** The entry points whose bundles hold code */
  entries: readonly CodeEntry[]
  /** The tarball's contents, by what kind of bytes they are */
  contents: ContentNode
  /** How figures are compressed */
  compression: Compression
  /** Called with the subpath of an entry point picked from the bundle figure's columns */
  onPick: (subpath: string) => void
}

/**
 * The two answers a reader comes for, side by side and never added together:
 * what importing the package costs a bundle, and what installing it downloads.
 *
 * The bundle figure runs from the smallest entry point to the largest where
 * there are several. The publish figure is the tarball, with its unpacked
 * bytes split by what kind they are in one bar. Each column under the bundle
 * figure is an entry point: pointing at one names it, and pressing it opens
 * it in the list below.
 * @param props - See {@link SizeOverviewProps}.
 * @param props.report - The version's size analysis
 * @param props.entries - The entry points whose bundles hold code
 * @param props.contents - The tarball's contents
 * @param props.compression - How figures are compressed
 * @param props.onPick - Called with the subpath of a picked entry point
 * @returns The two figures.
 */
export function SizeOverview({ report, entries, contents, compression, onPick }: SizeOverviewProps) {
  const [pointed, setPointed] = useState<number | null>(null)
  const named = pointed === null ? undefined : entries[pointed]
  const sizes = entries.map((entry) => sizeOf(entry.sizes, compression))
  const [least, most] = [min(...sizes), max(...sizes)]
  const vendored = entries.map((entry) => vendoredShare(entry.composition))
  const whole = sizeOf(contents.sizes, compression)

  return (
    <div className="size-overview">
      <section className="size-stat" aria-labelledby="size-stat-bundle">
        <h2 id="size-stat-bundle" className="size-stat__label">
          Bundle size
        </h2>
        {sizes.length === 0 ? (
          <p className="size-stat__none">No entry point with an import condition</p>
        ) : (
          <>
            <p className="size-stat__figure">
              {least === most ? formatSize(most) : `${formatSize(least)} – ${formatSize(most)}`}
              <span className="size-stat__unit">{BUNDLED_LABELS[compression]}</span>
            </p>
            <p className="size-stat__detail">
              {named === undefined ? (
                sizes.length === 1 ? (
                  'One entry point, every export kept'
                ) : (
                  `Smallest to largest of ${sizes.length} entry points`
                )
              ) : (
                <>
                  <code>{named.subpath}</code>
                  {formatSize(sizes[pointed as number] as number)}
                </>
              )}
            </p>
            <div className="size-kinds">
              {sizes.length === 1 ? (
                <div className="size-kinds__bar" aria-hidden="true">
                  <span data-category="own" style={{ flexGrow: 1 - (vendored[0] as number) }} />
                  <span data-category="vendored" style={{ flexGrow: vendored[0] }} />
                </div>
              ) : (
                // why: one column an entry point, largest first, so one heavy subpath among many light ones reads as that at a glance
                // note: the list below says the same to a keyboard and a screen reader, so the columns are kept out of both
                <div className="size-strip" aria-hidden="true" onPointerLeave={() => setPointed(null)}>
                  {entries.map((entry, index) => (
                    <button
                      key={entry.subpath}
                      type="button"
                      tabIndex={-1}
                      data-pointed={pointed === index}
                      onPointerEnter={() => setPointed(index)}
                      onClick={() => onPick(entry.subpath)}
                    >
                      <span style={{ '--size-value': most === 0 ? 0 : (sizes[index] as number) / most } as CSSProperties}>
                        <span data-category="vendored" style={{ flexGrow: vendored[index] }} />
                        <span data-category="own" style={{ flexGrow: 1 - (vendored[index] as number) }} />
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <ul className="size-kinds__legend">
                <li>
                  <Swatch category="own" />
                  Package code
                  {sizes.length === 1 ? <span>{formatShare(1 - (vendored[0] as number), 1)}</span> : null}
                </li>
                {vendored.some((share) => share > 0) ? (
                  <li>
                    <Swatch category="vendored" />
                    Vendored
                    {sizes.length === 1 ? <span>{formatShare(vendored[0] as number, 1)}</span> : null}
                  </li>
                ) : null}
              </ul>
            </div>
          </>
        )}
      </section>

      <section className="size-stat" aria-labelledby="size-stat-publish">
        <h2 id="size-stat-publish" className="size-stat__label">
          Publish size
        </h2>
        <p className="size-stat__figure">
          {formatSize(report.packed)}
          <span className="size-stat__unit">packed</span>
        </p>
        <p className="size-stat__detail">{`${formatSize(report.unpacked)} unpacked in ${report.fileCount} files`}</p>

        <div className="size-kinds">
          <div className="size-kinds__bar" aria-hidden="true">
            {contents.children.map((node) => (
              <span
                key={node.id}
                data-category={node.category}
                style={{ flexGrow: whole === 0 ? 0 : sizeOf(node.sizes, compression) / whole }}
              />
            ))}
          </div>
          <ul className="size-kinds__legend" aria-label={`Unpacked bytes by kind, ${PUBLISHED_LABELS[compression]}`}>
            {contents.children.map((node) =>
              node.category === null ? null : (
                <li key={node.id}>
                  <Swatch category={node.category} />
                  {node.label}
                  <span>{formatShare(sizeOf(node.sizes, compression), whole)}</span>
                </li>
              )
            )}
          </ul>
        </div>
      </section>
    </div>
  )
}
