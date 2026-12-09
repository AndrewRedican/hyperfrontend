'use client'

import type { Execution } from '@/lib/ci/execution'
import type { BrowserQuery } from '@/lib/ci/run-browser'
import type { TaskRef } from './task-detail'
import { useAttempts, usePlans } from '@/host/github/use-plans'
import { useExecution } from '@/host/use-execution'
import { useHistory } from '@/host/use-history'
import { useRuns } from '@/host/use-runs'
import { estimateRun } from '@/lib/ci/estimate'
import { DEFAULT_QUERY, attemptKey, newestRun, queryRuns, runRef } from '@/lib/ci/run-browser'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { clearInterval, setInterval } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { Placeholder } from '../placeholder'
import { MatrixView } from './matrix-view'
import { ProjectView } from './project-view'
import { RefreshStatus } from './refresh-status'
import { RunBrowser } from './run-browser'
import { RunHeader } from './run-header'
import { TaskDetail } from './task-detail'
import { TimelineView } from './timeline-view'
import { useReducedMotion } from './use-reduced-motion'
import { useVisible } from './use-visible'

/** How the selected execution is shown. */
type View = 'timeline' | 'projects' | 'matrix'

/** One view of the execution. */
interface ViewEntry {
  /** The view */
  key: View
  /** Its tab label */
  label: string
  /** What it answers, for a tooltip */
  title: string
}

/** The views, with what each answers. */
const VIEWS: readonly ViewEntry[] = [
  { key: 'timeline', label: 'Timeline', title: 'When each task ran, on which runner, beside what else' },
  { key: 'projects', label: 'Projects', title: 'Each project once, with its chain on every runner' },
  { key: 'matrix', label: 'Matrix', title: 'How the plan spread the work over the runners' },
]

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
 * The pipeline explorer: every run the run-state service, the records branch and GitHub know in
 * one browser, the selected one, the newest by default, read from the service, from its record or
 * through its check runs, followed while it runs, and drawn as a timeline, by project, or as the
 * matrix that spread its work over the runners. A run under way is estimated from the runs before
 * it, anew at each read.
 * @returns The explorer
 */
export function PipelineExplorer() {
  const visible = useVisible()
  const [token, setToken] = useState<string | null>(null)
  const [query, setQuery] = useState<BrowserQuery>(DEFAULT_QUERY)
  const [chosen, setChosen] = useState<Choice | null>(null)
  const [view, setView] = useState<View>('timeline')
  const [selectedTask, setSelectedTask] = useState<TaskRef | null>(null)
  const [now, setNow] = useState(() => dateNow())
  const onToken = useCallback((next: string | null) => setToken(next), [])
  const list = useRuns(token, visible)

  useEffect(() => {
    const fromHash = choiceFromHash()
    if (fromHash !== null) setChosen(fromHash)
  }, [])

  const selectedId = chosen?.id ?? newestRun(list.runs)?.id ?? null
  const summary = list.runs.find((run) => run.id === selectedId) ?? null
  // why: an attempt the fragment names but the run does not have falls back to the newest, as a run without a chosen attempt does
  const attempt =
    summary === null
      ? null
      : ((chosen?.id === summary.id ? summary.attempts.find((candidate) => candidate.attempt === chosen.attempt) : undefined) ??
        summary.attempts[summary.attempts.length - 1] ??
        null)
  const { refresh: refreshList, note } = list
  // why: the attempts this visit saw under way, so their completion, and only theirs, sends the page back to the list for the conclusion and the record
  const underWay = useRef(createSet<string>())
  const onRead = useCallback(
    (execution: Execution) => {
      // why: the list is told what every read learned, so a row never says less or other than the views of its run
      note(execution)
      if (execution.source === 'record') return
      const key = attemptKey(execution.run.id, execution.run.attempt)
      if (execution.status !== 'completed') underWay.current.add(key)
      else if (underWay.current.delete(key)) refreshList(true)
    },
    [note, refreshList]
  )
  const followed = useExecution(summary, attempt, summary === null ? null : (list.listed.get(summary.id) ?? null), token, visible, onRead)

  useEffect(() => {
    if (!visible) return
    const timer = setInterval(() => setNow(dateNow()), 1000)
    return () => clearInterval(timer)
  }, [visible])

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
  const shownRows = useMemo(() => queryRuns(list.runs, query).rows, [list.runs, query])
  // why: the plans of the rows on show are read only once the selected run has been, and never beside a run followed live, whose reads the hour's requests are for
  usePlans(shownRows, list.listed, execution !== null && !running, token, list.notePlan)
  useAttempts(summary, token, list.noteAttempt)
  // why: the records behind an estimate are read only when one is on show: for a run under way, or for the usual duration of a task someone selected
  const past = useHistory(list.runs, summary, running || (execution !== null && selectedTask !== null))
  const estimate = useMemo(() => (execution === null ? null : estimateRun(execution, past.history)), [execution, past.history])
  const still = useReducedMotion()
  // why: nothing about a run that has ended moves with the clock, so its views are spared the tick
  const clock = running ? now : (execution?.readAt ?? now)
  const missing = chosen !== null && list.runs.length > 0 && summary === null && list.listPending === null && list.indexPending === null
  return (
    <div className="ci-explorer">
      <RunBrowser
        runs={list.runs}
        selected={summary === null || attempt === null ? null : { id: summary.id, attempt: attempt.attempt }}
        onSelect={select}
        query={query}
        onQuery={setQuery}
        indexPending={list.indexPending}
        listPending={list.listPending}
        readAt={list.readAt}
        now={now}
        onRefresh={() => list.refresh(true)}
      />
      {missing ? (
        <Placeholder
          state="empty"
          motif="pipeline"
          title={`Run ${chosen.id} is not among the runs this page knows`}
          detail="It may be older than the records kept, or of another workflow."
          onRetry={() => select(newestRun(list.runs)?.id ?? 0, null)}
        />
      ) : null}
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
          />
          {execution === null ? (
            <Placeholder
              state={followed.pending?.state ?? 'loading'}
              motif="pipeline"
              title={
                followed.pending?.state === 'error'
                  ? `Attempt ${attempt.attempt} of ${runRef(summary)} could not be read`
                  : followed.pending?.state === 'empty'
                    ? `Attempt ${attempt.attempt} of ${runRef(summary)} has nothing to show yet`
                    : `Reading ${runRef(summary)}${summary.attempts.length > 1 ? `, attempt ${attempt.attempt}` : ''}`
              }
              detail={followed.pending?.detail ?? null}
              onRetry={followed.pending?.state === 'error' ? followed.refresh : null}
            />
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
              {execution.chains.length === 0 || estimate === null ? (
                <Placeholder
                  state={execution.status === 'completed' ? 'empty' : 'loading'}
                  motif="pipeline"
                  title={execution.status === 'completed' ? 'This run published no plan' : 'Waiting for the plan'}
                />
              ) : view === 'timeline' ? (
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
                <MatrixView execution={execution} />
              )}
              {view === 'matrix' || estimate === null ? null : (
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
          <RefreshStatus
            readAt={execution?.readAt ?? null}
            pace={followed.pace}
            recorded={execution?.source === 'record'}
            failure={followed.failure}
            now={now}
            onRefresh={followed.refresh}
            onToken={onToken}
          />
        </>
      )}
    </div>
  )
}
