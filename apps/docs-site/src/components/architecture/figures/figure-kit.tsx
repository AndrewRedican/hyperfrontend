import type { ReactNode } from 'react'

/** Props for {@link FigureFrame}. */
export interface FigureFrameProps {
  /** What the figure shows, for a reader who cannot see it */
  label: string
  /** The drawing */
  children: ReactNode
  /** Whether the figure carries links, so it is announced as a group rather than as one image */
  interactive?: boolean
}

/**
 * The ground every figure on a product architecture page stands on: a quiet
 * panel with the floor grid of the home page's cube faintly behind it.
 *
 * @param props - See {@link FigureFrameProps}
 * @param props.label - What the figure shows
 * @param props.children - The drawing
 * @param props.interactive - Whether the figure carries links
 * @returns The figure
 */
export function FigureFrame({ label, children, interactive = false }: FigureFrameProps) {
  return (
    <figure
      className="pa-figure not-prose relative my-8 overflow-hidden rounded-2xl border border-slate-200 bg-white/70 p-5 @xl:p-7 dark:border-slate-800 dark:bg-slate-900/50"
      {...(interactive ? { 'aria-label': label } : { role: 'img', 'aria-label': label })}
    >
      {children}
    </figure>
  )
}

/** Props for {@link Station}. */
export interface StationProps {
  /** Its name */
  title: ReactNode
  /** A line under the name saying what it does */
  note?: ReactNode
  /** Whether the name is code */
  mono?: boolean
  /** Whether it is the product's own part, drawn in the product's hue */
  own?: boolean
  /** Whether it exists only on some paths, drawn dashed */
  optional?: boolean
  /** Extra classes */
  className?: string
}

/**
 * One part of a figure: a card with a name and, under it, what the part does.
 *
 * @param props - See {@link StationProps}
 * @param props.title - Its name
 * @param props.note - What it does
 * @param props.mono - Whether the name is code
 * @param props.own - Whether it is the product's own part
 * @param props.optional - Whether it exists only on some paths
 * @param props.className - Extra classes
 * @returns The card
 */
export function Station({ title, note, mono = false, own = false, optional = false, className = '' }: StationProps) {
  return (
    <div
      className={`pa-station rounded-xl border px-3.5 py-2.5 ${own ? 'pa-own' : ''} ${optional ? 'border-dashed' : ''} ${className}`}
      data-own={own || undefined}
    >
      <div className={`${mono ? 'font-mono text-[0.8rem]' : 'font-display text-sm'} font-semibold text-slate-900 dark:text-white`}>
        {title}
      </div>
      {note ? <div className="mt-0.5 text-xs leading-snug text-slate-500 dark:text-slate-400">{note}</div> : null}
    </div>
  )
}

/** Props for {@link Connector}. */
export interface ConnectorProps {
  /** What travels along it, set beside the arrow */
  label?: ReactNode
  /** Whether it points both ways */
  both?: boolean
  /** Whether it is drawn dashed, as a path taken only sometimes */
  dashed?: boolean
  /** Whether it points down at every width, for a figure whose parts stack at every width */
  down?: boolean
  /** Whether, across a wide figure, it stretches to fill the space it is given */
  long?: boolean
}

/**
 * An arrow between two parts that lies across a wide figure and stands
 * upright in a narrow one, so a row of parts can fold into a column.
 *
 * @param props - See {@link ConnectorProps}
 * @param props.label - What travels along it
 * @param props.both - Whether it points both ways
 * @param props.dashed - Whether it is drawn dashed
 * @param props.down - Whether it points down at every width
 * @param props.long - Whether it stretches across a wide figure
 * @returns The arrow
 */
export function Connector({ label, both = false, dashed = false, down = false, long = false }: ConnectorProps) {
  const line = dashed ? 'pa-wire pa-wire-dashed' : 'pa-wire'
  if (down) {
    return (
      <div className="pa-connector relative flex shrink-0 flex-col items-center py-1">
        <svg viewBox="0 0 12 36" className="h-9 w-3" aria-hidden="true">
          <path className={line} d="M6 2v32" />
          <path className="pa-head" d="M2 29l4 5 4-5" />
          {both ? <path className="pa-head" d="M2 7l4-5 4 5" /> : null}
        </svg>
        {label ? (
          <span className="text-center font-mono text-[0.7rem] leading-tight text-slate-500 @xl:absolute @xl:left-[calc(50%+0.75rem)] @xl:right-0 @xl:top-1/2 @xl:-translate-y-1/2 @xl:text-left dark:text-slate-400">
            {label}
          </span>
        ) : null}
      </div>
    )
  }
  const across = `@2xl:flex-col @2xl:gap-1 @2xl:px-1 @2xl:py-0 ${long ? '@2xl:flex-1 @2xl:self-stretch @2xl:justify-end' : ''}`
  return (
    <div className={`pa-connector flex shrink-0 items-center justify-center gap-2 py-1 ${across}`}>
      <svg viewBox="0 0 12 36" className="h-9 w-3 @2xl:hidden" aria-hidden="true">
        <path className={line} d="M6 2v32" />
        <path className="pa-head" d="M2 29l4 5 4-5" />
        {both ? <path className="pa-head" d="M2 7l4-5 4 5" /> : null}
      </svg>
      {long ? (
        <div className="hidden w-full items-center @2xl:flex" aria-hidden="true">
          {both ? (
            <svg viewBox="0 0 8 12" className="h-3 w-2 shrink-0">
              <path className="pa-head" d="M7 2 2 6l5 4" />
            </svg>
          ) : null}
          <div className={`pa-wire-line h-0 flex-1 border-t-[1.5px] ${dashed ? 'border-dashed' : ''}`} />
          <svg viewBox="0 0 8 12" className="h-3 w-2 shrink-0">
            <path className="pa-head" d="M1 2l5 4-5 4" />
          </svg>
        </div>
      ) : (
        <svg viewBox="0 0 44 12" className="hidden h-3 w-11 @2xl:block" aria-hidden="true">
          <path className={line} d="M2 6h40" />
          <path className="pa-head" d="M37 2l5 4-5 4" />
          {both ? <path className="pa-head" d="M7 2 2 6l5 4" /> : null}
        </svg>
      )}
      {label ? <span className="font-mono text-[0.7rem] text-slate-500 @2xl:text-center dark:text-slate-400">{label}</span> : null}
    </div>
  )
}

/** Props for {@link Drop}. */
export interface DropProps {
  /** What travels along it, set beside the arrow */
  label?: ReactNode
}

/**
 * A downward arrow that stretches to fill the height its column has spare,
 * so a short column's arrow still reaches the part below both columns.
 *
 * @param props - See {@link DropProps}
 * @param props.label - What travels along it
 * @returns The arrow
 */
export function Drop({ label }: DropProps) {
  return (
    <div className="pa-connector relative flex min-h-11 flex-1 flex-col items-center pt-1">
      <div className="pa-wire-line w-0 flex-1 border-l-[1.5px]" />
      <svg viewBox="0 0 12 8" className="h-2 w-3 shrink-0" aria-hidden="true">
        <path className="pa-head" d="M2 2l4 5 4-5" />
      </svg>
      {label ? (
        <span className="text-center font-mono text-[0.7rem] leading-tight text-slate-500 @xl:absolute @xl:left-[calc(50%+0.75rem)] @xl:right-0 @xl:top-1/2 @xl:-translate-y-1/2 @xl:text-left dark:text-slate-400">
          {label}
        </span>
      ) : null}
    </div>
  )
}

/** Props for {@link Caps}. */
export interface CapsProps {
  /** The words */
  children: ReactNode
  /** Extra classes */
  className?: string
}

/**
 * A small letter-spaced label naming a group of parts, as the home page names its sections.
 *
 * @param props - See {@link CapsProps}
 * @param props.children - The words
 * @param props.className - Extra classes
 * @returns The label
 */
export function Caps({ children, className = '' }: CapsProps) {
  return (
    <div className={`font-mono text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400 ${className}`}>
      {children}
    </div>
  )
}
