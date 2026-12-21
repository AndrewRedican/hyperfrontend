'use client'

import type { Execution } from '@/lib/ci/execution'
import type { BrowserQuery } from '@/lib/ci/run-browser'
import type { TaskRef } from './task-detail'
import { forgetEarlierSources } from '@/host/forget'
import { useExecution } from '@/host/use-execution'
import { useHistory } from '@/host/use-history'
import { useRuns } from '@/host/use-runs'
import { useSoughtRun } from '@/host/use-sought-run'
import { estimateRun } from '@/lib/ci/estimate'
import { DEFAULT_QUERY, newestRun } from '@/lib/ci/run-browser'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { clearInterval, setInterval } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { MatrixView } from './matrix-view'
import { ProjectView } from './project-view'
import { ReadFailure } from './read-failure'
import { RunBrowser } from './run-browser'
import { RunHeader } from './run-header'
import { AttemptPending, PlanPending, SoughtRunState } from './run-states'
import { TaskDetail } from './task-detail'
import { TimelineView } from './timeline-view'
import { useReducedMotion } from './use-reduced-motion'
import { useVisible } from './use-visible'

/** How the selected execution is shown. */
type View = 'projects' | 'timeline' | 'matrix'

/** One view of the execution. */
interface ViewEntry {
  /** The view */
  key: View
  /** Its tab label */
  label: string
  /** What it answers, for a tooltip */
  title: string
}

/** The views in the order of their tabs, with what each answers. */
const VIEWS: readonly ViewEntry[] = [
  { key: 'projects', label: 'Projects', title: 'Each project once, with its chain on every runner' },
  { key: 'timeline', label: 'Timeline', title: 'When each task ran, on which runner, beside what else' },
  { key: 'matrix', label: 'Matrix', title: 'How the plan spread the work over the runners' },
]

/** How often the relative times are brought up to date while nothing on the page moves, in milliseconds. */
const IDLE_TICK_MS = 30_000

/** The prefix of the run id in the page's fragment. */
const HASH_PREFIX = '#run-'

/** The run a reader chose, and the attempt when they chose one; without one the newest is shown, whichever that comes to be. */
interface Choice {
  /** The run id */
  id: number
  /** The attempt, or null for the newest */
  attempt: number | null
}

/**
 * The run, and the attempt if any, the page's fragment names: `#run-<id>` or `#run-<id>-<attempt>`.
 * @returns The choice, or null
 */
function choiceFromHash(): Choice | null {
  const hash = window.location.hash
  if (!hash.startsWith(HASH_PREFIX)) return null
  const [run = '', chosenAttempt] = hash.slice(HASH_PREFIX.length).split('-')
  const id = parseInt(run, 10)
  const attempt = chosenAttempt === undefined ? null : parseInt(chosenAttempt, 10)
  return id > 0 ? { id, attempt: attempt !== null && attempt > 0 ? attempt : null } : null
}

/**
 * The pipeline explorer: the runs the run-state service lists in one browser, and the selected one, the newest by default, read
 * from the same service, followed while it runs, and drawn by project, as a timeline, or as the matrix that spread its work over
 * the runners. The service is the page's one source, so every state says what the page knows and what it could not read, and a
 * drawing the reads have stopped renewing says so. A run under way is estimated from the runs before it, anew at each read.
 * @returns The explorer
 */
export function PipelineExplorer() {
  const visible = useVisible()
  const [query, setQuery] = useState<BrowserQuery>(DEFAULT_QUERY)
  const [chosen, setChosen] = useState<Choice | null>(null)
  const [view, setView] = useState<View>('projects')
  const [selectedTask, setSelectedTask] = useState<TaskRef | null>(null)
  const [now, setNow] = useState(() => dateNow())
  const list = useRuns(visible)

  useEffect(() => {
    forgetEarlierSources()
    const fromHash = choiceFromHash()
    if (fromHash !== null) setChosen(fromHash)
  }, [])

  const selectedId = chosen?.id ?? newestRun(list.runs)?.id ?? null
  const listed = list.runs.find((run) => run.id === selectedId) ?? null
  // why: the list reaches the newest runs only, so a run the fragment names and the list lacks is asked of the service before the page says anything of it
  const sought = useSoughtRun(
    chosen !== null && listed === null && (list.readAt !== null || list.failure !== null) ? chosen.id : null,
    chosen?.attempt ?? null
  )
  const summary = listed ?? sought.summary
  // why: an attempt the fragment names but the run does not have falls back to the newest, as a run without a chosen attempt does
  const attempt =
    summary === null
      ? null
      : ((chosen?.id === summary.id ? summary.attempts.find((candidate) => candidate.attempt === chosen.attempt) : undefined) ??
        summary.attempts[summary.attempts.length - 1] ??
        null)
  const { refresh: refreshList } = list
  // why: the row of an attempt under way is as old as the last read of the list, so the read that finds the attempt ended sends the page back to the list at once
  const rowEnded = useRef(false)
  rowEnded.current = attempt?.status === 'completed'
  const onRead = useCallback(
    (execution: Execution) => {
      if (execution.status === 'completed' && !rowEnded.current) refreshList()
    },
    [refreshList]
  )
  const followed = useExecution(summary?.id ?? null, attempt?.attempt ?? null, visible, onRead)

  const shownAttempt = attempt?.attempt ?? null
  useEffect(() => {
    setSelectedTask(null)
  }, [selectedId, shownAttempt])

  const select = (id: number, chosenAttempt: number | null) => {
    setChosen({ id, attempt: chosenAttempt })
    window.history.replaceState(null, '', `${HASH_PREFIX}${id}${chosenAttempt === null ? '' : `-${chosenAttempt}`}`)
  }
  const execution = followed.execution
  const running = execution !== null && execution.status !== 'completed'
  const { runs } = list
  // why: the clock is read each second only while something on the page counts seconds: a run under way or queued, or a read not yet answered
  const lively =
    running ||
    list.readAt === null ||
    (summary !== null && execution === null) ||
    list.queued.length > 0 ||
    runs.some((run) => run.status !== 'completed')
  useEffect(() => {
    if (!visible) return
    setNow(dateNow())
    const timer = setInterval(() => setNow(dateNow()), lively ? 1000 : IDLE_TICK_MS)
    return () => clearInterval(timer)
  }, [visible, lively])
  // why: the pull request workflow cancels a run when a later push to the same pull request starts another, so the next run of the branch is the reason a cancelled one exists no further
  const successor = useMemo(() => {
    if (
      summary === null ||
      summary.kind !== 'pull-request' ||
      summary.outcome !== 'cancelled' ||
      (summary.branch === null && summary.pr === null)
    )
      return null
    const sameChange = (run: (typeof runs)[number]): boolean =>
      summary.pr !== null ? run.pr === summary.pr : run.branch === summary.branch
    const later = runs.filter((run) => run.workflow === 'pr' && sameChange(run) && run.at > summary.at)
    return later.reduce<(typeof later)[number] | null>((first, run) => (first === null || run.at < first.at ? run : first), null)
  }, [runs, summary])
  // why: the runs behind an estimate are read only when one is on show: for a run under way, or for the usual duration of a task someone selected
  const past = useHistory(list.runs, summary, running || (execution !== null && selectedTask !== null))
  const estimate = useMemo(() => (execution === null ? null : estimateRun(execution, past.history)), [execution, past.history])
  const still = useReducedMotion()
  // why: nothing about a run that has ended moves with the clock, so its views are spared the tick
  const clock = running ? now : (execution?.readAt ?? now)
  const newest = newestRun(list.runs)
  return (
    <div className="ci-explorer">
      <RunBrowser
        runs={list.runs}
        queued={list.queued}
        selected={summary === null || attempt === null ? null : { id: summary.id, attempt: attempt.attempt }}
        onSelect={select}
        query={query}
        onQuery={setQuery}
        readAt={list.readAt}
        failure={list.failure}
        askedAt={list.askedAt}
        now={now}
        onRefresh={list.refresh}
      />
      {chosen === null || listed !== null ? null : (
        <SoughtRunState
          id={chosen.id}
          pending={sought.pending}
          onRetry={sought.retry}
          onNewest={newest === null ? null : () => select(newest.id, null)}
        />
      )}
      {summary === null || attempt === null ? null : (
        <>
          <RunHeader
            summary={summary}
            attempt={attempt}
            execution={execution}
            now={now}
            onAttempt={(next) => select(summary.id, next)}
            successor={successor}
            onRun={(id) => select(id, null)}
            onTask={(task) => {
              setSelectedTask(task)
              // why: the matrix draws no task panel, so a task opened from the header is read beside its project instead
              if (view === 'matrix') setView('projects')
            }}
          />
          {execution === null || estimate === null ? (
            <AttemptPending summary={summary} attempt={attempt} followed={followed} now={now} />
          ) : execution.chains.length === 0 ? (
            <PlanPending execution={execution} planned={summary.plan} planFailure={followed.planFailure} now={now} />
          ) : (
            <>
              <div role="tablist" aria-label="View" className="mt-4 flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-700">
                {VIEWS.map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    role="tab"
                    aria-selected={view === entry.key}
                    title={entry.title}
                    onClick={() => setView(entry.key)}
                    className={`-mb-px border-b-2 px-3 py-1.5 text-sm ${
                      view === entry.key
                        ? 'border-slate-900 font-medium text-slate-900 dark:border-white dark:text-white'
                        : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
              {view === 'timeline' ? (
                <TimelineView
                  execution={execution}
                  selected={selectedTask}
                  onSelect={setSelectedTask}
                  onAttempt={(next) => select(summary.id, next)}
                />
              ) : view === 'projects' ? (
                <ProjectView
                  execution={execution}
                  selected={selectedTask}
                  onSelect={setSelectedTask}
                  estimate={estimate}
                  history={past.state}
                  now={clock}
                  still={still}
                />
              ) : (
                <MatrixView key={`${execution.run.id}/${execution.run.attempt}`} execution={execution} still={still} />
              )}
              {view === 'matrix' ? null : (
                <TaskDetail
                  execution={execution}
                  selected={selectedTask}
                  onSelect={setSelectedTask}
                  estimate={estimate}
                  history={past.state}
                  now={clock}
                />
              )}
            </>
          )}
          <ReadFailure readAt={execution?.readAt ?? null} failure={followed.failure} now={now} onRefresh={followed.refresh} />
        </>
      )}
    </div>
  )
}
