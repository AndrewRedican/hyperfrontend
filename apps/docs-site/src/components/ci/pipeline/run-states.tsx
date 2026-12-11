'use client'

import type { FollowedExecution } from '@/host/use-execution'
import type { Execution } from '@/lib/ci/execution'
import type { AttemptSummary, PlanSummary, RunSummary } from '@/lib/ci/run-browser'
import type { Pending } from '../placeholder'
import { runPage } from '@/host/pages'
import { STATE_POLL_MS } from '@/host/run-state/client'
import { formatClock, formatRough, formatWhen } from '@/lib/ci/pipeline-view'
import { runRef } from '@/lib/ci/run-browser'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { Placeholder } from '../placeholder'
import { ExternalLink } from './marks'

/** How long a read may go unanswered before the page says that it is waiting, in milliseconds. */
const SLOW_READ_MS = 10_000

/** How long a plan job takes at most to write its plan, with room to spare; past it the page says the job has probably failed. */
const PLAN_OVERDUE_MS = 600_000

/** How finely the wait for an answer is counted, so the line changes a few times and not every second. */
const WAIT_STEP_MS = 10_000

/** What every state that waits on a failed read says of when the page reads again: a fixed sentence, so a live region is not announced anew each second. */
export const READS_AGAIN = `The read is tried again every ${STATE_POLL_MS / 1000} s.`

/**
 * The second line of a read still under way: nothing while it is young, then how long the service has not answered, counted in steps.
 * @param askedAt - When the read was asked, or null when none is under way
 * @param now - The current time
 * @returns The line, or null
 */
export function waitingDetail(askedAt: number | null, now: number): string | null {
  if (askedAt === null || now - askedAt < SLOW_READ_MS) return null
  return `No answer from the run state for ${(floor((now - askedAt) / WAIT_STEP_MS) * WAIT_STEP_MS) / 1000} s.`
}

/** Props for {@link SoughtRunState}. */
export interface SoughtRunStateProps {
  /** The run id the page's fragment names */
  id: number
  /** Where asking the service for the run stands */
  pending: Pending
  /** Asks the service again */
  onRetry: () => void
  /** Shows the newest run in its place, or null when the list holds none */
  onNewest: (() => void) | null
}

/**
 * A run the fragment names and the list does not hold: being asked of the service, not held by it, or not readable.
 * @param props - See {@link SoughtRunStateProps}.
 * @param props.id
 * @param props.pending
 * @param props.onRetry
 * @param props.onNewest
 * @returns The placeholder, or nothing once the run is here
 */
export function SoughtRunState({ id, pending, onRetry, onNewest }: SoughtRunStateProps) {
  if (pending === null) return null
  if (pending.state === 'loading') return <Placeholder state="loading" motif="pipeline" title={`Asking the run state for run ${id}`} />
  if (pending.state === 'error')
    return (
      <Placeholder
        state="error"
        motif="pipeline"
        title={`Run ${id} could not be read from the run state`}
        detail={`${pending.detail ?? ''} ${READS_AGAIN}`}
        onRetry={onRetry}
      />
    )
  return (
    <Placeholder
      state="empty"
      motif="pipeline"
      title={`The run state holds no run ${id}`}
      detail="It keeps the newest runs only, and none from before 8 December 2026."
      onRetry={onNewest}
      retryLabel="Show the newest run"
    >
      GitHub Actions may still have the run: <ExternalLink href={runPage(id)}>the page of run {id}</ExternalLink>.
    </Placeholder>
  )
}

/** Props for {@link AttemptPending}. */
export interface AttemptPendingProps {
  /** The run */
  summary: RunSummary
  /** The attempt on show */
  attempt: AttemptSummary
  /** How the attempt is being read */
  followed: FollowedExecution
  /** The current time */
  now: number
}

/**
 * An attempt of which nothing is drawn yet: its first read under way, a read that failed with why by its kind, or the service
 * answering that it holds no such attempt.
 * @param props - See {@link AttemptPendingProps}.
 * @param props.summary
 * @param props.attempt
 * @param props.followed
 * @param props.now
 * @returns The placeholder
 */
export function AttemptPending({ summary, attempt, followed, now }: AttemptPendingProps) {
  const which = `${runRef(summary)}${summary.attempts.length > 1 ? `, attempt ${attempt.attempt}` : ''}`
  const pending = followed.pending
  if (pending?.state === 'error')
    return (
      <Placeholder
        state="error"
        motif="pipeline"
        title={`${which} could not be read from the run state`}
        detail={`${pending.detail ?? ''} ${READS_AGAIN}`}
        onRetry={followed.refresh}
      >
        {summary.url === '' ? null : (
          <>
            The run has its own page: <ExternalLink href={summary.url}>{runRef(summary)} on GitHub Actions</ExternalLink>.
          </>
        )}
      </Placeholder>
    )
  if (pending?.state === 'empty')
    return (
      <Placeholder
        state="empty"
        motif="pipeline"
        title={`The run state holds no attempt ${attempt.attempt} of ${runRef(summary)}`}
        detail="The list names the attempt and the service answered that it has none. It keeps the newest runs only."
        onRetry={followed.refresh}
        retryLabel="Read again"
      >
        {summary.url === '' ? null : (
          <>
            GitHub Actions may still have it: <ExternalLink href={summary.url}>{runRef(summary)}</ExternalLink>.
          </>
        )}
      </Placeholder>
    )
  return <Placeholder state="loading" motif="pipeline" title={`Reading ${which}`} detail={waitingDetail(followed.askedAt, now)} />
}

/** Props for {@link PlanPending}. */
export interface PlanPendingProps {
  /** The execution, which holds no chain */
  execution: Execution
  /** What the list says the run planned, or null when it says nothing */
  planned: PlanSummary | null
  /** Why the plan could not be read, or null when its read answered */
  planFailure: string | null
  /** The current time */
  now: number
}

/**
 * An attempt that is read and has no task to draw, with which of five things that is: its plan could not be read, it planned
 * nothing, the service holds no plan though the attempt names one, it has written none yet, or it ended without one.
 * @param props - See {@link PlanPendingProps}.
 * @param props.execution
 * @param props.planned
 * @param props.planFailure
 * @param props.now
 * @returns The placeholder
 */
export function PlanPending({ execution, planned, planFailure, now }: PlanPendingProps) {
  const log = execution.run.url === '' ? null : <ExternalLink href={execution.run.url}>The run on GitHub Actions</ExternalLink>
  if (planFailure !== null)
    return (
      <Placeholder
        state="error"
        motif="pipeline"
        title="The plan could not be read"
        detail={`${planFailure} The attempt itself was read, so the header above stands, and the tasks are not drawn. ${READS_AGAIN}`}
      />
    )
  if (execution.plan !== null)
    return <Placeholder state="empty" motif="pipeline" title="The run planned nothing" detail="No task is reached by the change." />
  if (planned !== null)
    return (
      <Placeholder
        state="error"
        motif="pipeline"
        title="The run state holds no plan for this attempt"
        detail={`The attempt says it planned ${planned.chains} chains and ${planned.tasks} tasks, and the service answered that it holds no plan, so the tasks are not drawn.`}
      />
    )
  const opened = execution.clock.start
  if (execution.status !== 'completed') {
    const waited = opened === null ? 0 : now - opened
    const overdue = waited > PLAN_OVERDUE_MS
    return (
      <Placeholder
        state={overdue ? 'error' : 'loading'}
        motif="pipeline"
        title={overdue ? `No plan after ${formatRough(waited)}` : 'No plan yet'}
        detail={
          overdue
            ? 'The plan job writes the plan within about two minutes, so it has probably failed or been stopped.'
            : `The attempt opened${opened === null ? '' : ` at ${formatClock(opened)}, ${formatRough(waited)} ago,`} and has written no plan. The plan job writes it within about two minutes.`
        }
      >
        {overdue && log !== null ? <>Its log is there: {log}.</> : null}
      </Placeholder>
    )
  }
  return (
    <Placeholder
      state="empty"
      motif="pipeline"
      title="The attempt ended without a plan"
      detail={
        execution.abandoned
          ? `Nothing was written after ${formatWhen(execution.updatedAt)}. The service counts an attempt abandoned once it has been silent for hours, three by default.`
          : `It ended ${execution.outcome ?? 'with no outcome'}${execution.clock.end === null ? '' : ` at ${formatWhen(execution.clock.end)}`}. The plan job did not get as far as writing one.`
      }
    >
      {log === null ? null : <>Why is in its log: {log}.</>}
    </Placeholder>
  )
}
