'use client'

import type { Pending } from '@/components/ci/placeholder'
import type { Execution } from '@/lib/ci/execution'
import type { AttemptRef, AttemptState, RunPlan } from '@hyperfrontend/forge/runs'
import { describeFailure, pendingOf } from '@/components/ci/placeholder'
import { useCallback, useEffect, useRef, useState } from 'react'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { STATE_CLIENT, STATE_HOST, STATE_POLL_MS, stateRefOf } from './run-state/client'
import { fromState } from './run-state/convert'

/** The plans read from the run-state service, by attempt: a plan never changes once written. */
const statePlans = createMap<string, RunPlan>()

/** The attempts that ended, by run and attempt, as the page last read them: an end is final, so one is asked of the service once a visit. */
const endedExecutions = createMap<string, Execution>()

/** What the run-state service answered of one attempt: the attempt, and its plan read apart from it. */
export interface StateRead {
  /** The attempt, or null where the service holds none */
  attempt: AttemptState | null
  /** Its plan, or null before one was written or when it could not be read */
  plan: RunPlan | null
  /** What the read of the plan threw, or null when it answered */
  planFailure: unknown
}

/** The execution the page follows. */
export interface FollowedExecution {
  /** The execution, or null before it is read */
  execution: Execution | null
  /** Why nothing is drawn: loading, the failure of a read before any answered, or empty where the service holds no such attempt; null once an execution is here */
  pending: Pending
  /** Why the last read of the attempt failed after an earlier one answered, one sentence by its kind, or null; the last execution stays in place */
  failure: string | null
  /** Why the plan could not be read while the attempt was, one sentence by its kind, or null */
  planFailure: string | null
  /** When the read under way was asked, or null while none is */
  askedAt: number | null
  /** Reads the execution again now, an ended one included */
  refresh: () => void
}

/**
 * One attempt as the run-state service holds it. The plan is read once and apart from the attempt, so a plan that cannot be read
 * leaves the attempt's own answer standing: the read rejects only when the attempt itself cannot be read.
 * @param ref - The attempt
 * @returns The attempt, its plan, and why the plan is missing when its read failed
 */
export async function readState(ref: AttemptRef): Promise<StateRead> {
  const key = `${ref.host}/${ref.run}/${ref.attempt}`
  const held = statePlans.get(key) ?? null
  const planned: Promise<Pick<StateRead, 'plan' | 'planFailure'>> =
    held === null
      ? STATE_CLIENT.plan(ref).then(
          (plan) => ({ plan, planFailure: null }),
          (planFailure: unknown) => ({ plan: null, planFailure })
        )
      : promiseResolve({ plan: held, planFailure: null })
  const attempt = await STATE_CLIENT.attempt(ref)
  const { plan, planFailure } = await planned
  if (plan !== null) statePlans.set(key, plan)
  return { attempt, plan, planFailure }
}

/**
 * The execution of one attempt of a run, read from the run-state service and read again a fixed interval after each read settles,
 * while the attempt is under way, or its plan is still owed, and the tab is visible. An attempt that ended is kept for the visit and
 * never asked for again, unless the reader asks. A read that fails says why by its kind and is tried again at the same pace; it never
 * clears an execution an earlier read produced.
 * @param id - The run id, or null for none
 * @param attempt - Which of its attempts, or null for none
 * @param visible - Whether the tab is visible
 * @param onRead - Called after each read that answered, with what it produced
 * @returns The execution and how it is being read
 */
export function useExecution(
  id: number | null,
  attempt: number | null,
  visible: boolean,
  onRead: (execution: Execution) => void
): FollowedExecution {
  const [execution, setExecution] = useState<Execution | null>(null)
  // why: the read decides what to keep from the execution it last produced without re-running when that execution changes
  const latest = useRef<Execution | null>(null)
  latest.current = execution
  const [pending, setPending] = useState<Pending>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [planFailure, setPlanFailure] = useState<string | null>(null)
  const [askedAt, setAskedAt] = useState<number | null>(null)
  const [tick, setTick] = useState(0)
  const refresh = useCallback(() => {
    endedExecutions.delete(`${id}/${attempt}`)
    setTick((count) => count + 1)
  }, [id, attempt])
  const holds = (shown: Execution | null): boolean => shown !== null && shown.run.id === id && shown.run.attempt === attempt

  useEffect(() => {
    setAskedAt(null)
    if (id === null || attempt === null) {
      setExecution(null)
      setPending(null)
      setFailure(null)
      setPlanFailure(null)
      return
    }
    const kept = endedExecutions.get(`${id}/${attempt}`)
    if (kept !== undefined) {
      setExecution(kept)
      setPending(null)
      setFailure(null)
      setPlanFailure(null)
      return
    }
    const shown = latest.current !== null && latest.current.run.id === id && latest.current.run.attempt === attempt
    // why: a hidden tab keeps what it has; the read resumes when the tab is shown again
    if (!visible && shown) return
    if (!shown) {
      setPending({ state: 'loading', detail: null })
      setFailure(null)
      setPlanFailure(null)
    }
    let abandoned = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async (): Promise<void> => {
      setAskedAt(dateNow())
      let again = true
      try {
        const answer = await readState(stateRefOf(STATE_HOST, id, attempt))
        if (abandoned) return
        if (answer.attempt === null) {
          // why: the service holding no such attempt is an answer, and asking again would not change it
          again = false
          setExecution(null)
          setPending({ state: 'empty', detail: null })
          setFailure(null)
          setPlanFailure(null)
        } else {
          const produced = fromState(answer.attempt, answer.plan, dateNow())
          // why: an attempt that has ended changes no more, so it is read again only while the read of its plan is what failed
          again = produced.status !== 'completed' || answer.planFailure !== null
          // why: an attempt the service gave up waiting for reads as running again once it reports, so only one that holds an end is kept
          if (!again && !produced.abandoned) endedExecutions.set(`${id}/${attempt}`, produced)
          setExecution(produced)
          setPlanFailure(answer.planFailure === null ? null : describeFailure(answer.planFailure))
          setPending(null)
          setFailure(null)
          onRead(produced)
        }
      } catch (error) {
        if (abandoned) return
        const kept = latest.current !== null && latest.current.run.id === id && latest.current.run.attempt === attempt
        if (kept) setFailure(describeFailure(error))
        else setPending(pendingOf(error))
      }
      setAskedAt(null)
      if (!again || !visible) return
      // why: the next read is asked only once this one has settled, so a slow answer is applied and never abandoned for a new request
      timer = setTimeout(() => void read(), STATE_POLL_MS)
    }
    void read()
    return () => {
      abandoned = true
      clearTimeout(timer)
    }
  }, [id, attempt, visible, tick, onRead])

  return { execution: holds(execution) ? execution : null, pending, failure, planFailure, askedAt, refresh }
}
