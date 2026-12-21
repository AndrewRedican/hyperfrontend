'use client'

import type { BrowserQuery, RunFilter, RunSummary, SortKey } from '@/lib/ci/run-browser'
import type { Selection } from './run-rows'
import { RUNS_PAGE } from '@/host/pages'
import { STATE_IDLE_POLL_MS, STATE_NAME } from '@/host/run-state/client'
import { formatAgo, formatClock } from '@/lib/ci/pipeline-view'
import { queryRuns, supersededRuns } from '@/lib/ci/run-browser'
import { Fragment, useMemo, useState } from 'react'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { Placeholder } from '../placeholder'
import { ExternalLink } from './marks'
import { QueuedRow, RunRow } from './run-rows'
import { READS_AGAIN, waitingDetail } from './run-states'

/** Props for {@link RunBrowser}. */
export interface RunBrowserProps {
  /** Every run known */
  runs: readonly RunSummary[]
  /** The runs the host has queued that the list does not hold yet, newest first */
  queued: readonly RunSummary[]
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
 * The runs as a compact browser: ten changes at a time, newest first, each run named for what it is and numbered in its own
 * workflow, ordered by a column, narrowed by a filter or a search. The runs of one change, the checks of a pull request and the run
 * of its merge, are one stack: the newest stands for it, the ones it supersedes are hidden under it until it is activated, and are
 * drawn fainter once shown. A run that was started again opens into its attempts, each of which can be put on show. The runs the
 * host has queued and that have not started stand above every page, whatever the order, filter or search, each leading to its page
 * on the host.
 * @param props - See {@link RunBrowserProps}.
 * @param props.runs
 * @param props.queued
 * @param props.selected
 * @param props.onSelect
 * @param props.query
 * @param props.onQuery
 * @param props.readAt
 * @param props.failure
 * @param props.askedAt
 * @param props.now
 * @param props.onRefresh
 * @returns The browser
 */
export function RunBrowser({
  runs,
  queued,
  selected,
  onSelect,
  query,
  onQuery,
  readAt,
  failure,
  askedAt,
  now,
  onRefresh,
}: RunBrowserProps) {
  const page = useMemo(() => queryRuns(runs, query), [runs, query])
  const superseded = useMemo(() => supersededRuns(runs), [runs])
  // why: a stack opens by itself while one of the runs under it is on show, and otherwise stays as the reader last left it
  const [stacks, setStacks] = useState<ReadonlySet<string>>(() => createSet())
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
  if (runs.length === 0 && queued.length === 0)
    return (
      <Placeholder
        state="empty"
        motif="pipeline"
        title="The run state holds no run yet"
        detail="A run appears here once its plan job starts."
        onRetry={onRefresh}
        retryLabel="Read now"
      >
        Read {formatClock(readAt ?? now)}. The list is read again every {STATE_IDLE_POLL_MS / 1000} s.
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
          <span>
            {page.runs === runs.length ? `${runs.length} runs` : `${page.runs} of ${runs.length} runs`}
            {queued.length === 0 ? '' : `, ${queued.length} queued`}
          </span>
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
            {queued.map((run) => (
              <QueuedRow key={`queued-${run.id}`} run={run} now={now} />
            ))}
            {page.rows.map((family) => {
              const stacked = family.earlier.length
              const stackOpen = stacked > 0 && (stacks.has(family.key) || family.earlier.some((run) => run.id === selected?.id))
              const toggleStack = () =>
                setStacks((current) => {
                  const next = createSet(current)
                  if (stackOpen) next.delete(family.key)
                  else next.add(family.key)
                  return next
                })
              return (
                <Fragment key={family.key}>
                  {[family.head, ...family.earlier].map((run, index) => {
                    const attemptsOpen = run.attempts.length > 1 && (toggled.get(run.id) ?? run.id === selected?.id)
                    return (
                      <RunRow
                        key={run.id}
                        run={run}
                        selected={selected}
                        onSelect={onSelect}
                        now={now}
                        superseded={superseded.has(run.id)}
                        stacked={run === family.head ? stacked : 0}
                        stackOpen={stackOpen}
                        onStack={toggleStack}
                        folded={index === 0 || stackOpen ? null : index - 1}
                        attemptsOpen={attemptsOpen}
                        onAttempts={() => setToggled((current) => createMap([...current, [run.id, !attemptsOpen] as const]))}
                      />
                    )
                  })}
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
          <span className="tabular-nums">
            {page.page + 1} / {page.pages}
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
    </section>
  )
}
