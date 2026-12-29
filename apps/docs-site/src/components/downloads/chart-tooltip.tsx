import type { Granularity } from '@/lib/download-analytics/calendar'
import type { DrawnSeries } from '@/lib/download-analytics/model'
import type { Release } from '@/lib/download-analytics/releases'
import type { Bucket } from '@/lib/download-analytics/series'
import type { Measure } from '@/lib/download-analytics/view'
import { periodDays } from '@/lib/download-analytics/calendar'
import {
  changeDirection,
  changeLabel,
  dayLabel,
  formatCount,
  formatMean,
  GRANULARITY_NOUNS,
  periodLabel,
  shortName,
} from '@/lib/download-analytics/format'
import { compare } from '@/lib/download-analytics/growth'
import { seriesClass } from './time-chart-marks'

/** How many series a readout lists before it folds the rest into a count. */
const MAX_ROWS = 8

/** Props for {@link ChartTooltip}. */
export interface ChartTooltipProps {
  /** The series drawn */
  series: readonly DrawnSeries[]
  /** The index of the period read out */
  index: number
  /** How days are folded */
  granularity: Granularity
  /** Per period or cumulative */
  measure: Measure
  /** Whether the trailing average is drawn */
  average: boolean
  /** The releases published in the period */
  releases: readonly Release[]
  /** Where the readout sits along the chart, in pixels from its left */
  x: number
  /** The chart's whole width, which the readout is kept inside */
  width: number
  /** What is on record as our own fetches in the period, null where no record exists; absent says nothing */
  own?: number | null
}

/** One series' line of the readout: a series that has a figure for the period. */
interface ReadoutRow {
  /** The series the line is for */
  entry: DrawnSeries
  /** The series' bucket for the period */
  bucket: Bucket
  /** The figure read out: the period's own, or the running total at its end */
  value: number
}

/**
 * Why a period's figure is not the period's whole, in a few words.
 *
 * @param bucket - The period's bucket for the first series drawn
 * @param granularity - How days are folded
 * @returns The note, or null for a period observed whole
 */
function partialNote(bucket: Bucket, granularity: Granularity): string | null {
  if (bucket.whole || bucket.value === null) return null
  const days = `${bucket.observed} of ${periodDays(bucket.period)} days`
  if (bucket.open) return `${GRANULARITY_NOUNS[granularity]} in progress · ${days}`
  if (bucket.leading) return `first published during this ${GRANULARITY_NOUNS[granularity]} · ${days}`
  return `partly observed · ${days}`
}

/**
 * The readout that follows the pointer: the period it is over, and every series' figure for it.
 *
 * Values lead and names follow, since a reader pointing at a week already
 * knows which series they are looking at and wants the number. A period not
 * observed whole says so and says how much of it was, a single series is set
 * against the period before it, and the versions published in the period are
 * named under the figures.
 * @param props - See {@link ChartTooltipProps}.
 * @param props.series - The series drawn
 * @param props.index - The index of the period read out
 * @param props.granularity - How days are folded
 * @param props.measure - Per period or cumulative
 * @param props.average - Whether the trailing average is drawn
 * @param props.releases - The releases published in the period
 * @param props.x - Where the readout sits along the chart
 * @param props.width - The chart's whole width
 * @param props.own - What is on record as our own fetches in the period
 * @returns The readout, or nothing where no series has a figure for the period.
 */
export function ChartTooltip({ series, index, granularity, measure, average, releases, x, width, own }: ChartTooltipProps) {
  const rows = series
    .map((entry) => ({
      entry,
      bucket: entry.buckets[index],
      value: measure === 'cumulative' ? entry.cumulative[index] : entry.buckets[index]?.value,
    }))
    .filter((row): row is ReadoutRow => row.bucket !== undefined && row.value !== null && row.value !== undefined)
    .sort((a, b) => b.value - a.value)
  const lead = rows[0]
  if (lead === undefined) return null

  const only = series.length === 1 ? lead : null
  const note = measure === 'period' ? partialNote(lead.bucket, granularity) : null
  const change =
    only !== null && measure === 'period' ? compare(only.bucket.whole ? only.value : null, wholeValue(only.entry.buckets[index - 1])) : null
  const mean = only !== null && average && measure === 'period' ? only.entry.mean[index] : null
  const side = x > width / 2 ? 'left' : 'right'

  return (
    <div className="dl-tip" data-side={side} style={side === 'right' ? { left: x + 12 } : { right: width - x + 12 }} role="status">
      <p className="dl-tip__when">{periodLabel(lead.bucket.period, granularity)}</p>
      {note === null ? null : <p className="dl-tip__note">{note}</p>}
      {measure === 'period' && lead.bucket.whole && lead.bucket.provisional ? (
        <p className="dl-tip__note">npm may still revise these days</p>
      ) : null}
      <ul className="dl-tip__rows">
        {rows.slice(0, MAX_ROWS).map((row) => (
          <li key={row.entry.key} className={seriesClass(row.entry.slot)}>
            <span className="dl-key" aria-hidden="true" />
            <strong>{formatCount(row.value)}</strong>
            <span>{series.length === 1 ? (measure === 'cumulative' ? 'downloads to date' : 'downloads') : shortName(row.entry.label)}</span>
          </li>
        ))}
      </ul>
      {own === undefined ? null : (
        <p className="dl-tip__own">
          <span className="dl-own__swatch" data-kind="inferred" aria-hidden="true" />
          {own === null ? 'before our records begin' : `${formatCount(own)} on record as our own`}
        </p>
      )}
      {rows.length > MAX_ROWS ? <p className="dl-tip__more">{`and ${rows.length - MAX_ROWS} more, all in the table below`}</p> : null}
      {change !== null && change.previous !== null && change.current !== null ? (
        <p className="dl-tip__change" data-direction={changeDirection(change)}>
          {`${changeLabel(change)} on the ${GRANULARITY_NOUNS[granularity]} before`}
        </p>
      ) : null}
      {mean === null || mean === undefined ? null : <p className="dl-tip__more">{`${formatMean(mean)} trailing average`}</p>}
      {releases.length === 0 ? null : (
        <p className="dl-tip__releases">
          <span className="dl-release-glyph" aria-hidden="true" />
          {releases.length === 1
            ? `${shortName(releases[0].package)} ${releases[0].version} published ${dayLabel(releases[0].day, false)}`
            : `${releases.length} versions published`}
        </p>
      )}
    </div>
  )
}

/**
 * A bucket's value as a comparison may use it.
 *
 * @param bucket - The bucket, or nothing
 * @returns Its value where the whole period was observed, or null
 */
function wholeValue(bucket: Bucket | undefined): number | null {
  return bucket !== undefined && bucket.whole ? bucket.value : null
}
