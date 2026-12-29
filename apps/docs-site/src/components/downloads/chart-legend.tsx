'use client'

import type { DrawnSeries } from '@/lib/download-analytics/model'
import { formatCount } from '@/lib/download-analytics/format'
import { seriesClass } from './time-chart-marks'

/** Props for {@link ChartLegend}. */
export interface ChartLegendProps {
  /** The series that hold a colour, in the order chosen */
  series: readonly DrawnSeries[]
  /** How many more series are drawn without one */
  rest: number
  /** Each series' figure for the days in view, by key */
  figures: ReadonlyMap<string, number>
  /** The key of the series pinned, or null */
  pinned: string | null
  /** Called with the key to pin, or null to let go */
  onPin: (key: string | null) => void
  /** Called with the key pointed at, or null */
  onPoint: (key: string | null) => void
}

/**
 * The chart's key, which is also how one series is lifted out of the rest.
 *
 * Pointing at a name dims every other line for as long as the pointer stays.
 * Pressing it holds that, and scales the chart to the one series so a small
 * package beside a large one can be read; pressing again lets go. Which
 * packages are drawn at all is the package control's business, not the key's.
 *
 * The palette has eight colours and is never stretched: packages chosen past
 * the eighth are drawn in one quiet grey and counted here in a line.
 * @param props - See {@link ChartLegendProps}.
 * @param props.series - The series that hold a colour
 * @param props.rest - How many more series are drawn without one
 * @param props.figures - Each series' figure for the days in view
 * @param props.pinned - The key of the series pinned
 * @param props.onPin - Called with the key to pin
 * @param props.onPoint - Called with the key pointed at
 * @returns The key.
 * @example
 * ```tsx
 * <ChartLegend series={drawn} rest={0} figures={figures} pinned={pinned} onPin={setPinned} onPoint={setPointed} />
 * ```
 */
export function ChartLegend({ series, rest, figures, pinned, onPin, onPoint }: ChartLegendProps) {
  return (
    <ul className="dl-legend" aria-label="Series">
      {series.map((entry) => (
        <li key={entry.key}>
          <button
            type="button"
            className="dl-legend__item"
            aria-pressed={pinned === entry.key}
            title={pinned === entry.key ? 'Show every series again' : `Show ${entry.label} on its own scale`}
            onClick={() => onPin(pinned === entry.key ? null : entry.key)}
            onPointerEnter={() => onPoint(entry.key)}
            onPointerLeave={() => onPoint(null)}
            onFocus={() => onPoint(entry.key)}
            onBlur={() => onPoint(null)}
          >
            <span className={`dl-key ${seriesClass(entry.slot)}`} aria-hidden="true" />
            <span className="dl-legend__name">{entry.label}</span>
            <span className="dl-legend__figure">{formatCount(figures.get(entry.key) ?? 0)}</span>
          </button>
        </li>
      ))}
      {rest === 0 ? null : (
        <li className="dl-legend__rest">
          <span className="dl-key dl-key--rest" aria-hidden="true" />
          {rest} more in grey, named as you point at the chart
        </li>
      )}
    </ul>
  )
}
