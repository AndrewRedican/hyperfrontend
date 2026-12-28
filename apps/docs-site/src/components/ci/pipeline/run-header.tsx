'use client'

import type { AwaitedLane, Execution, ExecutionLane } from '@/lib/ci/execution'
import type { AttemptSummary, RunSummary } from '@/lib/ci/run-browser'
import type { TaskRef } from './task-detail'
import { awaitedLanes } from '@/lib/ci/execution'
import { formatAgo, formatDuration, formatRough, formatWhen, shortSha } from '@/lib/ci/pipeline-view'
import { durationOf, runRef } from '@/lib/ci/run-browser'
import { ENDED_STATES, ENVIRONMENT_LABEL } from '@/lib/ci/vocabulary'
import { commitPage } from '@/lib/repository'
import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { ExternalLink, KIND_LABEL, KindIcon, OsIcon, StateMark, kindTitle, stateOfRun } from './marks'
import { nearLimitOfRun } from './near-limit'

/** Props for {@link RunHeader}. */
export interface RunHeaderProps {
  /** The selected run */
  summary: RunSummary
  /** The attempt on show */
  attempt: AttemptSummary
  /** Its execution, or null before it is read */
  execution: Execution | null
  /** The current time */
  now: number
  /** Puts another attempt on show */
  onAttempt: (attempt: number) => void
  /** The later run of the same pull request that took this cancelled one's place, or null */
  successor?: RunSummary | null
  /** Puts another run on show */
  onRun?: (id: number) => void
  /** Opens a task's details */
  onTask?: (task: TaskRef) => void
}

/** The shortest wait before the first job worth a word, in milliseconds. */
const NOTABLE_WAIT_MS = 60_000

/** How long a job may go unreported before the header says so in words, in milliseconds: checking out and installing take a minute or two. */
const LATE_JOB_MS = 180_000

/** Why a job that has not reported shows nothing of itself, as its chip says it on hover. */
const AWAITED_TITLE =
  'Not reported yet. A job reports once it starts its tasks: before that it waits for a runner or is in its setup steps, which the run state does not hold.'

/** How long a run under way may go without reporting before the header says when it last did, in milliseconds. */
const QUIET_RUN_MS = 300_000

/**
 * How long an attempt waited between being started and its first job starting: a run queues
 * behind an earlier run of the same pull request, or for a runner.
 * @param attempt - The attempt
 * @param execution - Its execution, or null
 * @returns Milliseconds, or null when too short to matter or unknown, as it is while no job but the runners reports its start
 */
function waitOf(attempt: AttemptSummary, execution: Execution | null): number | null {
  if (execution === null || attempt.startedAt === null) return null
  const known = (times: readonly (number | null)[]): number[] => times.filter((at): at is number => at !== null)
  const stages = known(execution.stages.filter((stage) => !stage.carried).map((stage) => stage.startedAt))
  // why: the plan job runs before any runner, so without its start the time to the first runner is the plan job at work and no wait
  if (stages.length === 0) return null
  const starts = [...stages, ...known(execution.lanes.filter((lane) => !lane.carried).map((lane) => lane.startedAt))]
  const waited = min(...starts) - attempt.startedAt
  return waited >= NOTABLE_WAIT_MS ? waited : null
}

/**
 * What an attempt stands as, in words.
 * @param attempt - The attempt
 * @param finishing - Whether every task has ended while the run has not
 * @param now - The current time
 * @returns `succeeded in 1h 40m`, `running for 34m`, `failed`, and so on
 */
function wording(attempt: AttemptSummary, finishing: boolean, now: number): string {
  if (attempt.status === 'queued') return 'queued'
  if (attempt.status === 'in_progress') {
    const since = attempt.startedAt === null ? '' : ` for ${formatRough(now - attempt.startedAt)}`
    return finishing ? `finishing${since}: every task has ended and the closing jobs are running` : `running${since}`
  }
  const duration = durationOf(attempt)
  const took = duration === null ? '' : ` in ${formatDuration(duration)}`
  switch (attempt.outcome) {
    case 'success':
      return `succeeded${took}`
    case 'failure':
      return `failed${took}`
    case 'cancelled':
      return `cancelled${took === '' ? '' : ` after ${formatDuration(duration as number)}`}`
    case 'incomplete':
      return `incomplete${took}`
    default:
      return `${attempt.conclusion ?? 'completed'}${took}`
  }
}

/**
 * What is known of a runner that was over before it finished: how many of its tasks ended, how many started and did not end, and
 * how many never started.
 * @param lane - The runner's job, completed without reaching its end
 * @param execution - The execution, whose chains hold the runner's tasks
 * @returns `Windows: stopped before its end. 106 of 107 tasks ended, 1 did not end.`
 */
function stoppedShort(lane: ExecutionLane, execution: Execution): string {
  const name = ENVIRONMENT_LABEL[lane.environment]
  if (lane.startedAt === null) return `${name}: did not report a start.`
  const tasks = execution.chains.filter((chain) => chain.environment === lane.environment).flatMap((chain) => chain.tasks)
  if (tasks.length === 0) return `${name}: stopped before its end.`
  const unended = tasks.filter((task) => task.state === 'unended').length
  const never = tasks.filter((task) => task.state === 'unknown').length
  return `${name}: stopped before its end. ${tasks.filter((task) => ENDED_STATES.includes(task.state)).length} of ${tasks.length} tasks ended${
    unended === 0 ? '' : `, ${unended} did not end`
  }${never === 0 ? '' : `, ${never} never started`}.`
}

/**
 * The names of several runners as a sentence lists them.
 * @param lanes - The runners' jobs
 * @returns `Linux`, `Linux and macOS`, or `Linux, Windows and macOS`
 */
function namesOf(lanes: readonly AwaitedLane[]): string {
  const names = lanes.map((lane) => ENVIRONMENT_LABEL[lane.environment])
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** Props for {@link StageLink}. */
interface StageLinkProps {
  /** The job's page, or null where the run wrote none */
  url: string | null
}

/**
 * The link of a job's chip to the job's own page, as a runner's chip has one; nothing for a job whose run wrote no page, as one
 * written before the run state held it did not.
 * @param props - See {@link StageLinkProps}.
 * @param props.url
 * @returns The link, or nothing
 */
function StageLink({ url }: StageLinkProps) {
  return url === null ? null : (
    <ExternalLink href={url} className="text-slate-500" title="The job's own page">
      ↗
    </ExternalLink>
  )
}

/**
 * Who or what started a run, in a few words.
 * @param summary - The run
 * @returns `opened by a pull request`, `the weekly schedule`, `started by hand by x`, and so on
 */
function trigger(summary: RunSummary): string {
  const by = summary.actor === null || summary.scheduled ? '' : ` by ${summary.actor}`
  if (summary.kind === 'pull-request') return `a push to the pull request${by}`
  if (summary.event === 'workflow_dispatch') return summary.scheduled ? 'the weekly schedule' : `started by hand${by}`
  return `a push to ${summary.branch ?? 'main'}${by}`
}

/**
 * The selected run and the attempt on show: what the run is and which run of which workflow,
 * its attempts to choose from, how the attempt stands and where that was read, the plan, and a
 * chip per job, saying which the attempt executed and which it carried over, with a link to each
 * job's page where the run wrote one, and how many tests passed close to a time limit.
 * @param props - See {@link RunHeaderProps}.
 * @param props.summary
 * @param props.attempt
 * @param props.execution
 * @param props.now
 * @param props.onAttempt
 * @param props.successor
 * @param props.onRun
 * @param props.onTask
 * @returns The header
 */
export function RunHeader({ summary, attempt, execution, now, onAttempt, successor = null, onRun, onTask }: RunHeaderProps) {
  const waited = waitOf(attempt, execution)
  const plan = execution?.plan ?? null
  const tasks = execution === null ? [] : execution.chains.flatMap((chain) => chain.tasks)
  const total = execution === null || execution.chains.length === 0 ? (summary.plan?.tasks ?? null) : tasks.length
  const chains = execution === null || execution.chains.length === 0 ? (summary.plan?.chains ?? null) : execution.chains.length
  const finishing = attempt.status === 'in_progress' && tasks.length > 0 && tasks.every((task) => ENDED_STATES.includes(task.state))
  const several = summary.attempts.length > 1
  const carried = execution === null ? [] : execution.lanes.filter((lane) => lane.carried)
  const short = execution === null ? [] : execution.lanes.filter((lane) => !lane.carried && lane.status === 'completed' && !lane.complete)
  const quiet = execution !== null && execution.status !== 'completed' && now - execution.updatedAt > QUIET_RUN_MS
  const awaited = execution === null ? [] : awaitedLanes(execution)
  const late = awaited.filter((lane) => now - lane.since >= LATE_JOB_MS)
  const nearLimit = execution === null ? null : nearLimitOfRun(execution)
  const firstNear = nearLimit?.first ?? null
  const base =
    plan?.mode === 'all' ? 'Every task of every project' : plan === null ? null : `What the change reaches from ${shortSha(plan.base)}`
  return (
    <header className="mt-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StateMark
          state={stateOfRun(attempt.status, attempt.outcome ?? attempt.conclusion)}
          of={`${kindTitle(summary)}, attempt ${attempt.attempt}`}
          size={20}
        />
        <h2
          className="inline-flex items-center gap-1.5 text-lg font-semibold text-slate-900 dark:text-white"
          title={KIND_LABEL[summary.kind]}
        >
          <span className="text-slate-500 dark:text-slate-400">
            <KindIcon kind={summary.kind} className="h-4 w-4" />
          </span>
          {kindTitle(summary)}
        </h2>
        <span
          className="font-mono text-xs text-slate-500 dark:text-slate-400"
          title={`Run ${summary.number} of the ${summary.workflow === 'pr' ? 'pr' : 'ci'} workflow, which counts its own runs. Run id ${summary.id}.`}
        >
          {summary.url === '' ? (
            runRef(summary)
          ) : (
            <ExternalLink href={summary.url} title="The run on GitHub Actions">
              {runRef(summary)}
            </ExternalLink>
          )}
        </span>
        {several ? (
          <div
            role="tablist"
            aria-label="Attempt"
            className="inline-flex overflow-hidden rounded-md border border-slate-300 text-xs dark:border-slate-600"
          >
            {summary.attempts.map((candidate) => {
              const shown = candidate.attempt === attempt.attempt
              return (
                <button
                  key={candidate.attempt}
                  type="button"
                  role="tab"
                  aria-selected={shown}
                  title={`Show attempt ${candidate.attempt}`}
                  onClick={() => onAttempt(candidate.attempt)}
                  className={`inline-flex items-center gap-1 border-l border-slate-300 px-2 py-0.5 first:border-l-0 dark:border-slate-600 ${
                    shown
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <StateMark
                    state={stateOfRun(candidate.status, candidate.outcome ?? candidate.conclusion)}
                    of={`attempt ${candidate.attempt}`}
                    size={11}
                  />
                  Attempt {candidate.attempt}
                </button>
              )
            })}
          </div>
        ) : null}
        <span className="text-sm text-slate-600 dark:text-slate-400">
          {execution?.abandoned === true ? 'abandoned: it went silent without an end' : wording(attempt, finishing, now)}
          {quiet && execution !== null ? (
            <span title={`The run last wrote to the run-state service ${formatWhen(execution.updatedAt)}, on the service's clock.`}>
              {' '}
              · last report {formatAgo(execution.updatedAt, now)}
            </span>
          ) : null}
          {waited === null ? null : (
            <span title="The time between the attempt being started and its first job starting: it queued behind an earlier run of the same pull request, or for a runner.">
              , {formatDuration(waited)} of it waiting to start
            </span>
          )}
          {successor === null ? null : (
            <>
              {' · replaced by '}
              <button
                type="button"
                onClick={() => onRun?.(successor.id)}
                title="A later push to the same pull request started a new run, which cancels the one before it"
                className="underline underline-offset-2"
              >
                {runRef(successor)}
              </button>
            </>
          )}
        </span>
      </div>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        <span className="font-mono">
          <ExternalLink href={commitPage(summary.sha)} title={`Commit ${summary.sha}`}>
            {shortSha(summary.sha)}
          </ExternalLink>
        </span>
        {summary.branch === null ? '' : ` on ${summary.branch}`} · {trigger(summary)}
        {attempt.startedAt === null ? null : (
          <span title={formatWhen(attempt.startedAt)}>
            {' '}
            · {several ? `attempt ${attempt.attempt} ` : ''}started {formatAgo(attempt.startedAt, now)}
          </span>
        )}
        {attempt.attempt > 1 && attempt.actor !== null ? ` by ${attempt.actor}` : ''}
        {execution === null ? null : (
          <span title={`Read from the run-state service ${formatWhen(execution.readAt)}.`}>
            {' '}
            · {attempt.status === 'completed' ? '' : 'live '}from the run state
          </span>
        )}
      </p>
      {summary.title === null || summary.title === '' ? null : (
        <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">{summary.title}</p>
      )}
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        {base === null ? (total === null ? (execution === null ? '' : 'The attempt has written no plan.') : 'Planned: ') : base}
        {total === null ? '' : `${base === null ? '' : ': '}${chains} chains, ${total} tasks`}
        {(plan?.main ?? summary.plan?.main) === true ? ', publishing' : ''}
        {plan !== null && plan.skipped > 0 ? `; ${plan.skipped} task${plan.skipped === 1 ? '' : 's'} left out with a reason` : ''}
      </p>
      {nearLimit === null || firstNear === null ? null : (
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          <button
            type="button"
            onClick={() => onTask?.(firstNear)}
            title="A test that passed close to its time limit may fail on a slower runner. Open the first task that holds one."
            className="underline underline-offset-2"
          >
            {nearLimit.count} test{nearLimit.count === 1 ? '' : 's'} passed close to a time limit
          </button>
        </p>
      )}
      {short.length === 0 || execution === null ? null : (
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{short.map((lane) => stoppedShort(lane, execution)).join(' ')}</p>
      )}
      {late.length === 0 ? null : (
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {namesOf(late)} {late.length === 1 ? 'has' : 'have'} not reported for {formatRough(now - min(...late.map((lane) => lane.since)))}:{' '}
          {late.length === 1 ? 'it is' : 'they are'} waiting for a runner or in {late.length === 1 ? 'its' : 'their'} setup steps, which
          only{' '}
          {summary.url === '' ? 'the run on GitHub Actions' : <ExternalLink href={summary.url}>the run on GitHub Actions</ExternalLink>}{' '}
          shows.
        </p>
      )}
      {carried.length === 0 ? null : (
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Attempt {attempt.attempt} ran{' '}
          {execution?.lanes
            .filter((lane) => !lane.carried)
            .map((lane) => ENVIRONMENT_LABEL[lane.environment])
            .join(' and ') || 'no runner'}{' '}
          again. {carried.map((lane) => ENVIRONMENT_LABEL[lane.environment]).join(' and ')} {carried.length === 1 ? 'was' : 'were'} carried
          over
          {carried.every((lane) => lane.ranIn !== null && lane.ranIn === carried[0]?.ranIn) ? (
            <>
              {' '}
              from{' '}
              <button type="button" onClick={() => onAttempt(carried[0]?.ranIn as number)} className="underline underline-offset-2">
                attempt {carried[0]?.ranIn}
              </button>
            </>
          ) : (
            ' from an earlier attempt'
          )}
          , with the results and times of that attempt.
        </p>
      )}
      {execution === null ? null : (
        <ul className="mt-2 flex flex-wrap gap-1.5 text-xs" aria-label="Jobs">
          {execution.stages
            .filter((stage) => stage.name === 'plan')
            .map((stage) => (
              <li
                key={stage.name}
                title={stage.carried ? 'The plan of an earlier attempt, carried over' : undefined}
                className={`inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-2 py-0.5 text-slate-700 dark:border-slate-700 dark:text-slate-300 ${stage.carried ? 'border-dashed' : ''}`}
              >
                <StateMark state={stateOfRun(stage.status, stage.conclusion)} of={stage.name} size={12} />
                plan
                {stage.carried ? (
                  <span className="text-slate-500">carried over</span>
                ) : stage.startedAt !== null && stage.endedAt !== null ? (
                  <span className="text-slate-500">{formatDuration(stage.endedAt - stage.startedAt)}</span>
                ) : null}
                <StageLink url={stage.url} />
              </li>
            ))}
          {execution.lanes.map((lane) => {
            const waiting = awaited.find((other) => other.environment === lane.environment)
            return (
              <li
                key={lane.environment}
                title={
                  lane.carried
                    ? `Not run again in this attempt: carried over${lane.ranIn === null ? '' : ` from attempt ${lane.ranIn}`}`
                    : waiting === undefined
                      ? undefined
                      : AWAITED_TITLE
                }
                className={`inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-2 py-0.5 text-slate-700 dark:border-slate-700 dark:text-slate-300 ${lane.carried ? 'border-dashed' : ''}`}
              >
                <StateMark
                  state={stateOfRun(lane.status, lane.complete ? lane.conclusion : lane.status === 'completed' ? 'incomplete' : null)}
                  of={`${ENVIRONMENT_LABEL[lane.environment]} job`}
                  size={12}
                  awaited={waiting !== undefined}
                  // why: a job the run waits to hear from is no idle one, so its ring breathes as a running mark does while it stays hollow
                  className={waiting === undefined ? '' : 'ci-pulse'}
                />
                <OsIcon environment={lane.environment} className="h-3 w-3" named />
                {lane.carried ? (
                  <span className="text-slate-500">carried over</span>
                ) : lane.startedAt !== null && lane.endedAt !== null ? (
                  <span className="text-slate-500">{formatDuration(lane.endedAt - lane.startedAt)}</span>
                ) : waiting !== undefined && now - waiting.since >= LATE_JOB_MS ? (
                  <span className="text-slate-500">no report for {formatRough(now - waiting.since)}</span>
                ) : null}
                {lane.url !== null ? (
                  <ExternalLink href={lane.url} className="text-slate-500" title="The job's own page">
                    ↗
                  </ExternalLink>
                ) : waiting !== undefined && summary.url !== '' ? (
                  <ExternalLink
                    href={summary.url}
                    className="text-slate-500"
                    title="The run on GitHub Actions, where the job's own steps are"
                  >
                    ↗
                  </ExternalLink>
                ) : null}
              </li>
            )
          })}
          {execution.stages
            .filter((stage) => stage.name !== 'plan' && !stage.carried)
            .map((stage) => (
              <li
                key={stage.name}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-2 py-0.5 text-slate-600 dark:border-slate-700 dark:text-slate-400"
              >
                <StateMark state={stateOfRun(stage.status, stage.conclusion)} of={stage.name} size={12} />
                {stage.name}
                <StageLink url={stage.url} />
              </li>
            ))}
        </ul>
      )}
    </header>
  )
}
