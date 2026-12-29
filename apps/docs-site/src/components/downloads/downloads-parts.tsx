import type { Change } from '@/lib/download-analytics/growth'
import { basisWords, changeDirection, changeLabel, formatCount, formatSigned } from '@/lib/download-analytics/format'
import { areaPath, linePath, runsOf } from '@/lib/download-analytics/geometry'

/** Props for {@link ChangeMark}. */
export interface ChangeMarkProps {
  /** The change to state */
  change: Change
  /** Whether the count gained or lost is written after a percentage */
  absolute?: boolean
}

/**
 * A change as a glyph and a figure: which way, and by how much.
 *
 * The direction is carried by the glyph and the sign, never by colour alone,
 * and a change that cannot be stated says why in a word.
 * @param props - See {@link ChangeMarkProps}.
 * @param props.change - The change to state
 * @param props.absolute - Whether the count gained or lost is written too
 * @returns The mark.
 * @example
 * ```tsx
 * <ChangeMark change={compare(150, 120)} absolute />
 * ```
 */
export function ChangeMark({ change, absolute = false }: ChangeMarkProps) {
  const direction = changeDirection(change)
  const note = basisWords(change)
  return (
    <span className="dl-change" data-direction={direction} title={note ?? undefined}>
      {direction === 'up' || direction === 'down' ? (
        <svg viewBox="0 0 10 10" aria-hidden="true">
          <path d={direction === 'up' ? 'M5 1.5 9 8H1Z' : 'M5 8.5 1 2h8Z'} />
        </svg>
      ) : null}
      <span>{changeLabel(change)}</span>
      {absolute && change.ratio !== null && change.absolute !== null ? (
        <span className="dl-change__count">{formatSigned(change.absolute)}</span>
      ) : null}
    </span>
  )
}

/** Props for {@link Sparkline}. */
export interface SparklineProps {
  /** The values in order, null where there is nothing to draw */
  values: readonly (number | null)[]
  /** The drawing's width in pixels */
  width?: number
  /** The drawing's height in pixels */
  height?: number
  /** What the line shows, for assistive technology; without it the drawing is decorative */
  label?: string
}

/**
 * A series as a line the height of a word: its shape, and nothing to read off.
 * @param props - See {@link SparklineProps}.
 * @param props.values - The values in order
 * @param props.width - The drawing's width
 * @param props.height - The drawing's height
 * @param props.label - What the line shows
 * @returns The drawing.
 * @example
 * ```tsx
 * <Sparkline values={[12, 18, null, 40, 36]} label="Downloads per week" />
 * ```
 */
export function Sparkline({ values, width = 120, height = 28, label }: SparklineProps) {
  const peak = values.reduce<number>((most, value) => (value !== null && value > most ? value : most), 1)
  const step = values.length > 1 ? (width - 2) / (values.length - 1) : 0
  const runs = runsOf(values, (value, index) => ({ x: 1 + index * step, y: height - 1.5 - (value / peak) * (height - 4) }))
  return (
    <svg
      className="dl-spark"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
    >
      <path d={areaPath(runs, height)} className="dl-spark__wash" />
      <path d={linePath(runs)} className="dl-spark__line" />
    </svg>
  )
}

/** Props for {@link Figure}. */
export interface FigureProps {
  /** The count */
  value: number | null
}

/**
 * A count in a table cell, or a dash where there is none.
 * @param props - See {@link FigureProps}.
 * @param props.value - The count
 * @returns The figure.
 */
export function Figure({ value }: FigureProps) {
  return value === null ? <span className="dl-none">–</span> : <>{formatCount(value)}</>
}
