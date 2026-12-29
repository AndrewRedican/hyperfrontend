'use client'

import type { SegmentedOption } from '@/components/segmented-control'
import type { DayNumber } from '@/lib/download-analytics/calendar'
import type { Change } from '@/lib/download-analytics/growth'
import type { Standing } from '@/lib/download-analytics/ranking'
import type { DailySeries, Horizon } from '@/lib/download-analytics/series'
import type { RankOrder } from '@/lib/download-analytics/view'
import type { CSSProperties } from 'react'
import { SegmentedControl } from '@/components/segmented-control'
import { FoldToggle } from '@/components/size/size-parts'
import { basisWords, dayLabel, formatCount, formatShare, shortName } from '@/lib/download-analytics/format'
import { trailingChange } from '@/lib/download-analytics/growth'
import { concentration, overtakes, rank, rankHistory } from '@/lib/download-analytics/ranking'
import { sumBetween } from '@/lib/download-analytics/series'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { abs, max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { ChangeMark } from './downloads-parts'
import { RankBump } from './rank-bump'
import { seriesClass } from './time-chart-marks'

/** The span the recent ranking counts, and growth compares two of, in days. */
export const RANK_WINDOW = 30

/** How many rows the table shows before the rest are folded away. */
const FOLD = 10

/** How many of the latest overtakes are written out. */
const OVERTAKES_SHOWN = 4

/** How many leading packages an overtake has to be between to be written out. */
const LEADING = 10

/** How far back overtakes are looked for, in weekly samples. */
const OVERTAKE_WEEKS = 8

/** The choices of the order control. */
const ORDERS: readonly SegmentedOption<RankOrder>[] = [
  { value: 'recent', label: 'Last 30 days' },
  { value: 'growth', label: 'Growth' },
  { value: 'total', label: 'All time' },
]

/** What each order ranks by, said once under the control. */
const CRITERIA: Readonly<Record<RankOrder, string>> = {
  recent:
    'Ranked by downloads in the last 30 days. The change is against the 30 days before, and the arrow beside a rank is places gained or lost since then.',
  growth:
    'Ranked by percentage change: the last 30 days against the 30 before. A package with too few downloads before to carry a percentage is listed after the ranked ones, by the count it gained.',
  total: 'Ranked by every download counted. The arrow beside a rank is places gained or lost over the last 30 days.',
}

/** Props for {@link RankingPanel}. */
export interface RankingPanelProps {
  /** Every package's daily downloads */
  packages: readonly DailySeries[]
  /** How far npm has counted, and how far back it may still revise */
  horizon: Horizon
  /** What the packages are ranked by */
  order: RankOrder
  /** Called with a newly chosen order */
  onOrder: (order: RankOrder) => void
  /** The colour slot each chosen package holds */
  slots: ReadonlyMap<string, number | null>
  /** Where each package's documentation is, or null */
  docs: ReadonlyMap<string, string | null>
  /** Called with a package to scope the page to */
  onFocus: (name: string) => void
}

/** One row of the table. */
interface Row {
  /** The package's full name */
  name: string
  /** Its place, or null for a package listed after the ranked ones */
  place: number | null
  /** Places gained since thirty days ago, negative for lost, or null */
  moved: number | null
  /** Its downloads in the last thirty days */
  recent: number
  /** Every download counted */
  total: number
  /** The last thirty days against the thirty before */
  change: Change
}

/**
 * The sample days a rank history is drawn at: the frontier, and every window before it back to the first day.
 *
 * @param origin - The first day any package was counted
 * @param frontier - The last day npm has counted
 * @param step - Days between samples
 * @returns The days, oldest first
 */
function sampleDays(origin: DayNumber, frontier: DayNumber, step: number): DayNumber[] {
  const days: DayNumber[] = []
  for (let day = frontier; day >= origin + step - 1; day -= step) days.unshift(day)
  return days
}

/**
 * The table's rows in the order asked for.
 *
 * @param packages - Every package's daily downloads
 * @param frontier - The last day npm has counted
 * @param order - What to rank by
 * @returns The rows, first place first
 */
function rowsOf(packages: readonly DailySeries[], frontier: DayNumber, order: RankOrder): Row[] {
  const measure = order === 'total' ? 'total' : 'recent'
  const [before, now] = rankHistory(packages, [frontier - RANK_WINDOW, frontier], measure, RANK_WINDOW)
  const earlier = createMap(before.standings.map((standing): [string, number] => [standing.name, standing.rank]))
  const rows = now.standings.map((standing): Row => {
    const series = packages.find((entry) => entry.name === standing.name) as DailySeries
    const was = earlier.get(standing.name)
    return {
      name: standing.name,
      place: standing.rank,
      moved: was === undefined ? null : was - standing.rank,
      recent: sumBetween(series, frontier - RANK_WINDOW + 1, frontier),
      total: sumBetween(series, series.start, frontier),
      change: trailingChange(series, frontier, RANK_WINDOW),
    }
  })
  if (order !== 'growth') return rows
  const ranked = rows.filter((row) => row.change.ratio !== null).sort((a, b) => (b.change.ratio ?? 0) - (a.change.ratio ?? 0))
  const listed = rows
    .filter((row) => row.change.ratio === null)
    .sort((a, b) => (b.change.absolute ?? -Infinity) - (a.change.absolute ?? -Infinity))
  return [
    ...ranked.map((row, index) => ({ ...row, place: index + 1, moved: null })),
    ...listed.map((row) => ({ ...row, place: null, moved: null })),
  ]
}

/** Props for {@link Movement}. */
interface MovementProps {
  /** Places gained, negative for lost, or null for a package with no earlier rank */
  moved: number | null
}

/**
 * Places gained or lost, as a glyph and a count.
 * @param props - See {@link MovementProps}.
 * @param props.moved - Places gained
 * @returns The mark, empty for a package that held its place.
 */
function Movement({ moved }: MovementProps) {
  if (moved === null)
    return (
      <span className="dl-move" data-direction="new" title="Not ranked 30 days ago">
        new
      </span>
    )
  if (moved === 0) return <span className="dl-move" data-direction="flat" aria-label="Held its place" />
  return (
    <span className="dl-move" data-direction={moved > 0 ? 'up' : 'down'} aria-label={`${moved > 0 ? 'Up' : 'Down'} ${abs(moved)}`}>
      <svg viewBox="0 0 10 10" aria-hidden="true">
        <path d={moved > 0 ? 'M5 1.5 9 8H1Z' : 'M5 8.5 1 2h8Z'} />
      </svg>
      {abs(moved)}
    </span>
  )
}

/**
 * How the packages stand against each other: who leads, who is rising, and how concentrated the downloads are.
 *
 * One control picks what the ranking is by, and the line under it says what
 * that means, so a first place is never left to be guessed at. The chart
 * draws each package's rank over time; the table under it is the same
 * ranking today, with the figures. Growth is a ranking of percentages and has
 * no history drawn.
 * @param props - See {@link RankingPanelProps}.
 * @param props.packages - Every package's daily downloads
 * @param props.horizon - How far npm has counted
 * @param props.order - What the packages are ranked by
 * @param props.onOrder - Called with a newly chosen order
 * @param props.slots - The colour slot each chosen package holds
 * @param props.docs - Where each package's documentation is
 * @param props.onFocus - Called with a package to scope the page to
 * @returns The section's contents.
 * @example
 * ```tsx
 * <RankingPanel packages={series} horizon={horizon} order={view.rank} onOrder={(rank) => change({ rank })} slots={slots} docs={docs}
 *   onFocus={(name) => change({ packages: [name] })} />
 * ```
 */
export function RankingPanel({ packages, horizon, order, onOrder, slots, docs, onFocus }: RankingPanelProps) {
  const [pointed, setPointed] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const { frontier } = horizon
  const origin = packages.reduce((first, series) => (series.counts.length > 0 && series.start < first ? series.start : first), frontier)
  const measure = order === 'total' ? 'total' : 'recent'

  const rows = useMemo(() => rowsOf(packages, frontier, order), [packages, frontier, order])
  const history = useMemo(
    () => (order === 'growth' ? [] : rankHistory(packages, sampleDays(origin, frontier, RANK_WINDOW), measure, RANK_WINDOW)),
    [packages, origin, frontier, order, measure]
  )
  const passes = useMemo(() => {
    if (order === 'growth') return []
    const days = sampleDays(max(origin, frontier - OVERTAKE_WEEKS * 7), frontier, 7)
    const leading = createSet(rows.filter((row) => row.place !== null && row.place <= LEADING).map((row) => row.name))
    // why: among every package a place changes hands most weeks; the ones worth a sentence are between packages that lead today
    return overtakes(rankHistory(packages, days, measure, RANK_WINDOW))
      .filter((pass) => leading.has(pass.by) && leading.has(pass.of))
      .reverse()
  }, [packages, rows, origin, frontier, order, measure])
  const standings: Standing[] = useMemo(
    () => rank(rows.map((row): [string, number] => [row.name, order === 'total' ? row.total : row.recent])),
    [rows, order]
  )
  const share = concentration(standings)
  const peak = rows.reduce((most, row) => max(most, order === 'total' ? row.total : row.recent), 1)
  const shown = open ? rows : rows.slice(0, FOLD)

  return (
    <div className="dl-ranking">
      <div className="dl-ranking__head">
        <SegmentedControl label="Rank by" options={ORDERS} value={order} onChange={onOrder} />
        <p className="dl-note dl-ranking__criteria">{CRITERIA[order]}</p>
      </div>

      {share.total === 0 ? null : (
        <div className="dl-share">
          <div className="dl-share__bar" aria-hidden="true">
            {standings.map((standing, index) => (
              <span
                key={standing.name}
                data-lead={index < 3}
                data-pointed={pointed === standing.name}
                style={{ flexGrow: standing.value } as CSSProperties}
                onPointerEnter={() => setPointed(standing.name)}
                onPointerLeave={() => setPointed(null)}
              />
            ))}
          </div>
          <p className="dl-share__words">
            The three most downloaded packages hold <strong>{formatShare(share.topThree)}</strong> of{' '}
            {order === 'total' ? 'all downloads' : 'the last 30 days'};{' '}
            <strong>
              {share.half} of {standings.length}
            </strong>{' '}
            packages make up half.
          </p>
        </div>
      )}

      {history.length < 2 ? null : (
        <RankBump
          history={history}
          slots={slots}
          pointed={pointed}
          onPoint={setPointed}
          label={order === 'total' ? 'Rank by all downloads counted' : 'Rank by downloads in the 30 days to each date'}
        />
      )}

      {passes.length === 0 ? null : (
        <p className="dl-ranking__passes">
          <span>Changes of place among the top {LEADING}</span>
          {passes.slice(0, OVERTAKES_SHOWN).map((pass) => (
            <span key={`${pass.day}-${pass.by}-${pass.of}`}>
              <strong>{shortName(pass.by)}</strong> passed {shortName(pass.of)} in the week to {dayLabel(pass.day, false)}
            </span>
          ))}
          {passes.length > OVERTAKES_SHOWN ? (
            <span>
              and {passes.length - OVERTAKES_SHOWN} more in the last {OVERTAKE_WEEKS} weeks
            </span>
          ) : null}
        </p>
      )}

      <table className="dl-table dl-ranking__table">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Package</th>
            <th scope="col" className="dl-table__num">
              Last 30 days
            </th>
            <th scope="col" className="dl-table__num">
              Change
            </th>
            <th scope="col" className="dl-table__num">
              All time
            </th>
            <th scope="col">
              <span className="dl-sr">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => {
            const slot = slots.get(row.name)
            const href = docs.get(row.name) ?? null
            return (
              <tr
                key={row.name}
                data-pointed={pointed === row.name}
                onPointerEnter={() => setPointed(row.name)}
                onPointerLeave={() => setPointed(null)}
              >
                <td className="dl-ranking__place">
                  <span>{row.place ?? '–'}</span>
                  {order === 'growth' ? null : <Movement moved={row.moved} />}
                </td>
                <th scope="row">
                  <span className="dl-ranking__name">
                    {slot === undefined ? null : <span className={`dl-swatch ${seriesClass(slot)}`} aria-hidden="true" />}
                    {href === null ? shortName(row.name) : <Link href={href}>{shortName(row.name)}</Link>}
                  </span>
                  <span className="dl-ranking__bar" aria-hidden="true">
                    <span style={{ width: `${((order === 'total' ? row.total : row.recent) / peak) * 100}%` }} />
                  </span>
                </th>
                <td className="dl-table__num">{formatCount(row.recent)}</td>
                <td className="dl-table__num">
                  <ChangeMark change={row.change} />
                  {row.place === null && basisWords(row.change) !== null ? (
                    <span className="dl-ranking__why">{basisWords(row.change)}</span>
                  ) : null}
                </td>
                <td className="dl-table__num">{formatCount(row.total)}</td>
                <td className="dl-ranking__action">
                  <button
                    type="button"
                    className="size-fold"
                    onClick={() => onFocus(row.name)}
                    aria-label={`Show ${shortName(row.name)} alone`}
                  >
                    Focus
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <FoldToggle hidden={rows.length - shown.length} open={open} total={rows.length} noun="packages" onToggle={setOpen} />
    </div>
  )
}
