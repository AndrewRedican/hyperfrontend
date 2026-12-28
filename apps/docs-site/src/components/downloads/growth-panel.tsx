import type { Granularity, Period } from '@/lib/download-analytics/calendar'
import type { Change, LatestChange } from '@/lib/download-analytics/growth'
import type { Bucket, DailySeries, Horizon } from '@/lib/download-analytics/series'
import { periodDays, periodsBetween } from '@/lib/download-analytics/calendar'
import {
  basisWords,
  formatCount,
  formatMean,
  GRANULARITY_NOUNS,
  OVER_LABELS,
  periodLabel,
  shortPeriodLabel,
} from '@/lib/download-analytics/format'
import { latestChange, periodOverPeriod } from '@/lib/download-analytics/growth'
import { MEAN_WINDOWS } from '@/lib/download-analytics/model'
import { bucketize, rollingMean } from '@/lib/download-analytics/series'
import { viewBounds } from '@/lib/download-analytics/view'
import { abs, max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { ChangeMark } from './downloads-parts'

/** The folds growth is stated over, shortest first. */
const FOLDS: readonly Exclude<Granularity, 'day'>[] = ['week', 'month', 'quarter']

/** How many of the most recent changes the strip beside a row draws. */
const STRIP_LENGTH = 12

/** The strip's box, in pixels. */
const STRIP = { width: 132, height: 32, gap: 2 }

/** Props for {@link GrowthPanel}. */
export interface GrowthPanelProps {
  /** The downloads growth is stated of: one package, or several summed */
  series: DailySeries
  /** How far npm has counted, and how far back it may still revise */
  horizon: Horizon
}

/** One fold's growth, worked out. */
interface FoldGrowth {
  /** The fold */
  granularity: Exclude<Granularity, 'day'>
  /** Every period of the history */
  periods: readonly Period[]
  /** The series folded into them */
  buckets: readonly Bucket[]
  /** The latest pair of whole periods, or null when there is none yet */
  latest: LatestChange | null
  /** Every period's change from the one before */
  changes: readonly Change[]
  /** The mean of the trailing whole periods at the latest one, or null */
  mean: number | null
  /** The period still being counted, or null */
  open: Bucket | null
}

/**
 * One fold's growth.
 *
 * @param series - The downloads
 * @param granularity - The fold
 * @param horizon - How far npm has counted
 * @returns What the fold's row states
 */
function growthOf(series: DailySeries, granularity: Exclude<Granularity, 'day'>, horizon: Horizon): FoldGrowth {
  const bounds = viewBounds(series.start, horizon.frontier, granularity)
  const periods = periodsBetween(bounds.from, bounds.to, granularity)
  const buckets = bucketize(series, periods, horizon)
  const latest = latestChange(buckets)
  const window = MEAN_WINDOWS[granularity]
  const last = buckets[buckets.length - 1]
  return {
    granularity,
    periods,
    buckets,
    latest,
    changes: periodOverPeriod(buckets),
    mean: latest === null || window === null ? null : (rollingMean(buckets, window)[latest.index] ?? null),
    open: last !== undefined && last.open && last.value !== null ? last : null,
  }
}

/** Props for {@link ChangeStrip}. */
interface ChangeStripProps {
  /** The fold's growth */
  growth: FoldGrowth
}

/**
 * The most recent changes of a fold as bars either side of no change.
 *
 * A bar's length is the count gained or lost, on one scale across the strip;
 * a period with nothing whole to compare leaves a dot on the line.
 * @param props - See {@link ChangeStripProps}.
 * @param props.growth - The fold's growth
 * @returns The strip, or nothing when there is one change or none to draw.
 */
function ChangeStrip({ growth }: ChangeStripProps) {
  const end = growth.latest === null ? 0 : growth.latest.index + 1
  const first = max(1, end - STRIP_LENGTH)
  const shown = growth.changes.slice(first, end)
  if (shown.length < 2) return null
  const most = shown.reduce((peak, change) => max(peak, abs(change.absolute ?? 0)), 1)
  const slot = (STRIP.width + STRIP.gap) / STRIP_LENGTH
  const middle = STRIP.height / 2
  const words = shown
    .map(
      (change, index) =>
        `${shortPeriodLabel(growth.periods[first + index], growth.granularity)} ${change.absolute === null ? 'not comparable' : change.absolute}`
    )
    .join(', ')
  return (
    <svg
      className="dl-strip"
      width={STRIP.width}
      height={STRIP.height}
      role="img"
      aria-label={`Change in each of the last ${shown.length} ${GRANULARITY_NOUNS[growth.granularity]}s: ${words}`}
    >
      <line x1={0} x2={STRIP.width} y1={middle} y2={middle} className="dl-strip__zero" />
      {shown.map((change, index) => {
        const x = (STRIP_LENGTH - shown.length + index) * slot
        if (change.absolute === null)
          return <circle key={index} cx={x + (slot - STRIP.gap) / 2} cy={middle} r={1.5} className="dl-strip__none" />
        const size = max(1, (abs(change.absolute) / most) * (middle - 1))
        return (
          <rect
            key={index}
            x={x}
            y={change.absolute >= 0 ? middle - size : middle}
            width={slot - STRIP.gap}
            height={size}
            rx={1}
            className={change.absolute >= 0 ? 'dl-strip__up' : 'dl-strip__down'}
          >
            <title>{`${periodLabel(growth.periods[first + index], growth.granularity)}: ${change.absolute >= 0 ? '+' : '−'}${formatCount(abs(change.absolute))}`}</title>
          </rect>
        )
      })}
    </svg>
  )
}

/**
 * Growth over the three spans a reader asks about: the latest whole week,
 * month and quarter, each against the one before it.
 *
 * Only whole periods are compared. The period still being counted is stated
 * beside its row as what it is, so far, and never set against a whole one. A
 * percentage is given where the earlier period is large enough to carry it,
 * and a count where it is not.
 * @param props - See {@link GrowthPanelProps}.
 * @param props.series - The downloads growth is stated of
 * @param props.horizon - How far npm has counted
 * @returns The rows.
 * @example
 * ```tsx
 * <GrowthPanel series={sum} horizon={horizon} />
 * ```
 */
export function GrowthPanel({ series, horizon }: GrowthPanelProps) {
  const folds = FOLDS.map((granularity) => growthOf(series, granularity, horizon))
  return (
    <div className="dl-growth" role="table" aria-label="Growth by week, month and quarter">
      {folds.map((growth) => {
        const { granularity, latest, open } = growth
        const noun = GRANULARITY_NOUNS[granularity]
        const window = MEAN_WINDOWS[granularity]
        return (
          <div key={granularity} className="dl-growth__row" role="row">
            <div className="dl-growth__name" role="rowheader">
              <span>{OVER_LABELS[granularity]}</span>
              {latest === null ? null : <span className="dl-growth__period">{periodLabel(growth.periods[latest.index], granularity)}</span>}
            </div>
            {latest === null ? (
              <div className="dl-growth__none" role="cell">
                Two whole {noun}s have not been counted yet.
              </div>
            ) : (
              <>
                <div className="dl-growth__figure" role="cell">
                  <span>{formatCount(latest.change.current ?? 0)}</span>
                  <span className="dl-growth__versus">
                    {formatCount(latest.change.previous ?? 0)} the {noun} before
                  </span>
                </div>
                <div className="dl-growth__change" role="cell">
                  <ChangeMark change={latest.change} absolute />
                  {basisWords(latest.change) === null ? null : <span className="dl-growth__versus">{basisWords(latest.change)}</span>}
                </div>
                <div className="dl-growth__strip" role="cell">
                  <ChangeStrip growth={growth} />
                </div>
                <div className="dl-growth__aside" role="cell">
                  {growth.mean === null || window === null ? null : (
                    <span>
                      {formatMean(growth.mean)} a {noun} over the last {window}
                    </span>
                  )}
                  {open === null ? null : (
                    <span>
                      This {noun} so far: {formatCount(open.value ?? 0)} in {open.observed} of {periodDays(open.period)} days
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        )
      })}
    </div>
  )
}
