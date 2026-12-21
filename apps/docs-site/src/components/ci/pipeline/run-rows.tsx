'use client'

import type { AttemptSummary, RunSummary } from '@/lib/ci/run-browser'
import type { ReactNode } from 'react'
import { formatAgo, formatDuration, formatRough, formatWhen, shortSha } from '@/lib/ci/pipeline-view'
import { durationOf, runRef } from '@/lib/ci/run-browser'
import { ENVIRONMENT_LABEL } from '@/lib/ci/vocabulary'
import { commitPage } from '@/lib/repository'
import { ExternalLink, Inapplicable, KindIcon, OsIcon, StateMark, Unread, kindTitle, stateOfRun } from './marks'

/** Which attempt of which run is on show. */
export interface Selection {
  /** The run id */
  id: number
  /** The attempt */
  attempt: number
}

/** How many of the runs folded under a row are drawn as a line each; a taller stack looks no taller. */
const STACK_EDGES = 3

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

/** Props for {@link Cell}. */
interface CellProps {
  /** How the cell is laid out, beside what every cell of a run shares */
  className: string
  /** Whether the row is folded, so that nothing in the cell can be reached */
  folded: boolean
  /** What the cell holds */
  children: ReactNode
}

/**
 * A cell of a run's row, which can fold: its content closes to nothing, and what is left of the row is its top border.
 * @param props - See {@link CellProps}.
 * @param props.className
 * @param props.folded
 * @param props.children
 * @returns The cell
 */
function Cell({ className, folded, children }: CellProps) {
  // why: a row's height cannot be eased, so each cell eases a one-row grid shut; the padding sits inside what is clipped, or it would hold the row open
  return (
    <td className={`p-0 align-middle ${className}`}>
      <div className="ci-fold">
        <div inert={folded}>
          <div className="px-2 py-1.5">{children}</div>
        </div>
      </div>
    </td>
  )
}

/** Props for {@link RunRow}. */
export interface RunRowProps {
  /** The run */
  run: RunSummary
  /** The run and attempt on show, or null */
  selected: Selection | null
  /** Selects a run, and one of its attempts or, with null, its newest */
  onSelect: (id: number, attempt: number | null) => void
  /** The current time, for the relative times */
  now: number
  /** Whether a later run of the same change supersedes it, so it is drawn fainter */
  superseded: boolean
  /** How many earlier runs of the same change it stands on top of; zero for a row that heads no stack */
  stacked: number
  /** Whether the runs it stands on are shown under it */
  stackOpen: boolean
  /** Shows or hides the runs it stands on, or the stack it is folded into */
  onStack: () => void
  /** Where it stands among the runs folded under a later one, from zero, or null for a row that is shown */
  folded: number | null
  /** Whether its attempts are shown under it */
  attemptsOpen: boolean
  /** Shows or hides its attempts */
  onAttempts: () => void
}

/**
 * One run as a row of the browser, with its attempts under it once opened. The row puts its run on show; one that stands on earlier
 * runs of the same change also shows them, and hides them when activated again.
 * A run folded under a later one is its row closed down to a line, which opens the stack; the row above says what it stands on, so
 * a folded row is left out of the reading and of the keyboard.
 * @param props - See {@link RunRowProps}.
 * @param props.run
 * @param props.selected
 * @param props.onSelect
 * @param props.now
 * @param props.superseded
 * @param props.stacked
 * @param props.stackOpen
 * @param props.onStack
 * @param props.folded
 * @param props.attemptsOpen
 * @param props.onAttempts
 * @returns The rows
 */
export function RunRow({
  run,
  selected,
  onSelect,
  now,
  superseded,
  stacked,
  stackOpen,
  onStack,
  folded,
  attemptsOpen,
  onAttempts,
}: RunRowProps) {
  const isSelected = run.id === selected?.id
  const last = run.attempts[run.attempts.length - 1] as AttemptSummary
  const several = run.attempts.length > 1
  const trigger = run.kind !== 'full' || run.actor === null ? null : run.scheduled ? 'weekly' : `by ${run.actor}`
  const activate = () => {
    onSelect(run.id, null)
    if (stacked > 0) onStack()
  }
  const earlier = `${stacked} earlier run${stacked === 1 ? '' : 's'} of the same change`
  return (
    <>
      <tr
        aria-selected={isSelected}
        onClick={folded === null ? activate : onStack}
        data-folded={folded === null ? undefined : folded < STACK_EDGES ? 'line' : 'gone'}
        className={`cursor-pointer border-slate-200 dark:border-slate-700 ${folded !== null && folded >= STACK_EDGES ? '' : 'border-t'} ${
          isSelected ? 'bg-primary-50 dark:bg-primary-950/40' : folded === null ? 'hover:bg-slate-50 dark:hover:bg-slate-800/60' : ''
        } ${superseded && !isSelected ? '[&>td]:opacity-55 [&>td]:transition-opacity hover:[&>td]:opacity-100 focus-within:[&>td]:opacity-100' : ''}`}
      >
        <Cell className="text-center" folded={folded !== null}>
          <StateMark
            state={stateOfRun(run.status, run.outcome ?? run.conclusion)}
            of={`${kindTitle(run)}, ${runRef(run)}${several ? `, attempt ${run.attempt}` : ''}, ${describeState(last)}`}
          />
        </Cell>
        <Cell className="" folded={folded !== null}>
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400">
              <KindIcon kind={run.kind} />
            </span>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                activate()
              }}
              aria-current={isSelected ? 'true' : undefined}
              aria-expanded={stacked > 0 ? stackOpen : undefined}
              title={stacked > 0 ? `${stackOpen ? 'Hide' : 'Show'} the ${earlier}` : undefined}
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
                aria-expanded={attemptsOpen}
                aria-label={`${run.attempts.length} attempts; ${attemptsOpen ? 'hide' : 'show'} them`}
                title={`The run was started ${run.attempts.length} times. ${attemptsOpen ? 'Hide' : 'Show'} its attempts.`}
                onClick={(event) => {
                  event.stopPropagation()
                  onAttempts()
                }}
                className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-slate-300 px-1.5 text-[11px] leading-4 text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <span aria-hidden="true">↻</span>
                {run.attempts.length}
                <span aria-hidden="true">{attemptsOpen ? '▾' : '▸'}</span>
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
        </Cell>
        <Cell className="hidden text-xs text-slate-600 sm:table-cell dark:text-slate-400" folded={folded !== null}>
          <Started at={run.startedAt ?? (run.at === 0 ? null : run.at)} now={now} />
        </Cell>
        <Cell className="hidden text-xs text-slate-600 sm:table-cell dark:text-slate-400" folded={folded !== null}>
          <Scope run={run} />
        </Cell>
        <Cell className="hidden text-right text-xs tabular-nums text-slate-600 sm:table-cell dark:text-slate-400" folded={folded !== null}>
          <Took attempt={last} now={now} />
        </Cell>
        <Cell className="text-right text-xs whitespace-nowrap" folded={folded !== null}>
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
        </Cell>
      </tr>
      {attemptsOpen && folded === null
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
                <td className="hidden px-2 py-1 align-middle text-slate-500 sm:table-cell dark:text-slate-400">{describeState(attempt)}</td>
                <td className="hidden px-2 py-1 text-right align-middle tabular-nums text-slate-600 sm:table-cell dark:text-slate-400">
                  <Took attempt={attempt} now={now} />
                </td>
                <td className="px-2 py-1 text-right align-middle font-mono whitespace-nowrap">
                  {run.url === '' ? null : (
                    <ExternalLink href={`${run.url}/attempts/${attempt.attempt}`} title={`Attempt ${attempt.attempt} on GitHub Actions`}>
                      attempt
                    </ExternalLink>
                  )}
                </td>
              </tr>
            )
          })
        : null}
    </>
  )
}

/** Props for {@link QueuedRow}. */
export interface QueuedRowProps {
  /** The run the host has queued, which has opened no attempt yet */
  run: RunSummary
  /** The current time, for the relative times */
  now: number
}

/**
 * A run the host has queued and that has opened no attempt yet, as a row at the top of the browser. The run state holds nothing of it
 * to put on show, so the row leads to the run's page on the host, and says when the host queued it.
 * @param props - See {@link QueuedRowProps}.
 * @param props.run
 * @param props.now
 * @returns The row
 */
export function QueuedRow({ run, now }: QueuedRowProps) {
  const when = `Queued on the host ${formatWhen(run.at)}${run.branch === null ? '' : `, for ${run.branch}`}`
  return (
    <tr className="border-t border-slate-200 dark:border-slate-700">
      <Cell className="text-center" folded={false}>
        <StateMark state="queued" of={`${kindTitle(run)}, waiting for the host to start it`} />
      </Cell>
      <Cell className="" folded={false}>
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="text-slate-500 dark:text-slate-400">
            <KindIcon kind={run.kind} />
          </span>
          {run.url === '' ? (
            <span className="shrink-0 font-medium whitespace-nowrap text-slate-800 dark:text-slate-200">{kindTitle(run)}</span>
          ) : (
            <ExternalLink
              href={run.url}
              title="The run on GitHub Actions: it has not started, so the run state holds nothing of it yet"
              className="shrink-0 font-medium whitespace-nowrap text-slate-800 dark:text-slate-200"
            >
              {kindTitle(run)}
            </ExternalLink>
          )}
          <span className="shrink-0 text-xs text-slate-500 sm:hidden dark:text-slate-400" title={when}>
            queued {formatAgo(run.at, now)}
          </span>
          {run.title === null ? null : (
            <span className="hidden min-w-0 truncate text-xs text-slate-500 lg:inline dark:text-slate-400" title={run.title}>
              {run.title}
            </span>
          )}
        </div>
      </Cell>
      <Cell className="hidden text-xs text-slate-600 sm:table-cell dark:text-slate-400" folded={false}>
        <span title={when}>{formatAgo(run.at, now)}</span>
      </Cell>
      <Cell className="hidden text-xs text-slate-600 sm:table-cell dark:text-slate-400" folded={false}>
        <Inapplicable reason="The run plans once it starts" />
      </Cell>
      <Cell className="hidden text-right text-xs text-slate-600 sm:table-cell dark:text-slate-400" folded={false}>
        <span title="The run has not started">queued</span>
      </Cell>
      <Cell className="text-right text-xs whitespace-nowrap" folded={false}>
        <span className="inline-flex flex-col items-end gap-0.5 font-mono sm:flex-row sm:items-center sm:gap-2">
          {run.url === '' ? (
            <Inapplicable reason="The host gave no address of the run's page" />
          ) : (
            <ExternalLink href={run.url} title="The run on GitHub Actions">
              run
            </ExternalLink>
          )}
          <ExternalLink href={commitPage(run.sha)} title={`Commit ${run.sha}`}>
            {shortSha(run.sha)}
          </ExternalLink>
        </span>
      </Cell>
    </tr>
  )
}
