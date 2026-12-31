import { FigureFrame } from './figure-kit'

/** One stop on the lines: its name and what it does, each split where it wraps. */
interface Stop {
  /** The name, one entry per line */
  title: readonly string[]
  /** What it does, one entry per line */
  note: readonly string[]
  /** Whether the name is code */
  mono?: boolean
  /** Whether only the affected line stops here */
  affectedOnly?: boolean
}

/** The stops, in the order both lines run. */
const STOPS: readonly Stop[] = [
  { title: ['hf'], note: ['the command line'], mono: true },
  { title: ['graph'], note: ['what reaches what'], affectedOnly: true },
  { title: ['affected analysis'], note: ['selected and skipped,', 'with reasons'], affectedOnly: true },
  { title: ['runner'], note: ['one task, or', 'each in order'] },
  { title: ['executors and', 'generators'], note: ['loaded by name'] },
]

/** Props for {@link Label}. */
interface LabelProps {
  /** The stop */
  stop: Stop
  /** Where the text is anchored across */
  x: number
  /** Where its first line sits */
  y: number
  /** How the text is aligned to `x` */
  anchor: 'middle' | 'start'
}

/** Props for {@link Key}. */
interface KeyProps {
  /** Its left edge */
  x: number
  /** Its middle */
  y: number
}

/** The height of one line of label text. */
const LEADING = 16

/** Where the wide drawing puts its stops and tracks. */
const WIDE = { xs: [60, 205, 355, 510, 650], track: 132, beside: 142, bypass: 186 }

/** Where the narrow drawing puts its stops and tracks. */
const NARROW = { ys: [36, 128, 220, 324, 416], track: 34, beside: 44, bypass: 88 }

/**
 * A stop's name and note as stacked lines of text.
 *
 * @param props - The stop and where its first line sits
 * @param props.stop - The stop
 * @param props.x - Where the text is anchored across
 * @param props.y - Where its first line sits
 * @param props.anchor - How the text is aligned to `x`
 * @returns The text
 */
function Label({ stop, x, y, anchor }: LabelProps) {
  return (
    <text x={x} y={y} textAnchor={anchor}>
      {stop.title.map((line, index) => (
        <tspan key={`t${line}`} x={x} dy={index === 0 ? 0 : LEADING} className={stop.mono ? 'pa-svg-mono' : 'pa-svg-title'}>
          {line}
        </tspan>
      ))}
      {stop.note.map((line) => (
        <tspan key={`n${line}`} x={x} dy={LEADING} className="pa-svg-note">
          {line}
        </tspan>
      ))}
    </text>
  )
}

/**
 * The two lines' names, as a key.
 *
 * @param props - Where the key starts
 * @param props.x - Its left edge
 * @param props.y - Its middle
 * @returns The key
 */
function Key({ x, y }: KeyProps) {
  return (
    <g>
      <path className="pa-line-affected" d={`M${x} ${y}h26`} />
      <text x={x + 34} y={y + 4} className="pa-svg-mono">
        hf affected
      </text>
      <path className="pa-line-run" d={`M${x + 140} ${y}h26`} />
      <text x={x + 174} y={y + 4} className="pa-svg-mono">
        hf run
      </text>
    </g>
  )
}

/**
 * The lines across a wide figure.
 *
 * @returns The drawing
 */
function Wide() {
  const { xs, track, beside, bypass } = WIDE
  const [first, , , join, last] = xs
  return (
    <svg viewBox="0 0 720 220" className="hidden h-auto w-full @2xl:block" aria-hidden="true">
      <Key x={24} y={22} />
      <path className="pa-line-affected" d={`M${first} ${track}H${last}`} />
      <path
        className="pa-line-run"
        d={`M${first} ${beside}h26c22 0 22 ${bypass - beside} 44 ${bypass - beside}H${join - 70}c22 0 22 ${beside - bypass} 44 ${beside - bypass}H${last}`}
      />
      {STOPS.map((stop, index) => {
        const x = xs[index]
        const lines = stop.title.length + stop.note.length
        return (
          <g key={stop.title.join(' ')}>
            {stop.affectedOnly ? (
              <circle className="pa-stop" cx={x} cy={track} r={7} />
            ) : (
              <rect className="pa-stop" x={x - 9} y={track - 10} width={18} height={beside - track + 20} rx={9} />
            )}
            <Label stop={stop} x={x} y={track - 28 - (lines - 1) * LEADING} anchor="middle" />
          </g>
        )
      })}
    </svg>
  )
}

/**
 * The lines down a narrow figure.
 *
 * @returns The drawing
 */
function Narrow() {
  const { ys, track, beside, bypass } = NARROW
  const [first, , , join, last] = ys
  return (
    <svg viewBox="0 0 320 486" className="h-auto w-full @2xl:hidden" aria-hidden="true">
      <path className="pa-line-affected" d={`M${track} ${first}V${last}`} />
      <path
        className="pa-line-run"
        d={`M${beside} ${first}v26c0 22 ${bypass - beside} 22 ${bypass - beside} 44V${join - 70}c0 22 ${beside - bypass} 22 ${beside - bypass} 44V${last}`}
      />
      {STOPS.map((stop, index) => {
        const y = ys[index]
        const lines = stop.title.length + stop.note.length
        return (
          <g key={stop.title.join(' ')}>
            {stop.affectedOnly ? (
              <circle className="pa-stop" cx={track} cy={y} r={7} />
            ) : (
              <rect className="pa-stop" x={track - 10} y={y - 9} width={beside - track + 20} height={18} rx={9} />
            )}
            <Label stop={stop} x={120} y={y + 5 - ((lines - 1) * LEADING) / 2} anchor="start" />
          </g>
        )
      })}
      <Key x={16} y={472} />
    </svg>
  )
}

/**
 * Workspace's two paths drawn as two lines of one transit map. `hf affected`
 * stops at every station: it builds the graph, selects what a change reaches,
 * and runs each selected task. `hf run` shares the first and last stations but
 * passes the graph and the analysis by, because it runs one task as asked.
 *
 * @returns The figure
 */
export function WorkspaceLines() {
  return (
    <FigureFrame label="Two paths through Workspace. hf affected stops at the graph, the affected analysis, the runner, and the executors and generators. hf run goes from the command line straight to the runner, then to the executors and generators.">
      <Wide />
      <Narrow />
    </FigureFrame>
  )
}
