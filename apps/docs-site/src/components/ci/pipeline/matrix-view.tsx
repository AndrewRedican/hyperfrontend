'use client'

import type { Execution } from '@/lib/ci/execution'
import type { Hive, HiveNode } from '@/lib/ci/matrix'
import type { Reach } from '@/lib/ci/reach'
import { useGraph } from '@/host/use-graph'
import { buildHive, taskMatrix } from '@/lib/ci/matrix'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { floor, max, min, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { ENTER_STEP_MS, HiveDrawing, SWEEP_MS, hiveGeometry } from './hive'
import { RunnersPane, TasksPane } from './matrix-panes'

/** Props for {@link MatrixView}. */
export interface MatrixViewProps {
  /** The execution */
  execution: Execution
  /** Whether the reader asked for less motion, so the story is shown told and nothing plays */
  still: boolean
}

/** What a step of the story shows. */
type StepKey = 'changed' | 'reached' | 'planned' | 'runners' | 'tasks'

/** One step of the story. */
interface Step {
  /** What it shows */
  key: StepKey
  /** Its name */
  label: string
  /** How long it is held before the next one, or null for the last */
  dwellMs: number | null
}

/** The story of a run a change selected: what changed, what that reached, then the run over its runners and by its targets. */
const SELECTED_STEPS: readonly Step[] = [
  { key: 'changed', label: 'Changed', dwellMs: 2_600 },
  { key: 'reached', label: 'Reached', dwellMs: SWEEP_MS + 2_200 },
  { key: 'runners', label: 'Runners', dwellMs: 5_200 },
  { key: 'tasks', label: 'Tasks', dwellMs: null },
]

/** The story of a run no change selected, such as one of every task: what it holds, then the same two spreads. */
const PLANNED_STEPS: readonly Step[] = [
  { key: 'planned', label: 'Projects', dwellMs: SWEEP_MS + 1_600 },
  { key: 'runners', label: 'Runners', dwellMs: 5_200 },
  { key: 'tasks', label: 'Tasks', dwellMs: null },
]

/** How long the honeycomb is left to appear after its last project started to, in milliseconds. */
const ENTER_MS = 700

/** The width under which the honeycomb runs down the page. */
const NARROW = 560

/** The legend's entries, in the order the story lights them. */
const LEGEND: readonly [Reach | 'out', string][] = [
  ['changed', 'changed'],
  ['reached', 'reached'],
  ['carried', 'in the run'],
  ['out', 'not in this run'],
]

/**
 * Some projects by their short labels, the first few named.
 * @param nodes - The projects
 * @returns `forge, pipeline, root` or `forge, pipeline, root and 4 more`
 */
function nameSome(nodes: readonly HiveNode[]): string {
  const labels = nodes.slice(0, 4).map((node) => node.presentation.label)
  return nodes.length > labels.length ? `${labels.join(', ')} and ${nodes.length - labels.length} more` : labels.join(', ')
}

/**
 * What a step shows, in one line.
 * @param key - The step, or null while the honeycomb appears
 * @param hive - The run on the honeycomb
 * @param execution - The execution
 * @param down - Whether the honeycomb runs down the page
 * @returns The line
 */
function captionOf(key: StepKey | null, hive: Hive, execution: Execution, down: boolean): string {
  const of = (reach: Reach): HiveNode[] => hive.nodes.filter((node) => node.reach === reach)
  const held = hive.nodes.length - hive.counts.out
  const others = hive.counts.carried === 0 ? '' : `${hive.counts.carried} more in the run for another reason`
  switch (key) {
    case null:
      return `${hive.nodes.length} projects, the most depended on at the ${down ? 'top' : 'left'}`
    case 'changed':
      return `${hive.counts.changed} changed: ${nameSome(of('changed'))}`
    case 'reached':
      return hive.counts.reached === 0
        ? `The change reaches no other project${others === '' ? '' : ` · ${others}`}`
        : `${hive.counts.reached} reached by the change: ${nameSome(of('reached'))}${others === '' ? '' : ` · ${others}`}`
    case 'planned':
      return `${held} of ${hive.nodes.length} projects are in the run`
    case 'runners':
      return `${held} projects on ${execution.lanes.length} runners: ${execution.chains.length} chains`
    default:
      return `${execution.chains.reduce((total, chain) => total + chain.tasks.length, 0)} tasks, by target and runner`
  }
}

/**
 * The run as its matrix, told in steps over a honeycomb of the workspace's projects, the most depended on first: the projects that
 * changed light up, the change sweeps the honeycomb and lights what it reaches, then the run is spread over its runners, the
 * honeycomb once for each, and at last over its targets. The steps play once and can be walked by hand; a reader who asked for less
 * motion is shown the honeycomb already lit.
 * @param props - See {@link MatrixViewProps}.
 * @param props.execution
 * @param props.still
 * @returns The view
 */
export const MatrixView = memo(function MatrixView({ execution, still }: MatrixViewProps) {
  const wrapper = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const graph = useGraph()
  const down = width < NARROW
  const hive = useMemo(
    () => buildHive(execution, graph.document, down ? min(7, max(4, floor(width / 52))) : 5),
    [execution, graph.document, down, width]
  )
  const matrix = useMemo(() => taskMatrix(execution.chains.flatMap((chain) => [...chain.tasks])), [execution])
  const steps = hive.counts.changed + hive.counts.reached > 0 ? SELECTED_STEPS : PLANNED_STEPS
  // why: minus one is the honeycomb appearing, before the first step
  const [step, setStep] = useState(-1)
  const [playing, setPlaying] = useState(true)
  const ready = graph.settled && width > 0
  const entry = steps[step] ?? null

  useLayoutEffect(() => {
    const element = wrapper.current
    if (element === null) return
    const observer = new ResizeObserver((entries) => {
      for (const observed of entries) setWidth(round(observed.contentRect.width))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!ready) return
    if (still) {
      // why: with less motion nothing plays, so the honeycomb opens on the step that has it fully lit
      if (step === -1) setStep(steps.findIndex((candidate) => candidate.key === 'reached' || candidate.key === 'planned'))
      return
    }
    if (!playing) return
    const dwell = step === -1 ? ENTER_MS + hive.nodes.length * ENTER_STEP_MS : (steps[step]?.dwellMs ?? null)
    if (dwell === null) {
      setPlaying(false)
      return
    }
    const timer = setTimeout(() => setStep(step + 1), dwell)
    return () => clearTimeout(timer)
  }, [ready, still, playing, step, steps, hive.nodes.length])

  const onHive = entry === null || entry.key === 'changed' || entry.key === 'reached' || entry.key === 'planned'
  const geometry = hiveGeometry(hive.extent, width, down, down ? 56 : 60, 330)
  const ended = step === steps.length - 1
  return (
    <div ref={wrapper} className="ci-explorer mt-3">
      {!ready ? (
        <p aria-busy="true" className="py-24 text-center text-xs text-slate-400 dark:text-slate-500">
          Reading the workspace
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <div role="group" aria-label="Steps" className="flex">
              {steps.map((candidate, index) => (
                <button
                  key={candidate.key}
                  type="button"
                  aria-current={index === step ? 'step' : undefined}
                  onClick={() => {
                    setStep(index)
                    setPlaying(false)
                  }}
                  className={`relative px-2.5 pt-1 pb-2 text-xs ${
                    index === step
                      ? 'font-medium text-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {candidate.label}
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-1 bottom-0.5 h-0.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
                  >
                    <span
                      key={`${step}:${playing}`}
                      className="ci-step-fill block h-full bg-slate-900 dark:bg-white"
                      data-state={
                        index < step
                          ? 'done'
                          : index > step
                            ? 'ahead'
                            : playing && !still && candidate.dwellMs !== null
                              ? 'running'
                              : 'done'
                      }
                      style={{ animationDuration: `${candidate.dwellMs ?? 0}ms` }}
                    />
                  </span>
                </button>
              ))}
            </div>
            {still ? null : (
              <button
                type="button"
                onClick={() => {
                  if (!playing && ended) setStep(-1)
                  setPlaying(!playing)
                }}
                aria-label={playing ? 'Pause the steps' : ended ? 'Play the steps again' : 'Play the steps'}
                title={playing ? 'Pause' : ended ? 'Play again' : 'Play'}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <svg
                  viewBox="0 0 16 16"
                  className="h-3 w-3"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d={playing ? 'M5.5 3.5v9 M10.5 3.5v9' : ended ? 'M13 8a5 5 0 1 1-1.5-3.6 M13 2.5v3h-3' : 'M5 3.5l7 4.5-7 4.5z'} />
                </svg>
              </button>
            )}
          </div>
          <p role="status" className="mt-1.5 text-sm text-slate-700 dark:text-slate-300">
            {captionOf(entry?.key ?? null, hive, execution, down)}
          </p>
          <div className="mt-4" style={{ minHeight: down ? undefined : geometry.height + 28 }}>
            {onHive ? (
              <>
                <HiveDrawing
                  hive={hive}
                  geometry={geometry}
                  lit={entry === null ? 'none' : entry.key === 'changed' ? 'changed' : 'all'}
                  sweeping={!still && entry !== null && entry.key !== 'changed'}
                  ringing={!still && entry?.key === 'changed'}
                />
                <ul className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  {LEGEND.filter(([reach]) => hive.counts[reach] > 0).map(([reach, label]) => (
                    <li key={reach} className="inline-flex items-center gap-1.5">
                      <span className="ci-hive-key" data-reach={reach} />
                      {label}
                    </li>
                  ))}
                </ul>
              </>
            ) : entry.key === 'runners' ? (
              <RunnersPane execution={execution} hive={hive} geometry={hiveGeometry(hive.extent, (width - 16) / 3, down, 22, 130)} />
            ) : (
              <TasksPane environments={execution.lanes.map((lane) => lane.environment)} matrix={matrix} />
            )}
          </div>
        </>
      )}
    </div>
  )
})
