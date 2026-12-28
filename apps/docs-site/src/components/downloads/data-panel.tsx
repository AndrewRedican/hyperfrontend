'use client'

import type { Granularity, Period } from '@/lib/download-analytics/calendar'
import type { DrawnSeries } from '@/lib/download-analytics/model'
import type { Measure } from '@/lib/download-analytics/view'
import type { ReactNode } from 'react'
import { FoldToggle } from '@/components/size/size-parts'
import { dayOf } from '@/lib/download-analytics/calendar'
import { GRANULARITY_LABELS, periodLabel } from '@/lib/download-analytics/format'
import { useState } from 'react'
import { setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { createObjectURL, revokeObjectURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { Figure } from './downloads-parts'

/** How many periods the table shows before the rest are folded away. */
const FOLD = 12

/** How long a prepared file keeps its address before it is released. */
const FILE_LIFETIME_MS = 60_000

/** Props for {@link DataPanel}. */
export interface DataPanelProps {
  /** The series drawn */
  series: readonly DrawnSeries[]
  /** Every period of the history at the granularity drawn */
  periods: readonly Period[]
  /** The first period in view */
  first: number
  /** One past the last period in view */
  end: number
  /** How days are folded */
  granularity: Granularity
  /** Per period or cumulative */
  measure: Measure
  /** What follows the table: where the figures come from */
  children?: ReactNode
}

/**
 * What a period's row says about how far it has been counted.
 *
 * @param series - The series drawn
 * @param index - The period
 * @returns The words, or an empty string for a period counted whole and settled
 */
function stateOf(series: readonly DrawnSeries[], index: number): string {
  const buckets = series.map((entry) => entry.buckets[index]).filter((bucket) => bucket !== undefined && bucket.value !== null)
  if (buckets.some((bucket) => bucket.open)) return 'in progress'
  if (buckets.some((bucket) => !bucket.whole)) return 'partial'
  return buckets.some((bucket) => bucket.provisional) ? 'may be revised' : ''
}

/**
 * The periods in view as comma-separated values, one row a period, oldest first.
 *
 * @param props - What the table shows
 * @param props.series - The series drawn
 * @param props.periods - Every period of the history at the granularity drawn
 * @param props.first - The first period in view
 * @param props.end - One past the last period in view
 * @param props.measure - Per period or cumulative
 * @returns The file's text
 */
function toCsv({ series, periods, first, end, measure }: DataPanelProps): string {
  const quote = (text: string): string => (/[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)
  const lines = [['from', 'to', ...series.map((entry) => entry.label), 'state'].map(quote).join(',')]
  for (let index = first; index < end; index += 1) {
    const values = series.map((entry) => (measure === 'cumulative' ? entry.cumulative[index] : entry.buckets[index]?.value) ?? '')
    lines.push([dayOf(periods[index].start), dayOf(periods[index].end), ...values, quote(stateOf(series, index))].join(','))
  }
  return `${lines.join('\n')}\n`
}

/**
 * The periods in view, newest first.
 *
 * @param first - The first period in view
 * @param end - One past the last period in view
 * @returns Each period's index, counting down from the last in view
 */
function newestFirst(first: number, end: number): number[] {
  const indexes: number[] = []
  for (let index = end - 1; index >= first; index -= 1) indexes.push(index)
  return indexes
}

/**
 * The chart's figures as a table: every period in view, newest first, and the same rows as a file.
 *
 * A period that is still being counted, was observed in part, or may still
 * be revised by npm says so in its own column, so a row taken out of the page
 * carries its qualification with it.
 * @param props - See {@link DataPanelProps}.
 * @returns The table, the file control, and what follows.
 * @example
 * ```tsx
 * <DataPanel series={drawn} periods={periods} first={first} end={end} granularity="week" measure="period" />
 * ```
 */
export function DataPanel(props: DataPanelProps) {
  const { series, periods, first, end, granularity, measure, children } = props
  const [open, setOpen] = useState(false)
  const indexes = newestFirst(first, end)
  const shown = open ? indexes : indexes.slice(0, FOLD)

  const save = (): void => {
    const url = createObjectURL(new Blob([toCsv(props)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `hyperfrontend-downloads-${granularity}-${dayOf(periods[first]?.start ?? 0)}-${dayOf(periods[end - 1]?.end ?? 0)}.csv`
    link.click()
    setTimeout(() => revokeObjectURL(url), FILE_LIFETIME_MS)
  }

  return (
    <div className="dl-data">
      <div className="dl-data__scroll">
        <table className="dl-table dl-data__table">
          <caption className="dl-sr">
            {measure === 'cumulative' ? 'Running total at the end of each' : 'Downloads in each'} {granularity} in view
          </caption>
          <thead>
            <tr>
              <th scope="col">{GRANULARITY_LABELS[granularity]}</th>
              {series.map((entry) => (
                <th key={entry.key} scope="col" className="dl-table__num">
                  {entry.label}
                </th>
              ))}
              <th scope="col">
                <span className="dl-sr">State</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((index) => (
              <tr key={index}>
                <th scope="row">{periodLabel(periods[index], granularity)}</th>
                {series.map((entry) => (
                  <td key={entry.key} className="dl-table__num">
                    <Figure value={(measure === 'cumulative' ? entry.cumulative[index] : entry.buckets[index]?.value) ?? null} />
                  </td>
                ))}
                <td className="dl-data__state">{stateOf(series, index)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="dl-data__foot">
        <FoldToggle hidden={indexes.length - shown.length} open={open} total={indexes.length} noun={`${granularity}s`} onToggle={setOpen} />
        <button type="button" className="size-fold dl-data__save" onClick={save} disabled={indexes.length === 0}>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M8 2.5v8m0 0L5 7.5m3 3 3-3M3 13.5h10" />
          </svg>
          Download as CSV
        </button>
      </div>
      {children}
    </div>
  )
}
