'use client'

import type { Execution } from '@/lib/ci/execution'
import type { CheckRunsPage, GitHubCheckRun, GitHubRun, JobsPage, RunRecord } from '@/lib/ci/model'
import type { PollPace } from '@/lib/ci/poll'
import type { AttemptSummary, RunSummary } from '@/lib/ci/run-browser'
import type { Pending } from '../placeholder'
import { rateLimit, readCached } from '@/lib/ci/cache'
import { PLAN_CHECK_NAME, epochOf, fromLive, fromRecord, jobsAsChecks, planCheckFor } from '@/lib/ci/execution'
import { CHECK_RUNS_PER_PAGE, laterPages, pollPace } from '@/lib/ci/poll'
import { API_URL, RECORDS_URL, planChecksUrl } from '@/lib/ci/sources'
import { useCallback, useEffect, useRef, useState } from 'react'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { describeFailure, pendingOf } from '../placeholder'

/** How old a completed attempt's check runs or its record may be: they never change, so a copy lasts the visit. */
export const COMPLETED_MAX_AGE_MS = 86_400_000

/** How old a listing of the followed attempt may be before a poll reads it again: always, the pace decides. */
const FOLLOWED_MAX_AGE_MS = 0

/** The suite each run's plan and chain check runs were found in, which never changes for a run. */
const planSuites = createMap<number, number>()

/** The execution the page follows. */
export interface FollowedExecution {
  /** The execution, or null before it is read */
  execution: Execution | null
  /** Why it is not here yet, or null once it is; an error after a read leaves the last execution in place */
  pending: Pending
  /** The last failure, or null */
  failure: string | null
  /** When the execution is read next, or null once it has completed */
  pace: PollPace | null
  /** Reads the execution again now */
  refresh: () => void
}

/**
 * The address of a record.
 * @param path - Its path on the records branch
 * @returns The address
 */
export function recordUrl(path: string): string {
  return `${RECORDS_URL}/${path}`
}

/** One read of an attempt from GitHub. */
interface LiveRead {
  /** The execution */
  execution: Execution
  /** How many requests the read made */
  requests: number
}

/**
 * One read of an attempt from GitHub. The newest attempt is read from the run's own suite, whose
 * newest check run per name is that attempt's. An earlier attempt is read from the jobs GitHub
 * keeps for it and from every check run of the suite its plan went to, since the newest per name
 * is by then a later attempt's. A plan that is not in the run's own suite, as a pull request's
 * never is, is found by name among the commit's check runs, once for the run.
 * @param summary - The run
 * @param attempt - Which attempt
 * @param known - The run as GitHub listed it, or null
 * @param token - The reader's token
 * @param signal - Aborts the read
 * @returns The execution and how many requests the read made
 */
async function readLive(
  summary: RunSummary,
  attempt: AttemptSummary,
  known: GitHubRun | null,
  token: string | null,
  signal: AbortSignal
): Promise<LiveRead> {
  let requests = 0
  const newest = attempt.attempt >= summary.attempt
  const active = newest && attempt.status !== 'completed'
  const get = async <Value>(url: string, maxAgeMs: number): Promise<Value> => {
    if (signal.aborted) throw new DOMException('the read was abandoned', 'AbortError')
    const before = dateNow()
    const entry = await readCached<Value>(url, { maxAgeMs, token })
    if (entry.fetchedAt >= before) requests += 1
    return entry.value
  }
  const moving = active ? FOLLOWED_MAX_AGE_MS : COMPLETED_MAX_AGE_MS
  const suiteRuns = async (suiteId: number, filter: 'latest' | 'all'): Promise<GitHubCheckRun[]> => {
    const suite = `${API_URL}/check-suites/${suiteId}/check-runs?per_page=${CHECK_RUNS_PER_PAGE}&filter=${filter}&page=`
    const first = await get<CheckRunsPage>(`${suite}1`, moving)
    const later = await promiseAll(laterPages(first.total_count).map((page) => get<CheckRunsPage>(`${suite}${page}`, moving)))
    return [first, ...later].flatMap((page) => page.check_runs)
  }
  const runUrl = `${API_URL}/actions/runs/${summary.id}`
  const listed = known !== null && known.run_attempt === attempt.attempt ? known : null
  const run = newest
    ? (listed ?? (await get<GitHubRun>(runUrl, moving)))
    : await get<GitHubRun>(`${runUrl}/attempts/${attempt.attempt}`, COMPLETED_MAX_AGE_MS)
  const last = run.run_attempt >= summary.attempt && newest
  let nextStartedAt: number | null = null
  let checkRuns: GitHubCheckRun[]
  if (last) checkRuns = await suiteRuns(run.check_suite_id, 'latest')
  else {
    const following = summary.attempts.find((candidate) => candidate.attempt === attempt.attempt + 1)?.startedAt ?? null
    nextStartedAt =
      following ?? epochOf((await get<GitHubRun>(`${runUrl}/attempts/${attempt.attempt + 1}`, COMPLETED_MAX_AGE_MS)).run_started_at)
    const jobs = await get<JobsPage>(`${runUrl}/attempts/${attempt.attempt}/jobs?per_page=100`, COMPLETED_MAX_AGE_MS)
    checkRuns = jobsAsChecks(jobs.jobs)
  }
  const holdsPlan = (checks: readonly GitHubCheckRun[]): boolean => checks.some((check) => check.name === PLAN_CHECK_NAME)
  if (!last || !holdsPlan(checkRuns)) {
    let suite = planSuites.get(run.id) ?? null
    if (suite === null) {
      const named = await get<CheckRunsPage>(planChecksUrl(run.head_sha), moving)
      suite = planCheckFor(named.check_runs, epochOf(run.created_at), run.id)?.check_suite.id ?? null
      if (suite !== null) planSuites.set(run.id, suite)
    }
    // why: the plan's suite is read for the plan and the chains alone; the attempt's jobs are already in hand
    if (suite !== null && !(last && suite === run.check_suite_id))
      checkRuns = [
        ...checkRuns,
        ...(await suiteRuns(suite, last ? 'latest' : 'all')).filter(
          (check) => check.name === PLAN_CHECK_NAME || / \((linux|windows|macos)\)$/.test(check.name)
        ),
      ]
  }
  const execution = fromLive(run, checkRuns, dateNow(), { nextStartedAt })
  // why: the list is read rarely, so once every runner's job has ended, its word that the run is still going is too old to trust, and the run is asked itself
  const settling =
    run === listed &&
    run.status !== 'completed' &&
    execution.lanes.length > 0 &&
    execution.lanes.every((lane) => lane.status === 'completed')
  if (!settling) return { execution, requests }
  return { execution: fromLive(await get<GitHubRun>(runUrl, FOLLOWED_MAX_AGE_MS), checkRuns, dateNow(), { nextStartedAt }), requests }
}

/**
 * The execution of one attempt of a run: its record when the records branch holds one, else its
 * check runs on GitHub, read again at the pace the rate limit allows while it runs and the tab is
 * visible. A record that turns out to be of another attempt, as one overwritten by a later
 * attempt is, is passed over for GitHub.
 * @param summary - The run, or null for none
 * @param attempt - Which of its attempts, or null for none
 * @param known - The run as GitHub listed it, or null
 * @param token - The reader's token, or null
 * @param visible - Whether the tab is visible
 * @param onRead - Called after each read, with what it produced
 * @returns The execution and how it is being read
 */
export function useExecution(
  summary: RunSummary | null,
  attempt: AttemptSummary | null,
  known: GitHubRun | null,
  token: string | null,
  visible: boolean,
  onRead: (execution: Execution) => void
): FollowedExecution {
  const [execution, setExecution] = useState<Execution | null>(null)
  // why: the read decides what to keep from the execution it last produced without re-running when that execution changes
  const latest = useRef<Execution | null>(null)
  latest.current = execution
  // why: the newest summary is what a scheduled read should go by, and a summary that only repeats itself must not restart the schedule
  const inputs = useRef({ summary, attempt, known })
  inputs.current = { summary, attempt, known }
  const [pending, setPending] = useState<Pending>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [pace, setPace] = useState<PollPace | null>(null)
  const [tick, setTick] = useState(0)
  const refresh = useCallback(() => setTick((count) => count + 1), [])
  const id = summary?.id ?? null
  const number = attempt?.attempt ?? null
  const record = attempt?.record ?? null
  const holds = (held: Execution | null): boolean => held !== null && held.run.id === id && held.run.attempt === number

  useEffect(() => {
    if (id === null || number === null) {
      setExecution(null)
      setPending(null)
      setPace(null)
      return
    }
    const held = latest.current !== null && latest.current.run.id === id && latest.current.run.attempt === number
    // why: a hidden tab keeps what it has; the read resumes when the tab is shown again
    if (!visible && held) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    setPending((current) => (held ? current : { state: 'loading', detail: null }))
    const read = async (): Promise<void> => {
      const now = inputs.current
      if (now.summary === null || now.attempt === null) return
      const mine = latest.current !== null && latest.current.run.id === id && latest.current.run.attempt === number ? latest.current : null
      let next: PollPace | null = null
      try {
        let produced: Execution | null = null
        if (record !== null) {
          const entry = await readCached<RunRecord>(recordUrl(record), { maxAgeMs: COMPLETED_MAX_AGE_MS })
          if (controller.signal.aborted) return
          if (entry.value.run.attempt === number) produced = fromRecord(entry.value)
        }
        if (produced === null) {
          const live = await readLive(now.summary, now.attempt, now.known, token, controller.signal)
          if (controller.signal.aborted) return
          produced = live.execution
          if (produced.status !== 'completed') next = pollPace(live.requests, rateLimit(), dateNow())
        }
        setExecution(produced)
        onRead(produced)
        if (produced.run.attempt > number) {
          // why: the run was started again since the list was read, so what came back is a newer attempt; the list now knows, and this attempt is read as the earlier one it has become
          setTick((count) => count + 1)
          return
        }
        setPending(null)
        setFailure(null)
      } catch (error) {
        if (controller.signal.aborted) return
        if (mine !== null) setFailure(describeFailure(error))
        else setPending(pendingOf(error))
        if (record === null && now.attempt.status !== 'completed') next = pollPace(3, rateLimit(), dateNow())
      }
      setPace(next)
      if (next !== null && visible) timer = setTimeout(() => void read(), next.at - dateNow())
    }
    void read()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [id, number, record, token, visible, tick, onRead])

  return { execution: holds(execution) ? execution : null, pending, failure, pace, refresh }
}
