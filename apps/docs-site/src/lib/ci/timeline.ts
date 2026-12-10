import type { Execution, ExecutionChain, ExecutionClock, ExecutionLane, ExecutionTask } from './execution'
import { ceil, floor, max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { formatDuration } from './pipeline-view'

/** One task drawn on the clock. */
export interface TimelineBar {
  /** The task */
  task: ExecutionTask
  /** Its chain */
  chain: ExecutionChain
  /** When it started */
  start: number
  /** When it ended; for an open bar, the time it is drawn to: its runner's end, or the clock's while the runner goes */
  end: number
  /** Whether the task has no end: it is running, or it started and its runner was over before it reported one */
  open: boolean
}

/** One row of bars. */
export interface TimelineRow {
  /** A key unique within the lane */
  key: string
  /** The chain the row is of, or null for a slot row packed from several chains */
  chain: ExecutionChain | null
  /** The bars, in start order */
  bars: readonly TimelineBar[]
  /** The tasks of the row that have no start */
  unrun: readonly ExecutionTask[]
}

/** One environment on the clock. */
export interface TimelineLane {
  /** The environment's job */
  lane: ExecutionLane
  /** One row per chain, in scheduling order */
  chains: readonly TimelineRow[]
  /** The same bars packed into as few rows as their overlaps allow: one row per slot in use */
  slots: readonly TimelineRow[]
  /** Every bar of the lane */
  bars: readonly TimelineBar[]
  /** Every task of the lane without a start */
  unrun: readonly ExecutionTask[]
  /** The most tasks that ran at once */
  peak: number
  /** How many tasks the lane has, drawn or not */
  tasks: number
}

/**
 * What a lane's header says: its chains, tasks, duration and peak, then apart the tasks that
 * started and did not end, the ones skipped without running, and the ones that never started; or,
 * for a lane the attempt carried over, which attempt ran it and what it came to there.
 *
 * @param lane - The lane, with its rows, its peak and how many tasks it holds
 * @param execution - The execution it is of
 * @returns `32 chains · 107 tasks · 1h 31m · peak 6 · 1 did not end`, or `carried over from attempt 1 · success · 141 tasks · took 1h 27m then`
 */
export function laneSummary(lane: TimelineLane, execution: Execution): string {
  const job = lane.lane
  if (job.carried)
    return [
      `carried over${job.ranIn === null ? '' : ` from attempt ${job.ranIn}`}`,
      job.conclusion ?? 'no result',
      `${lane.tasks} tasks`,
      ...(job.startedAt !== null && job.endedAt !== null ? [`took ${formatDuration(job.endedAt - job.startedAt)} then`] : []),
    ].join(' · ')
  const end = job.endedAt ?? (job.status === 'running' ? execution.clock.end : null)
  const parts = [`${lane.chains.length} chains`, `${lane.tasks} tasks`]
  if (job.startedAt !== null && end !== null) parts.push(formatDuration(end - job.startedAt))
  if (lane.peak > 0) parts.push(`peak ${lane.peak}`)
  const unended = lane.bars.filter((bar) => bar.task.state === 'unended').length
  const skipped = lane.unrun.filter((task) => task.state === 'skipped').length
  if (unended > 0) parts.push(`${unended} did not end`)
  if (skipped > 0) parts.push(`${skipped} skipped`)
  if (job.status === 'queued') parts.push('not started')
  else if (lane.unrun.length > skipped) parts.push(`${lane.unrun.length - skipped} not started`)
  return parts.join(' · ')
}

/** A window onto the clock. */
export interface TimeWindow {
  /** The time at the left edge */
  start: number
  /** The time at the right edge */
  end: number
}

/** The narrowest window, in milliseconds. */
export const MIN_WINDOW_MS = 2_000

/** The intervals the axis is marked at, in milliseconds. */
const TICK_STEPS: readonly number[] = [
  1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000, 900_000, 1_800_000, 3_600_000, 7_200_000,
]

/** A row being packed. */
interface PackedRow {
  /** When its last bar ends */
  end: number
  /** Its bars so far */
  bars: TimelineBar[]
}

/**
 * Bars packed into as few rows as their overlaps allow: each bar joins the first row whose last
 * bar ended before it started, so the rows count the slots in use and their number is the peak.
 *
 * @param bars - The bars, in any order
 * @returns The rows, each in start order
 */
export function packRows(bars: readonly TimelineBar[]): TimelineBar[][] {
  const rows: PackedRow[] = []
  for (const bar of [...bars].sort((left, right) => left.start - right.start || left.end - right.end)) {
    const row = rows.find((candidate) => candidate.end <= bar.start)
    if (row === undefined) rows.push({ end: bar.end, bars: [bar] })
    else {
      row.end = bar.end
      row.bars.push(bar)
    }
  }
  return rows.map((row) => row.bars)
}

/**
 * The lanes of an execution on its clock. A task with a start is a bar: closed at its end, or open
 * and drawn to its runner's end, or to the clock's while the runner goes, when it has reported none.
 * A lane the attempt carried over from an earlier one ran on that attempt's clock, so it is listed
 * with its tasks counted and none of them drawn.
 *
 * @param execution - The execution whose lanes are drawn
 * @returns One lane per environment job, with its chain rows and its slot rows
 */
export function timelineLanes(execution: Execution): TimelineLane[] {
  return execution.lanes.map((lane) => {
    const own = execution.chains.filter((chain) => chain.environment === lane.environment)
    const tasks = own.reduce((count, chain) => count + chain.tasks.length, 0)
    if (lane.carried) return { lane, chains: [], slots: [], bars: [], unrun: [], peak: 0, tasks }
    const chains: TimelineRow[] = own.map((chain) => {
      const bars: TimelineBar[] = []
      const unrun: ExecutionTask[] = []
      for (const task of chain.tasks) {
        const start = task.startedAt
        if (start === null) unrun.push(task)
        else if (task.endedAt !== null) bars.push({ task, chain, start, end: task.endedAt, open: false })
        else {
          // why: a runner's end is its last task's report, which a task that started after it can outlast, so the clock's end is the next thing known
          const until = [lane.endedAt, execution.clock.end].find((time): time is number => time !== null && time >= start)
          bars.push({ task, chain, start, end: until ?? start, open: true })
        }
      }
      return { key: chain.project, chain, bars: bars.sort((left, right) => left.start - right.start), unrun }
    })
    const bars = chains.flatMap((row) => [...row.bars])
    const slots = packRows(bars).map((members, index) => ({ key: `slot-${index}`, chain: null, bars: members, unrun: [] }))
    return { lane, chains, slots, bars, unrun: chains.flatMap((row) => [...row.unrun]), peak: slots.length, tasks }
  })
}

/**
 * The window showing the whole clock.
 *
 * @param clock - The clock to show whole
 * @returns The window; a second wide when the clock has not started
 */
export function fitWindow(clock: ExecutionClock): TimeWindow {
  const start = clock.start ?? 0
  return { start, end: max(start + 1000, clock.end ?? start) }
}

/**
 * A window moved inside the clock without changing its width, or the whole clock when it is wider.
 *
 * @param window - The window to move
 * @param clock - The clock it must stay inside
 * @returns The window inside the clock
 */
export function clampWindow(window: TimeWindow, clock: ExecutionClock): TimeWindow {
  const whole = fitWindow(clock)
  const span = window.end - window.start
  if (span >= whole.end - whole.start) return whole
  const start = min(max(window.start, whole.start), whole.end - span)
  return { start, end: start + span }
}

/**
 * A window zoomed around a point.
 *
 * @param window - The window to zoom
 * @param clock - The clock it must stay inside
 * @param factor - Above one zooms in, below one out
 * @param anchor - Where the fixed point sits, as a fraction of the window from its left edge
 * @returns The window, never narrower than {@link MIN_WINDOW_MS} nor wider than the clock
 */
export function zoomWindow(window: TimeWindow, clock: ExecutionClock, factor: number, anchor: number): TimeWindow {
  const whole = fitWindow(clock)
  const span = window.end - window.start
  const next = min(max(span / factor, MIN_WINDOW_MS), whole.end - whole.start)
  const fixed = window.start + span * anchor
  const start = fixed - next * anchor
  return clampWindow({ start, end: start + next }, clock)
}

/**
 * A window moved along the clock.
 *
 * @param window - The window to move
 * @param clock - The clock it must stay inside
 * @param deltaMs - How far, positive towards the end
 * @returns The window, stopped at the clock's edges
 */
export function panWindow(window: TimeWindow, clock: ExecutionClock, deltaMs: number): TimeWindow {
  return clampWindow({ start: window.start + deltaMs, end: window.end + deltaMs }, clock)
}

/** Two fingers on a plot. */
export interface PinchPoint {
  /** How far apart they are, in pixels */
  distance: number
  /** Where their middle is, in pixels from the plot's left edge */
  middle: number
}

/**
 * A window after two fingers moved: zoomed by how much they spread, around the time that was
 * under their middle, and moved so that time stays under it as the middle travels.
 *
 * @param window - The window when the fingers landed
 * @param clock - The clock it must stay inside
 * @param from - The fingers when they landed
 * @param to - The fingers now
 * @param width - The plot's width, in pixels
 * @returns The window, inside the clock and no narrower than {@link MIN_WINDOW_MS}
 */
export function pinchWindow(window: TimeWindow, clock: ExecutionClock, from: PinchPoint, to: PinchPoint, width: number): TimeWindow {
  const zoomed = zoomWindow(window, clock, to.distance / max(1, from.distance), min(1, max(0, from.middle / max(1, width))))
  return panWindow(zoomed, clock, ((from.middle - to.middle) / max(1, width)) * (zoomed.end - zoomed.start))
}

/**
 * How far a window is zoomed.
 *
 * @param window - The window shown
 * @param clock - The whole clock
 * @returns One for the whole clock, more the narrower the window
 */
export function zoomOf(window: TimeWindow, clock: ExecutionClock): number {
  const whole = fitWindow(clock)
  return (whole.end - whole.start) / max(1, window.end - window.start)
}

/**
 * Where a time falls across a width.
 *
 * @param time - The time to place
 * @param window - The window shown across the width
 * @param width - The width, in pixels
 * @returns The pixel offset from the left edge
 */
export function timeToX(time: number, window: TimeWindow, width: number): number {
  return ((time - window.start) / max(1, window.end - window.start)) * width
}

/**
 * The time at a pixel offset.
 *
 * @param x - The pixel offset from the left edge
 * @param window - The window shown across the width
 * @param width - The width, in pixels
 * @returns The time at the offset
 */
export function xToTime(x: number, window: TimeWindow, width: number): number {
  return window.start + (x / max(1, width)) * (window.end - window.start)
}

/**
 * The interval between two axis marks: the smallest round step that keeps them a readable
 * distance apart at the given width.
 *
 * @param spanMs - The window's width, in milliseconds
 * @param width - The plot's width, in pixels
 * @param minGapPx - The least pixels between two marks
 * @returns The step, in milliseconds
 */
export function tickStep(spanMs: number, width: number, minGapPx = 72): number {
  const least = (spanMs * minGapPx) / max(1, width)
  return TICK_STEPS.find((step) => step >= least) ?? (TICK_STEPS[TICK_STEPS.length - 1] as number)
}

/**
 * The times the axis is marked at: every multiple of the step from the clock's start that falls
 * inside the window.
 *
 * @param window - The window shown
 * @param clock - The clock the marks count from
 * @param step - The interval, in milliseconds
 * @returns The times, in order
 */
export function tickTimes(window: TimeWindow, clock: ExecutionClock, step: number): number[] {
  const origin = clock.start ?? 0
  const first = ceil((window.start - origin) / step)
  const last = floor((window.end - origin) / step)
  const times: number[] = []
  for (let index = first; index <= last; index += 1) times.push(origin + index * step)
  return times
}

/**
 * The bars under way at a time.
 *
 * @param lanes - The lanes searched
 * @param time - The moment asked about
 * @returns The bars that had started and not ended, in lane order then start order
 */
export function barsAt(lanes: readonly TimelineLane[], time: number): TimelineBar[] {
  return lanes.flatMap((lane) => lane.bars.filter((bar) => bar.start <= time && (time < bar.end || bar.start === bar.end)))
}
