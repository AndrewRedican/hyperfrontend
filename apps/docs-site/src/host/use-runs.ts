'use client'

import type { RunSummary } from '@/lib/ci/run-browser'
import type { PollPace } from './pace'
import { describeFailure } from '@/components/ci/placeholder'
import { useCallback, useEffect, useRef, useState } from 'react'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { paceAfter } from './pace'
import { STATE_CLIENT, STATE_LISTED_RUNS } from './run-state/client'
import { summaryOfState } from './run-state/convert'

/** The runs the run-state service lists, and how the page's reads of that list stand. */
export interface Runs {
  /** The runs of the last read the service answered, newest first; empty before one did */
  runs: readonly RunSummary[]
  /** When the service last answered the list, or null before it has */
  readAt: number | null
  /** Why the last read failed, one sentence by its kind, or null when it answered or none has settled */
  failure: string | null
  /** When the read under way was asked, or null while none is */
  askedAt: number | null
  /** When the list is read next, or null while a read is under way or the tab is hidden */
  pace: PollPace | null
  /** Reads the list again now, unless a read is already under way */
  refresh: () => void
}

/** No runs: the list before the service has answered. */
const NO_RUNS: readonly RunSummary[] = []

/**
 * The runs the run-state service lists, the page's one source. The list is read on mount, again a fixed interval after each read
 * settles while the tab is visible, and at once when asked. A read that fails leaves the last list in place, and its failure and the
 * time of the last answer are the caller's to show.
 * @param visible - Whether the tab is visible
 * @returns The runs, when they were read, and why the last read failed if it did
 */
export function useRuns(visible: boolean): Runs {
  const [runs, setRuns] = useState<readonly RunSummary[]>(NO_RUNS)
  const [readAt, setReadAt] = useState<number | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [askedAt, setAskedAt] = useState<number | null>(null)
  const [pace, setPace] = useState<PollPace | null>(null)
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
      setPace(null)
      void STATE_CLIENT.runs({ limit: STATE_LISTED_RUNS })
        .then(
          (page) => {
            if (abandoned) return
            setRuns(page.runs.map(summaryOfState).sort((left, right) => right.at - left.at || right.id - left.id))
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
          const next = paceAfter(dateNow())
          setPace(next)
          timer = setTimeout(read, next.everyMs)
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

  return { runs, readAt, failure, askedAt, pace, refresh }
}
