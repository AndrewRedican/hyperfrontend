'use client'

import type { Pending } from '@/components/ci/placeholder'
import type { RunSummary } from '@/lib/ci/run-browser'
import { pendingOf } from '@/components/ci/placeholder'
import { useCallback, useEffect, useState } from 'react'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { STATE_CLIENT, STATE_HOST, STATE_POLL_MS, stateRefOf } from './run-state/client'
import { summaryOfAttempt } from './run-state/convert'

/** A run asked of the service by its id, because the list does not reach it. */
export interface SoughtRun {
  /** The run, once the service answered with one of its attempts; null before, and when it holds none */
  summary: RunSummary | null
  /** Loading while the service is asked, empty where it holds no such run, an error where the read failed; null when nothing is sought or the run is here */
  pending: Pending
  /** Asks again now */
  retry: () => void
}

/** What asking for one run came to. */
interface Found {
  /** The run id asked for */
  id: number
  /** The run, or null where the service holds none */
  summary: RunSummary | null
  /** Why the read failed, or null when it answered */
  failure: Pending
}

/**
 * A run the page's fragment names and the list does not hold: the list reaches the newest runs only, while the service keeps more,
 * so the service is asked for the run itself before the page says it is not there. A read that fails is tried again at the
 * service's pace.
 * @param id - The run id, or null when no run is sought
 * @param attempt - The attempt the fragment names, or null for the first
 * @returns The run, or why it is not here
 */
export function useSoughtRun(id: number | null, attempt: number | null): SoughtRun {
  const [found, setFound] = useState<Found | null>(null)
  const [tick, setTick] = useState(0)
  const retry = useCallback(() => setTick((count) => count + 1), [])

  useEffect(() => {
    if (id === null) return
    let abandoned = false
    let timer: ReturnType<typeof setTimeout> | undefined
    STATE_CLIENT.attempt(stateRefOf(STATE_HOST, id, attempt ?? 1)).then(
      (state) => {
        if (!abandoned) setFound({ id, summary: state === null ? null : summaryOfAttempt(state), failure: null })
      },
      (error: unknown) => {
        if (abandoned) return
        setFound({ id, summary: null, failure: pendingOf(error) })
        timer = setTimeout(() => setTick((count) => count + 1), STATE_POLL_MS)
      }
    )
    return () => {
      abandoned = true
      clearTimeout(timer)
    }
  }, [id, attempt, tick])

  if (id === null) return { summary: null, pending: null, retry }
  if (found === null || found.id !== id) return { summary: null, pending: { state: 'loading', detail: null }, retry }
  if (found.summary !== null) return { summary: found.summary, pending: null, retry }
  return { summary: null, pending: found.failure ?? { state: 'empty', detail: null }, retry }
}
