'use client'

import type { PollPace } from '@/host/pace'
import type { AttemptSummary, BrowserQuery, RunFilter, RunSummary, SortKey } from '@/lib/ci/run-browser'
import { RUNS_PAGE } from '@/host/pages'
import { STATE_NAME, STATE_POLL_MS } from '@/host/run-state/client'
import { formatAgo, formatClock, formatCountdown, formatDuration, formatRough, formatWhen, shortSha } from '@/lib/ci/pipeline-view'
import { PAGE_SIZE, durationOf, queryRuns, runRef } from '@/lib/ci/run-browser'
import { ENVIRONMENT_LABEL } from '@/lib/ci/vocabulary'
import { commitPage } from '@/lib/repository'
import { Fragment, useMemo, useState } from 'react'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { Placeholder } from '../placeholder'
import { ExternalLink, Inapplicable, KindIcon, OsIcon, StateMark, Unread, kindTitle, stateOfRun } from './marks'
import { READS_AGAIN, waitingDetail } from './run-states'

/** Which attempt of which run is on show. */
export interface Selection {
  /** The run id */
  id: number
  /** The attempt */
  attempt: number
}

/** Props for {@link RunBrowser}. */
export interface RunBrowserProps {
  /** Every run known */
  runs: readonly RunSummary[]
  /** The run and attempt on show, or null */
  selected: Selection | null
  /** Selects a run, and one of its attempts or, with null, its newest */
  onSelect: (id: number, attempt: number | null) => void
  /** What the browser shows */
  query: BrowserQuery
  /** Changes what it shows */
  onQuery: (query: BrowserQuery) => void
  /** When the run-state service last answered the list, or null before it has */
  readAt: number | null
  /** Why the last read of the list failed, or null */
  failure: string | null
  /** When the read of the list under way was asked, or null while none is */
  askedAt: number | null
  /** When the list is read next, or null while a read is under way */
  pace: PollPace | null
  /** The current time, for the relative times */
  now: number
  /** Reads the list again now */
  onRefresh: () => void
}

/** A column of the table. */
interface Column {
  /** What it orders by, or null when it orders by nothing */
  key: SortKey | null
  /** Its heading */
  label: string
  /** What the column holds, for a tooltip */
  title: string
  /** Classes for its cells */
  className: string
}

/** A filter of the rows. */
interface Filter {
  /** Which rows it keeps */
  key: RunFilter
  /** Its label */
  label: string
}

/** The columns, with the key each orders by. */
const COLUMNS: readonly Column[] = [
  { key: 'outcome', label: 'State', title: 'Where the newest attempt stands', className: 'w-14 text-center' },
  { key: null, label: 'Run', title: 'What the run is for, and its number in its own workflow', className: '' },
  { key: 'at', label: 'Started', title: 'When the newest attempt started', className: '' },
  { key: 'tasks', label: 'Scope', title: 'The runners, chains and tasks the run planned', className: '' },
  { key: 'duration', label: 'Took', title: 'How long the newest attempt took', className: 'text-right' },
]

/** The filters, in order. */
const FILTERS: readonly Filter[] = [
  { key: 'all', label: 'All' },
  { key: 'failed', label: 'Needs attention' },
  { key: 'active', label: 'Running' },
  { key: 'pr', label: 'Pull requests' },
  { key: 'ci', label: 'Main' },
]

/**
 * What an attempt stands as, in a few words for a tooltip.
 * @param attempt - The attempt
 * @returns The words
 */
function describeState(attempt: AttemptSummary): string {
  if (attempt.status !== 'completed') return attempt.status === 'queued' ? 'queued' : 'running'
  return attempt.outcome ?? attempt.conclusion ?? 'completed'
}

/**
 * What an attempt after the first re-executed.
 * @param run - The run
 * @param attempt - The attempt
 * @returns `first attempt`, `reran Linux`, `reran every job` or `rerun`
 */
function describeAttempt(run: RunSummary, attempt: AttemptSummary): string {
  if (attempt.attempt === 1) return 'first attempt'
  const executed = attempt.executed
  if (executed === null) return 'rerun'
  const planned = run.plan?.environments ?? null
  if (planned !== null && executed.length >= planned.length) return 'reran every job'
  if (executed.length === 0) return 'reran no runner'
  return `reran ${executed.map((environment) => ENVIRONMENT_LABEL[environment]).join(', ')}`
}

/** Props for {@link Took}. */
interface TookProps {
  /** The attempt */
  attempt: AttemptSummary
  /** The current time */
  now: number
}

/**
 * How long an attempt took: its duration, how long it has run so far, or why neither is known.
 * @param props - See {@link TookProps}.
 * @param props.attempt
 * @param props.now
 * @returns The cell's content
 */
function Took({ attempt, now }: TookProps) {
  const duration = durationOf(attempt)
  if (duration !== null) return <>{formatDuration(duration)}</>
  if (attempt.status === 'queued') return <Inapplicable reason="The attempt has not started" />
  if (attempt.status === 'in_progress')
    return attempt.startedAt === null ? <>running</> : <span title="Still running">{formatRough(now - attempt.startedAt)} so far</span>
  return <Unread reason="The run state holds no end for this attempt." />
}

/** Props for {@link Scope}. */
interface ScopeProps {
  /** The run */
  run: RunSummary
}

/**
 * What a run planned: its runners, chains and tasks, how far a followed run has come, or why the plan is not here.
 * @param props - See {@link ScopeProps}.
 * @param props.run
 * @returns The cell's content
 */
function Scope({ run }: ScopeProps) {
  const plan = run.plan
  if (plan === null)
    return <Unread reason={run.status === 'completed' ? 'The run ended without writing a plan.' : 'The run has written no plan yet.'} />
  const progress = run.attempts[run.attempts.length - 1]?.progress ?? null
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="inline-flex gap-0.5 text-slate-500 dark:text-slate-400">
        {plan.environments.map((environment) => (
          <OsIcon key={environment} environment={environment} className="h-3 w-3" />
        ))}
      </span>
      <span title={progress === null ? undefined : `${progress.ended} of ${progress.total} tasks have ended`}>
        {plan.chains} chains · {progress === null ? plan.tasks : `${progress.ended}/${progress.total}`} tasks
        {/* why: a full run is everything by definition, so the word is kept for a run that was not meant to be one */}
        {plan.mode === 'all' && run.kind !== 'full' ? ' · everything' : ''}
      </span>
    </span>
  )
}

/** Props for {@link Started}. */
interface StartedProps {
  /** When, or null */
  at: number | null
  /** The current time */
  now: number
}

/**
 * When an attempt started, or that it is not known.
 * @param props - See {@link StartedProps}.
 * @param props.at
 * @param props.now
 * @returns The cell's content
 */
function Started({ at, now }: StartedProps) {
  if (at === null) return <Unread reason="The run state holds no start for this attempt." />
  return <span title={formatWhen(at)}>{formatAgo(at, now)}</span>
}

/**
 * The runs as a compact browser: ten at a time, newest first, each named for what it is and
 * numbered in its own workflow, ordered by a column, narrowed by a filter or a search. A run that
 * was started again opens into its attempts, each of which can be put on show.
 * @param props - See {@link RunBrowserProps}.
 * @param props.runs
 * @param props.selected
 * @param props.onSelect
 * @param props.query
 * @param props.onQuery
 * @param props.readAt
 * @param props.failure
 * @param props.askedAt
 * @param props.pace
 * @param props.now
 * @param props.onRefresh
 * @returns The browser
 */
export function RunBrowser({ runs, selected, onSelect, query, onQuery, readAt, failure, askedAt, pace, now, onRefresh }: RunBrowserProps) {
  const page = useMemo(() => queryRuns(runs, query), [runs, query])
  // why: a run opens by itself while one of its several attempts is on show, and stays as the reader last left it
  const [toggled, setToggled] = useState<ReadonlyMap<number, boolean>>(() => createMap())
  const sortBy = (key: SortKey) => onQuery({ ...query, sort: key, descending: query.sort === key ? !query.descending : true, page: 0 })
  if (runs.length === 0 && failure !== null)
    return (
      <Placeholder
        state="error"
        motif="pipeline"
        title="The run state could not be read"
        detail={`${failure}${readAt === null ? '' : ` It last answered ${formatClock(readAt)}, with no run.`} ${READS_AGAIN}`}
        onRetry={onRefresh}
      >
        This page reads the pipeline from one service, the run state at {STATE_NAME}, and has no other source, so it can say nothing about
        the pipeline until that answers. The runs themselves are on <ExternalLink href={RUNS_PAGE}>GitHub Actions</ExternalLink>.
      </Placeholder>
    )
  if (runs.length === 0 && readAt === null)
    return <Placeholder state="loading" motif="pipeline" title="Listing the runs" detail={waitingDetail(askedAt, now)} />
  if (runs.length === 0)
    return (
      <Placeholder
        state="empty"
        motif="pipeline"
        title="The run state holds no run yet"
        detail="A run appears here once its plan job starts."
        onRetry={onRefresh}
        retryLabel="Read now"
      >
        Read {formatClock(readAt ?? now)}. The list is read again every {STATE_POLL_MS / 1000} s.
      </Placeholder>
    )
  return (
    <section aria-label="Runs" className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Filter" className="flex flex-wrap gap-1">
          {FILTERS.map((filter) => (
            <button
              key={filter.key}
              type="button"
              aria-pressed={query.filter === filter.key}
              onClick={() => onQuery({ ...query, filter: filter.key, page: 0 })}
              className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                query.filter === filter.key
                  ? 'border-slate-400 bg-slate-100 text-slate-900 dark:border-slate-500 dark:bg-slate-800 dark:text-white'
                  : 'border-slate-200 text-slate-500 hover:border-slate-300 dark:border-slate-700 dark:text-slate-400 dark:hover:border-slate-600'
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={query.text}
          onChange={(event) => onQuery({ ...query, text: event.target.value, page: 0 })}
          placeholder="#pull request, commit, branch…"
          aria-label="Search runs"
          className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-900 sm:max-w-56 dark:border-slate-600 dark:bg-slate-900 dark:text-white"
        />
        <span className="ml-auto inline-flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>{page.total === runs.length ? `${runs.length} runs` : `${page.total} of ${runs.length} runs`}</span>
          <button
            type="button"
            onClick={onRefresh}
            title="Read the list of runs again now"
            aria-label="Read the list of runs again now"
            className="rounded border border-slate-300 px-1.5 leading-5 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
          >
            ↻
          </button>
        </span>
      </div>
      {failure === null || readAt === null ? null : (
        <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-300">
          The list is as of {formatClock(readAt)}, {formatAgo(readAt, now)}: every read of the run state since has failed. {failure} A run
          started since is not shown. {READS_AGAIN}
        </p>
      )}
      <div className="mt-2 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
        <table className="w-full table-fixed text-left text-sm">
          <colgroup>
            <col className="w-10 sm:w-14" />
            <col />
            <col className="hidden sm:table-column sm:w-24" />
            <col className="hidden sm:table-column sm:w-52" />
            <col className="hidden sm:table-column sm:w-24" />
            <col className="w-20 sm:w-32" />
          </colgroup>
          <thead className="hidden bg-slate-50 text-xs text-slate-500 sm:table-header-group dark:bg-slate-800 dark:text-slate-400">
            <tr>
              {COLUMNS.map((column) => (
                <th
                  key={column.label}
                  scope="col"
                  title={column.title}
                  className={`px-2 py-1.5 font-medium ${column.className}`}
                  aria-sort={
                    column.key === null ? undefined : query.sort === column.key ? (query.descending ? 'descending' : 'ascending') : 'none'
                  }
                >
                  {column.key === null ? (
                    column.label
                  ) : (
                    <button
                      type="button"
                      onClick={() => sortBy(column.key as SortKey)}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      {column.label}
                      <span aria-hidden="true" className={query.sort === column.key ? '' : 'opacity-30'}>
                        {query.sort === column.key && !query.descending ? '↑' : '↓'}
                      </span>
                    </button>
                  )}
                </th>
              ))}
              <th scope="col" className="px-2 py-1.5 text-right font-medium">
                Links
              </th>
            </tr>
          </thead>
          <tbody>
            {page.rows.map((run) => {
              const isSelected = run.id === selected?.id
              const last = run.attempts[run.attempts.length - 1] as AttemptSummary
              const several = run.attempts.length > 1
              const open = several && (toggled.get(run.id) ?? isSelected)
              const trigger = run.kind !== 'full' || run.actor === null ? null : run.scheduled ? 'weekly' : `by ${run.actor}`
              return (
                <Fragment key={run.id}>
                  <tr
                    aria-selected={isSelected}
                    onClick={() => onSelect(run.id, null)}
                    className={`cursor-pointer border-t border-slate-200 dark:border-slate-700 ${
                      isSelected ? 'bg-primary-50 dark:bg-primary-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <td className="px-2 py-1.5 text-center align-middle">
                      <StateMark
                        state={stateOfRun(run.status, run.outcome ?? run.conclusion)}
                        of={`${kindTitle(run)}, ${runRef(run)}${several ? `, attempt ${run.attempt}` : ''}, ${describeState(last)}`}
                      />
                    </td>
                    <td className="px-2 py-1.5 align-middle">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="text-slate-500 dark:text-slate-400">
                          <KindIcon kind={run.kind} />
                        </span>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            onSelect(run.id, null)
                          }}
                          aria-current={isSelected ? 'true' : undefined}
                          className={`shrink-0 text-left font-medium whitespace-nowrap ${isSelected ? 'text-slate-900 dark:text-white' : 'text-slate-800 dark:text-slate-200'}`}
                        >
                          {kindTitle(run)}
                        </button>
                        {trigger === null ? null : <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">{trigger}</span>}
                        <span
                          className="shrink-0 font-mono text-[11px] whitespace-nowrap text-slate-500 dark:text-slate-400"
                          title={`Run ${run.number} of the ${run.workflow === 'pr' ? 'pr' : 'ci'} workflow, which counts its own runs. Run id ${run.id}.`}
                        >
                          {runRef(run)}
                        </span>
                        {several ? (
                          <button
                            type="button"
                            aria-expanded={open}
                            aria-label={`${run.attempts.length} attempts; ${open ? 'hide' : 'show'} them`}
                            title={`The run was started ${run.attempts.length} times. ${open ? 'Hide' : 'Show'} its attempts.`}
                            onClick={(event) => {
                              event.stopPropagation()
                              setToggled((current) => createMap([...current, [run.id, !open] as const]))
                            }}
                            className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-slate-300 px-1.5 text-[11px] leading-4 text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <span aria-hidden="true">↻</span>
                            {run.attempts.length}
                            <span aria-hidden="true">{open ? '▾' : '▸'}</span>
                          </button>
                        ) : null}
                        {run.title === null || run.kind === 'push' ? null : (
                          <span className="hidden min-w-0 truncate text-xs text-slate-500 lg:inline dark:text-slate-400" title={run.title}>
                            {run.title}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 sm:hidden dark:text-slate-400">
                        <Started at={run.startedAt ?? (run.at === 0 ? null : run.at)} now={now} /> · <Took attempt={last} now={now} />
                        {run.plan === null ? null : ` · ${run.plan.tasks} tasks`}
                      </div>
                    </td>
                    <td className="hidden px-2 py-1.5 align-middle text-xs text-slate-600 sm:table-cell dark:text-slate-400">
                      <Started at={run.startedAt ?? (run.at === 0 ? null : run.at)} now={now} />
                    </td>
                    <td className="hidden px-2 py-1.5 align-middle text-xs text-slate-600 sm:table-cell dark:text-slate-400">
                      <Scope run={run} />
                    </td>
                    <td className="hidden px-2 py-1.5 text-right align-middle text-xs tabular-nums text-slate-600 sm:table-cell dark:text-slate-400">
                      <Took attempt={last} now={now} />
                    </td>
                    <td className="px-2 py-1.5 text-right align-middle text-xs whitespace-nowrap">
                      <span className="inline-flex flex-col items-end gap-0.5 font-mono sm:flex-row sm:items-center sm:gap-2">
                        {run.url === '' ? (
                          <Inapplicable reason="The run wrote no address of its own page" />
                        ) : (
                          <ExternalLink href={run.url} title={`${runRef(run)} on GitHub Actions`}>
                            run
                          </ExternalLink>
                        )}
                        <ExternalLink href={commitPage(run.sha)} title={`Commit ${run.sha}`}>
                          {shortSha(run.sha)}
                        </ExternalLink>
                      </span>
                    </td>
                  </tr>
                  {open
                    ? [...run.attempts].reverse().map((attempt) => {
                        const shown = isSelected && selected?.attempt === attempt.attempt
                        return (
                          <tr
                            key={attempt.attempt}
                            aria-selected={shown}
                            onClick={() => onSelect(run.id, attempt.attempt)}
                            className={`cursor-pointer border-t border-dashed border-slate-200 text-xs dark:border-slate-700 ${
                              shown
                                ? 'bg-primary-50 dark:bg-primary-950/40'
                                : 'bg-slate-50/60 hover:bg-slate-100/70 dark:bg-slate-800/30 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <td className="px-2 py-1 text-center align-middle">
                              <StateMark
                                state={stateOfRun(attempt.status, attempt.outcome ?? attempt.conclusion)}
                                of={`attempt ${attempt.attempt}, ${describeState(attempt)}`}
                                size={12}
                              />
                            </td>
                            <td className="px-2 py-1 align-middle">
                              <div className="flex min-w-0 items-center gap-1.5 pl-5">
                                <button
                                  type="button"
                                  aria-current={shown ? 'true' : undefined}
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    onSelect(run.id, attempt.attempt)
                                  }}
                                  className={`shrink-0 whitespace-nowrap ${shown ? 'font-medium text-slate-900 dark:text-white' : 'text-slate-700 dark:text-slate-300'}`}
                                >
                                  Attempt {attempt.attempt}
                                </button>
                                <span className="min-w-0 truncate text-slate-500 dark:text-slate-400">
                                  {describeAttempt(run, attempt)}
                                  {attempt.attempt > 1 && attempt.actor !== null ? ` · by ${attempt.actor}` : ''}
                                </span>
                              </div>
                              <div className="mt-0.5 pl-5 text-slate-500 sm:hidden dark:text-slate-400">
                                <Started at={attempt.startedAt} now={now} /> · <Took attempt={attempt} now={now} />
                              </div>
                            </td>
                            <td className="hidden px-2 py-1 align-middle text-slate-600 sm:table-cell dark:text-slate-400">
                              <Started at={attempt.startedAt} now={now} />
                            </td>
                            <td className="hidden px-2 py-1 align-middle text-slate-500 sm:table-cell dark:text-slate-400">
                              {describeState(attempt)}
                            </td>
                            <td className="hidden px-2 py-1 text-right align-middle tabular-nums text-slate-600 sm:table-cell dark:text-slate-400">
                              <Took attempt={attempt} now={now} />
                            </td>
                            <td className="px-2 py-1 text-right align-middle font-mono whitespace-nowrap">
                              {run.url === '' ? null : (
                                <ExternalLink
                                  href={`${run.url}/attempts/${attempt.attempt}`}
                                  title={`Attempt ${attempt.attempt} on GitHub Actions`}
                                >
                                  attempt
                                </ExternalLink>
                              )}
                            </td>
                          </tr>
                        )
                      })
                    : null}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      {page.pages > 1 ? (
        <nav aria-label="Pages" className="mt-2 flex items-center justify-end gap-2 text-xs text-slate-600 dark:text-slate-400">
          <button
            type="button"
            disabled={page.page === 0}
            onClick={() => onQuery({ ...query, page: page.page - 1 })}
            className="rounded border border-slate-300 px-2 py-0.5 disabled:opacity-40 dark:border-slate-600"
          >
            Previous
          </button>
          <span>
            {page.page * PAGE_SIZE + 1}–{page.page * PAGE_SIZE + page.rows.length} of {page.total}
          </span>
          <button
            type="button"
            disabled={page.page >= page.pages - 1}
            onClick={() => onQuery({ ...query, page: page.page + 1 })}
            className="rounded border border-slate-300 px-2 py-0.5 disabled:opacity-40 dark:border-slate-600"
          >
            Next
          </button>
        </nav>
      ) : null}
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        From the run state. {readAt === null ? '' : `Read ${formatClock(readAt)}. `}
        {askedAt === null ? (pace === null ? '' : `Next read in ${formatCountdown(pace.at, now)}. `) : 'Reading now. '}A run appears here
        once its plan job starts.
      </p>
    </section>
  )
}
