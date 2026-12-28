'use client'

import type { Execution, ExecutionLane, StateCounts, TaskState } from '@/lib/ci/execution'
import type { Hive, MatrixCell } from '@/lib/ci/matrix'
import type { Environment } from '@/lib/ci/model'
import type { Category } from '@/lib/ci/vocabulary'
import type { HiveGeometry } from './hive'
import { formatDuration } from '@/lib/ci/pipeline-view'
import { AWAITED_JOB_LABEL, CATEGORY_LABEL, CHAIN_STATUS_LABEL, ENVIRONMENT_LABEL, STATE_COLOUR, STATE_LABEL } from '@/lib/ci/vocabulary'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { OsIcon, StateMark, TargetIcon, stateOfChain, stateOfRun } from './marks'

/** The states a bar shows, ended ones first. */
const BAR_STATES: readonly TaskState[] = ['success', 'failure', 'unended', 'skipped', 'cancelled', 'ready', 'blocked', 'queued', 'unknown']

/**
 * How long a runner took, or where it stands, in the fewest words.
 * @param lane - The runner's job
 * @returns `1h 53m`, `running`, `not reported yet`, or that an earlier attempt ran it
 */
function laneWords(lane: ExecutionLane): string {
  const duration = lane.startedAt !== null && lane.endedAt !== null ? formatDuration(lane.endedAt - lane.startedAt) : null
  if (lane.carried) return lane.ranIn === null ? 'carried over' : `from attempt ${lane.ranIn}`
  // why: a job is queued only while its run goes on and it has not reported, and whether it has started is more than the run state holds
  return duration ?? (lane.status === 'queued' ? AWAITED_JOB_LABEL : lane.status === 'running' ? 'running' : 'no end reported')
}

/** Props for {@link RunnersPane}. */
export interface RunnersPaneProps {
  /** The execution */
  execution: Execution
  /** The run on the honeycomb */
  hive: Hive
  /** How one runner's honeycomb is drawn */
  geometry: HiveGeometry
}

/**
 * The run spread over its runners: the same honeycomb once per runner, each project filled with where its chain stands there and
 * left hollow where the runner has none of it, so the projects only one runner takes show as the gaps in the others.
 * @param props - See {@link RunnersPaneProps}.
 * @param props.execution
 * @param props.hive
 * @param props.geometry
 * @returns The pane
 */
export function RunnersPane({ execution, hive, geometry }: RunnersPaneProps) {
  return (
    <div className="ci-hive-pane grid grid-cols-3 gap-x-2 gap-y-4">
      {execution.lanes.map((lane) => {
        const held = hive.nodes.filter((node) => node.chains[lane.environment] !== undefined)
        return (
          <figure key={lane.environment} className="flex min-w-0 flex-col items-center gap-2">
            <figcaption className="flex flex-col items-center gap-x-2 text-xs text-slate-600 sm:flex-row sm:items-baseline sm:justify-center dark:text-slate-400">
              <span className="inline-flex items-baseline gap-1.5 font-medium text-slate-900 dark:text-white">
                <StateMark
                  state={stateOfRun(lane.status, lane.complete ? lane.conclusion : lane.status === 'completed' ? 'incomplete' : null)}
                  of={`${ENVIRONMENT_LABEL[lane.environment]} job`}
                  size={12}
                  className="relative top-[2px]"
                />
                <OsIcon environment={lane.environment} className="h-3.5 w-3.5" named />
              </span>
              <span className="tabular-nums">{laneWords(lane)}</span>
            </figcaption>
            <svg
              width={geometry.width}
              height={geometry.height}
              role="img"
              aria-label={`${ENVIRONMENT_LABEL[lane.environment]}: ${held.length} of the run's projects have a chain here`}
              className="block overflow-visible"
            >
              {hive.nodes.map((node) => {
                const status = node.chains[lane.environment]
                const centre = geometry.at(node.cell)
                return (
                  <circle
                    key={node.name}
                    cx={centre.x}
                    cy={centre.y}
                    r={geometry.pitch * 0.38}
                    className={status === 'running' ? 'ci-pulse' : undefined}
                    fill={status === undefined ? 'none' : STATE_COLOUR[stateOfChain(status)]}
                    stroke={status === undefined ? 'var(--ci-line)' : 'none'}
                    fillOpacity={status === 'queued' ? 0.35 : 1}
                  >
                    <title>
                      {status === undefined
                        ? `${node.name}: no chain on ${ENVIRONMENT_LABEL[lane.environment]}`
                        : `${node.name}: ${CHAIN_STATUS_LABEL[status]}`}
                    </title>
                  </circle>
                )
              })}
            </svg>
            <p className="flex flex-col items-center gap-x-1.5 text-xs tabular-nums text-slate-500 sm:flex-row dark:text-slate-400">
              <span>{held.length} chains</span>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <span>
                {execution.chains.reduce((total, chain) => total + (chain.environment === lane.environment ? chain.tasks.length : 0), 0)}{' '}
                tasks
              </span>
            </p>
          </figure>
        )
      })}
    </div>
  )
}

/**
 * A cell in words.
 * @param counts - How its tasks stand
 * @param total - How many tasks
 * @returns `21 tasks: 20 succeeded, 1 failed`
 */
function wordCell(counts: StateCounts, total: number): string {
  const parts = BAR_STATES.filter((state) => counts[state] > 0).map((state) => `${counts[state]} ${STATE_LABEL[state]}`)
  return `${total} task${total === 1 ? '' : 's'}: ${parts.join(', ')}`
}

/** Props for {@link TasksPane}. */
export interface TasksPaneProps {
  /** The runners, in the order the page lists them */
  environments: readonly Environment[]
  /** The cells by category of target, then runner */
  matrix: readonly [Category, Map<Environment, MatrixCell>][]
}

/**
 * The run's tasks by category of target and runner: one bar per cell, as long as the cell has tasks and coloured by how they stand,
 * so the targets only one runner takes, and where a failure sits, show without reading a number.
 * @param props - See {@link TasksPaneProps}.
 * @param props.environments
 * @param props.matrix
 * @returns The pane
 */
export function TasksPane({ environments, matrix }: TasksPaneProps) {
  const most = matrix.reduce((largest, [, cells]) => max(largest, ...[...cells.values()].map((cell) => cell.total)), 1)
  return (
    <table className="ci-hive-pane mx-auto w-full max-w-3xl table-fixed border-separate border-spacing-x-3 border-spacing-y-1.5 text-xs">
      <caption className="sr-only">Tasks per category of target and runner</caption>
      <colgroup>
        <col className="w-24 sm:w-28" />
        {environments.map((environment) => (
          <col key={environment} />
        ))}
      </colgroup>
      <thead className="text-slate-600 dark:text-slate-400">
        <tr>
          <td />
          {environments.map((environment) => (
            <th key={environment} scope="col" className="pb-1 text-left font-medium">
              <OsIcon environment={environment} className="h-3.5 w-3.5" named />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {matrix.map(([category, cells]) => (
          <tr key={category}>
            <th scope="row" className="text-left font-normal text-slate-700 dark:text-slate-300" title={CATEGORY_LABEL[category]}>
              <span className="inline-flex items-center gap-1.5">
                <TargetIcon category={category} className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                {category}
              </span>
            </th>
            {environments.map((environment) => {
              const cell = cells.get(environment)
              if (cell === undefined)
                return (
                  <td key={environment} title={`no ${category} task on ${ENVIRONMENT_LABEL[environment]} in this run`}>
                    <span className="block h-px w-3 bg-slate-300 dark:bg-slate-600" />
                  </td>
                )
              return (
                <td key={environment} title={wordCell(cell.counts, cell.total)}>
                  <span className="flex items-center gap-1.5">
                    {/* why: the bar grows with its share of the longest and the room after the count takes the rest, so the count always follows its bar on one line */}
                    <span className="flex h-2 min-w-1 overflow-hidden rounded-full" style={{ flexGrow: cell.total / most, flexBasis: 0 }}>
                      {BAR_STATES.filter((state) => cell.counts[state] > 0).map((state) => (
                        <span
                          key={state}
                          className={state === 'ready' ? 'ci-pulse' : undefined}
                          style={{
                            width: `${(cell.counts[state] / cell.total) * 100}%`,
                            background: STATE_COLOUR[state],
                            opacity: state === 'queued' || state === 'blocked' || state === 'unknown' ? 0.3 : 1,
                          }}
                        />
                      ))}
                    </span>
                    <span className="w-5 shrink-0 tabular-nums text-slate-500 dark:text-slate-400">{cell.total}</span>
                    <span style={{ flexGrow: 1 - cell.total / most, flexBasis: 0 }} />
                  </span>
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
