import type { FormatRow } from '@/lib/size/formats'
import type { Compression, Sizes } from '@/lib/size/metrics'
import type { CSSProperties } from 'react'
import { formatSize } from '@/lib/size/format'
import { BUNDLED_LABELS, PUBLISHED_LABELS, sizeOf, sumSizes } from '@/lib/size/metrics'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** Props for {@link SizeFormats}. */
export interface SizeFormatsProps {
  /** Every format the tarball holds a file of */
  rows: readonly FormatRow[]
  /** How figures are compressed */
  compression: Compression
}

/** Props for {@link Measure}. */
interface MeasureProps {
  /** The figures, or null for a row with none */
  sizes: Sizes | null
  /** How figures are compressed */
  compression: Compression
  /** The largest figure of the table, which every bar is drawn against */
  scale: number
  /** Which of the two measures the cell holds */
  measure: 'published' | 'minified'
}

/**
 * One cell of the comparison: a bar on the table's one scale, and the figure it draws.
 * @param props - See {@link MeasureProps}.
 * @param props.sizes - The figures
 * @param props.compression - How figures are compressed
 * @param props.scale - The largest figure of the table
 * @param props.measure - Which of the two measures the cell holds
 * @returns The cell.
 */
function Measure({ sizes, compression, scale, measure }: MeasureProps) {
  const label = measure === 'published' ? PUBLISHED_LABELS[compression] : BUNDLED_LABELS[compression]
  if (sizes === null) return <td className="size-formats__cell" data-measure={measure} data-empty="true" />
  const size = sizeOf(sizes, compression)
  return (
    <td className="size-formats__cell" data-measure={measure}>
      <span className="size-formats__measure">
        <span className="size-formats__unit">{label}</span>
        <span className="size-formats__bar" aria-hidden="true">
          <span style={{ '--size-value': scale === 0 ? 0 : size / scale } as CSSProperties} />
        </span>
        <span className="size-formats__figure">{formatSize(size)}</span>
      </span>
    </td>
  )
}

/**
 * The formats a package is published in, compared on one scale.
 *
 * Two measures sit side by side for each format: its files as the tarball
 * holds them, and the same code minified. Every bar in the table is drawn
 * against the same largest figure, so a row is compared across its two
 * measures and down the column at once. JavaScript is grouped apart from the
 * files that travel with it, which have no minified measure, and the rows add
 * up to the unpacked size.
 * @param props - See {@link SizeFormatsProps}.
 * @param props.rows - Every format the tarball holds a file of
 * @param props.compression - How figures are compressed
 * @returns The comparison.
 */
export function SizeFormats({ rows, compression }: SizeFormatsProps) {
  const scale = rows.reduce(
    (most, row) => max(most, sizeOf(row.published, compression), row.minified === null ? 0 : sizeOf(row.minified, compression)),
    0
  )
  const groups = [
    { key: 'code', label: 'JavaScript', rows: rows.filter((row) => row.group === 'code') },
    { key: 'other', label: 'Other files', rows: rows.filter((row) => row.group === 'other') },
  ].filter((group) => group.rows.length > 0)

  return (
    <table className="size-formats">
      <thead>
        <tr>
          <th scope="col">Format</th>
          <th scope="col" className="size-formats__files">
            Files
          </th>
          <th scope="col" data-measure="published">
            Published
            <span>{PUBLISHED_LABELS[compression]}</span>
          </th>
          <th scope="col" data-measure="minified">
            Minified
            <span>{BUNDLED_LABELS[compression]}</span>
          </th>
        </tr>
      </thead>
      {groups.map((group) => (
        <tbody key={group.key}>
          <tr className="size-formats__group">
            <th scope="rowgroup" colSpan={4}>
              {group.label}
            </th>
          </tr>
          {group.rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              <td className="size-formats__files">
                {row.files}
                <span>{row.files === 1 ? ' file' : ' files'}</span>
              </td>
              <Measure sizes={row.published} compression={compression} scale={scale} measure="published" />
              <Measure sizes={row.minified} compression={compression} scale={scale} measure="minified" />
            </tr>
          ))}
        </tbody>
      ))}
      <tfoot>
        <tr>
          <th scope="row">Total</th>
          <td className="size-formats__files">
            {rows.reduce((total, row) => total + row.files, 0)}
            <span> files</span>
          </td>
          <td className="size-formats__cell" data-measure="published">
            <span className="size-formats__measure">
              <span className="size-formats__unit">{PUBLISHED_LABELS[compression]}</span>
              <span className="size-formats__bar" aria-hidden="true" />
              <span className="size-formats__figure">{formatSize(sizeOf(sumSizes(rows.map((row) => row.published)), compression))}</span>
            </span>
          </td>
          <td className="size-formats__cell" data-measure="minified" data-empty="true" />
        </tr>
      </tfoot>
    </table>
  )
}
