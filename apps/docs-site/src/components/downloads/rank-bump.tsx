'use client'

import type { RankSample } from '@/lib/download-analytics/ranking'
import { dayLabel, shortName } from '@/lib/download-analytics/format'
import { linePath } from '@/lib/download-analytics/geometry'
import { useRef } from 'react'
import { ceil, max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { seriesClass } from './time-chart-marks'
import { useElementWidth } from './use-element-width'

/** The height one rank takes, in pixels. */
const ROW = 17

/** The room the names at the right end take, in pixels. */
const NAME_WIDTH = 132

/** How many leading packages are drawn in stronger ink when nothing is singled out. */
const LEADERS = 3

/** Props for {@link RankBump}. */
export interface RankBumpProps {
  /** The standings at each sample, oldest first */
  history: readonly RankSample[]
  /** The colour slot each chosen package holds; a package absent from it is drawn neutral */
  slots: ReadonlyMap<string, number | null>
  /** The package pointed at, or null */
  pointed: string | null
  /** Called with the package pointed at, or null */
  onPoint: (name: string | null) => void
  /** What the ranks are of, for assistive technology */
  label: string
}

/**
 * Every package's rank over time: one line each, first place on top.
 *
 * A line crossing another is one package overtaking the other. With every
 * package drawn the lines are quiet by default: the chosen packages keep
 * their colours, the three leaders take stronger ink, and pointing at a line
 * or a name lifts that package out of the rest.
 * @param props - See {@link RankBumpProps}.
 * @param props.history - The standings at each sample
 * @param props.slots - The colour slot each chosen package holds
 * @param props.pointed - The package pointed at
 * @param props.onPoint - Called with the package pointed at
 * @param props.label - What the ranks are of
 * @returns The chart.
 * @example
 * ```tsx
 * <RankBump history={history} slots={slots} pointed={pointed} onPoint={setPointed} label="Rank by downloads in the last 30 days" />
 * ```
 */
export function RankBump({ history, slots, pointed, onPoint, label }: RankBumpProps) {
  const frameRef = useRef<HTMLDivElement>(null)
  const outer = useElementWidth(frameRef, 760)
  const last = history[history.length - 1]
  if (last === undefined || history.length < 2) return null

  const rows = last.standings.length
  const compact = outer < 520
  const names = compact ? 92 : NAME_WIDTH
  const left = 22
  const width = max(60, outer - left - names)
  const height = rows * ROW
  const x = (index: number): number => left + (index / (history.length - 1)) * width
  const y = (rank: number): number => 18 + (rank - 0.5) * ROW
  const every = max(1, ceil(history.length / (compact ? 4 : 8)))
  const singled = pointed !== null || slots.size > 0

  return (
    <div ref={frameRef} className="dl-bump" data-singled={singled}>
      <svg width={outer} height={height + 40} role="img" aria-label={`${label}, from ${dayLabel(history[0].day)} to ${dayLabel(last.day)}`}>
        {history.map((sample, index) =>
          index % every === (history.length - 1) % every ? (
            <g key={sample.day}>
              <line x1={x(index)} x2={x(index)} y1={18} y2={18 + height} className="dl-grid" />
              <text x={x(index)} y={height + 34} className="dl-tick" textAnchor={index === history.length - 1 ? 'end' : 'middle'}>
                {dayLabel(sample.day, false)}
              </text>
            </g>
          ) : null
        )}
        {last.standings.map((standing) => (
          <text key={standing.rank} x={left - 8} y={y(standing.rank)} className="dl-tick" textAnchor="end" dominantBaseline="middle">
            {standing.rank}
          </text>
        ))}
        {last.standings.map((standing) => {
          const points = history.flatMap((sample, index) => {
            const at = sample.standings.find((entry) => entry.name === standing.name)
            return at === undefined ? [] : [{ x: x(index), y: y(at.rank) }]
          })
          const slot = slots.get(standing.name)
          const state = pointed === standing.name ? 'pointed' : slot !== undefined ? 'chosen' : standing.rank <= LEADERS ? 'leader' : 'rest'
          return (
            <g
              key={standing.name}
              className={`dl-bump__series ${seriesClass(slot ?? null)}`}
              data-state={state}
              onPointerEnter={() => onPoint(standing.name)}
              onPointerLeave={() => onPoint(null)}
            >
              <path d={linePath([points])} className="dl-bump__hit" />
              <path d={linePath([points])} className="dl-bump__line" />
              {points.length === 1 ? <circle cx={points[0].x} cy={points[0].y} r={3} className="dl-bump__dot" /> : null}
              <circle cx={x(history.length - 1)} cy={y(standing.rank)} r={3.5} className="dl-bump__dot" />
              <text x={x(history.length - 1) + 10} y={y(standing.rank)} className="dl-bump__name" dominantBaseline="middle">
                {shortName(standing.name)}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
