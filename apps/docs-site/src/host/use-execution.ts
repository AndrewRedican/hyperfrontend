'use client'

import type { Pending } from '@/components/ci/placeholder'
import type { Execution } from '@/lib/ci/execution'
import type { AttemptSummary, RunSummary } from '@/lib/ci/run-browser'
import type { AttemptRef, RunPlan } from '@hyperfrontend/forge/runs'
import type { GitHubRun } from './github/model'
import type { PollPace } from './github/poll'
import type { StateRead } from './sources'
import { describeFailure, pendingOf } from '@/components/ci/placeholder'
import { useCallback, useEffect, useRef, useState } from 'react'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { failedPace, readGitHub } from './github/read'
import { STATE_CLIENT, STATE_POLL_MS } from './run-state/client'
import { readExecution } from './sources'

/** The plans read from the run-state service, by attempt: a plan never changes once written. */
const statePlans = createMap<string, RunPlan>()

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
 * One attempt as the run-state service holds it, its plan read once.
 * @param ref - The attempt
 * @returns The attempt and its plan
 */
async function readState(ref: AttemptRef): Promise<StateRead> {
  const key = `${ref.host}/${ref.run}/${ref.attempt}`
  const held = statePlans.get(key) ?? null
  const planned = held === null ? STATE_CLIENT.plan(ref) : held
  const attempt = await STATE_CLIENT.attempt(ref)
  const plan = await planned
  if (plan !== null) statePlans.set(key, plan)
  return { attempt, plan }
}

/**
 * When an attempt the run-state service holds is read next.
 * @param now - The time of this read
 * @returns The next read a fixed interval after this one
 */
function statePace(now: number): PollPace {
  return { at: now + STATE_POLL_MS, everyMs: STATE_POLL_MS, requests: 1, limit: 0, waitsForReset: false }
}

/**
 * The execution of one attempt of a run: from the run-state service when it holds the run, else
 * its record on the records branch or its check runs on GitHub, read again while it runs and the
 * tab is visible: at the service's pace, or at the one GitHub's rate limit allows.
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
  const held = summary?.stateHost ?? null
  const holds = (shown: Execution | null): boolean => shown !== null && shown.run.id === id && shown.run.attempt === number

  useEffect(() => {
    if (id === null || number === null) {
      setExecution(null)
      setPending(null)
      setPace(null)
      return
    }
    const shown = latest.current !== null && latest.current.run.id === id && latest.current.run.attempt === number
    // why: a hidden tab keeps what it has; the read resumes when the tab is shown again
    if (!visible && shown) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    setPending((current) => (shown ? current : { state: 'loading', detail: null }))
    const read = async (): Promise<void> => {
      const now = inputs.current
      if (now.summary === null || now.attempt === null) return
      const run = now.summary
      const chosen = now.attempt
      const mine = latest.current !== null && latest.current.run.id === id && latest.current.run.attempt === number ? latest.current : null
      let next: PollPace | null = null
      try {
        let hostPace: PollPace | null = null
        const produced = await readExecution(run, chosen.attempt, {
          state: readState,
          host: async () => {
            const read = await readGitHub(run, chosen, now.known, token, controller.signal)
            hostPace = read.pace
            return read.execution
          },
          now: dateNow,
        })
        if (controller.signal.aborted) return
        next = produced.status === 'completed' ? null : produced.source === 'state' ? statePace(dateNow()) : hostPace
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
        if (record === null && chosen.status !== 'completed') next = held === null ? failedPace() : statePace(dateNow())
      }
      setPace(next)
      if (next !== null && visible) timer = setTimeout(() => void read(), next.at - dateNow())
    }
    void read()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [id, number, record, held, token, visible, tick, onRead])

  return { execution: holds(execution) ? execution : null, pending, failure, pace, refresh }
}
