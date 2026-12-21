'use client'

import type { RunSummary } from '@/lib/ci/run-browser'
import type { QueuedRun } from '@hyperfrontend/forge/runs'
import { describeFailure } from '@/components/ci/placeholder'
import { useCallback, useEffect, useRef, useState } from 'react'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { STATE_CLIENT, STATE_IDLE_POLL_MS, STATE_LISTED_RUNS, STATE_POLL_MS } from './run-state/client'
import { queuedBeside, summaryOfState } from './run-state/convert'

/** The runs the run-state service lists, and how the page's reads of that list stand. */
export interface Runs {
  /** The runs of the last read the service answered, newest first; empty before one did */
  runs: readonly RunSummary[]
  /** The runs the host has queued that the list does not hold yet, newest first, as of the same read; empty while the host reports none */
  queued: readonly RunSummary[]
  /** When the service last answered the list, or null before it has */
  readAt: number | null
  /** Why the last read failed, one sentence by its kind, or null when it answered or none has settled */
  failure: string | null
  /** When the read under way was asked, or null while none is */
  askedAt: number | null
  /** Reads the list again now, unless a read is already under way */
  refresh: () => void
}

/** No runs: the list before the service has answered. */
const NO_RUNS: readonly RunSummary[] = []

/** No queued run: what the page shows where the service holds none or its queued list could not be read. */
const NO_QUEUED: readonly QueuedRun[] = []

/**
 * The runs the run-state service lists, the page's one source. The list is read on mount, again after each read settles while the tab
 * is visible, and at once when asked: soon while a run it lists is under way, a run is queued or its last read failed, and seldom while
 * every run has ended, when it is read only to find a run that started since. Each read also asks for the runs the host has queued
 * that the list does not hold yet. A read that fails leaves the last list in place, and its failure and the time of the last answer
 * are the caller's to show.
 * @param visible - Whether the tab is visible
 * @returns The runs, the queued ones, when they were read, and why the last read failed if it did
 */
export function useRuns(visible: boolean): Runs {
  const [runs, setRuns] = useState<readonly RunSummary[]>(NO_RUNS)
  const [queued, setQueued] = useState<readonly RunSummary[]>(NO_RUNS)
  const [readAt, setReadAt] = useState<number | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [askedAt, setAskedAt] = useState<number | null>(null)
  const [tick, setTick] = useState(0)
  // why: the schedule reads whether the tab is visible when a read settles, without a change of visibility abandoning a read under way
  const shown = useRef(visible)
  shown.current = visible
  // why: a read under way is never asked for twice, and a tab shown again reads at once only when its schedule had stopped
  const reading = useRef(false)
  const idle = useRef(false)
  const refresh = useCallback(() => {
    if (!reading.current) setTick((count) => count + 1)
  }, [])

  useEffect(() => {
    let abandoned = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = (): void => {
      reading.current = true
      idle.current = false
      setAskedAt(dateNow())
      // why: a read that fails is tried again as soon as a moving list is read, since nothing says the list holds still
      let every = STATE_POLL_MS
      // why: the queued runs are an addition to the list, so a read of them that fails shows none and leaves the list's own read to judge the service
      const asked = STATE_CLIENT.queued().catch(() => NO_QUEUED)
      void STATE_CLIENT.runs({ limit: STATE_LISTED_RUNS })
        .then(
          async (page) => {
            const held = await asked
            if (abandoned) return
            const listed = page.runs.map(summaryOfState).sort((left, right) => right.at - left.at || right.id - left.id)
            const waiting = queuedBeside(held, listed)
            // why: only a run under way changes between two reads, so a list whose every run has ended, and that waits on no queued run, is read again just to find a new run
            if (waiting.length === 0 && listed.every((run) => run.status === 'completed')) every = STATE_IDLE_POLL_MS
            setRuns(listed)
            setQueued(waiting)
            setReadAt(dateNow())
            setFailure(null)
          },
          (error: unknown) => {
            if (!abandoned) setFailure(describeFailure(error))
          }
        )
        .then(() => {
          if (abandoned) return
          reading.current = false
          setAskedAt(null)
          if (!shown.current) {
            idle.current = true
            return
          }
          // why: the next read is asked only once this one has settled, so an answer slower than the interval is applied and never abandoned
          timer = setTimeout(read, every)
        })
    }
    read()
    return () => {
      abandoned = true
      reading.current = false
      clearTimeout(timer)
    }
  }, [tick])

  useEffect(() => {
    if (visible && idle.current) setTick((count) => count + 1)
  }, [visible])

  return { runs, queued, readAt, failure, askedAt, refresh }
}
