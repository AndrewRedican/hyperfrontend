import type { DayNumber, Period } from '@/lib/download-analytics/calendar'
import type { Bucket, DailySeries, Horizon } from '@/lib/download-analytics/series'
import { dayLabel, formatCount } from '@/lib/download-analytics/format'
import { trailingChange, trailingTotal } from '@/lib/download-analytics/growth'
import { sumBetween } from '@/lib/download-analytics/series'
import { ChangeMark, Sparkline } from './downloads-parts'

/** Props for {@link DownloadsGlance}. */
export interface DownloadsGlanceProps {
  /** The downloads the figures are of: one package, or several summed */
  series: DailySeries
  /** The same series folded into weeks across the whole history, for the sketch */
  weeks: readonly Bucket[]
  /** The weeks {@link DownloadsGlanceProps.weeks} are of */
  periods: readonly Period[]
  /** How far npm has counted, and how far back it may still revise */
  horizon: Horizon
  /** How many packages the series sums */
  packages: number
}

/**
 * The trailing days a tile states.
 *
 * @param frontier - The last day npm has counted
 * @param days - How many days
 * @returns The span in words
 */
function trailingSpan(frontier: DayNumber, days: number): string {
  return `${dayLabel(frontier - days + 1, false)} – ${dayLabel(frontier, false)}`
}

/**
 * The three figures a reader comes for: every download counted, the last
 * thirty days, and the last seven, each with the days it covers.
 *
 * Each recent figure is set against the equal span before it, so the
 * comparison is always between the same number of days. The last seven days
 * are the ones npm still revises, and the tile says so.
 * @param props - See {@link DownloadsGlanceProps}.
 * @param props.series - The downloads the figures are of
 * @param props.weeks - The series folded into weeks
 * @param props.periods - The weeks
 * @param props.horizon - How far npm has counted
 * @param props.packages - How many packages the series sums
 * @returns The tiles.
 * @example
 * ```tsx
 * <DownloadsGlance series={sum} weeks={weeks} periods={periods} horizon={horizon} packages={24} />
 * ```
 */
export function DownloadsGlance({ series, weeks, periods, horizon, packages }: DownloadsGlanceProps) {
  const { frontier } = horizon
  const total = sumBetween(series, series.start, frontier)
  const month = trailingChange(series, frontier, 30)
  const week = trailingChange(series, frontier, 7)
  const sketch = weeks.filter((bucket) => !bucket.open).map((bucket) => (bucket.whole ? bucket.value : null))
  const sketched = periods.length > 0 && sketch.some((value) => value !== null)

  return (
    <div className="dl-glance">
      <div className="size-stat dl-stat">
        <span className="size-stat__label">All time</span>
        <span className="size-stat__figure">{formatCount(total)}</span>
        <span className="size-stat__detail">
          {packages === 1 ? 'Since' : `${packages} packages, since`} {dayLabel(series.start)}
        </span>
        {sketched ? (
          <span className="dl-stat__sketch">
            <Sparkline values={sketch} width={220} height={36} />
            <span>per week</span>
          </span>
        ) : null}
      </div>

      <div className="size-stat dl-stat">
        <span className="size-stat__label">Last 30 days</span>
        <span className="size-stat__figure">
          {formatCount(trailingTotal(series, frontier, 30))}
          <ChangeMark change={month} />
        </span>
        <span className="size-stat__detail">{trailingSpan(frontier, 30)}</span>
        <span className="dl-stat__versus">
          {month.previous === null ? 'No earlier 30 days to compare with.' : `${formatCount(month.previous)} in the 30 days before.`}
        </span>
      </div>

      <div className="size-stat dl-stat">
        <span className="size-stat__label">Last 7 days</span>
        <span className="size-stat__figure">
          {formatCount(trailingTotal(series, frontier, 7))}
          <ChangeMark change={week} />
        </span>
        <span className="size-stat__detail">{trailingSpan(frontier, 7)}</span>
        <span className="dl-stat__versus">
          {week.previous === null ? 'No earlier 7 days to compare with.' : `${formatCount(week.previous)} in the 7 days before.`} npm may
          still revise these days upward.
        </span>
      </div>
    </div>
  )
}
