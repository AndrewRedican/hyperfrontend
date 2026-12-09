'use client'

import type { Pending } from '@/components/ci/placeholder'
import type { RunSummary } from '@/lib/ci/run-browser'
import type { RunList } from './github/use-run-list'
import { pendingOf } from '@/components/ci/placeholder'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { useRunList } from './github/use-run-list'
import { STATE_CLIENT, STATE_LISTED_RUNS, STATE_POLL_MS } from './run-state/client'
import { summaryOfState } from './run-state/convert'
import { joinRuns } from './sources'

/** The runs the page knows, with where the run-state service's list stands. */
export interface Runs extends RunList {
  /** Why the service's list is not here yet, or null once it is; the records and GitHub alone still make a browser */
  statePending: Pending
}

/**
 * The runs the run-state service, the records branch and GitHub list, each once: the service's
 * word on a run it holds stands over the others', which remain the source for the runs it does not
 * hold. The service is read on mount, every few seconds while the tab is visible, and at once when
 * asked; any source failing leaves the others' runs in place.
 * @param token - The reader's token for GitHub, or null
 * @param visible - Whether the tab is visible
 * @returns The runs and the state of each source
 */
export function useRuns(token: string | null, visible: boolean): Runs {
  const list = useRunList(token, visible)
  const [held, setHeld] = useState<RunSummary[] | null>(null)
  const [statePending, setStatePending] = useState<Pending>({ state: 'loading', detail: null })
  const [tick, setTick] = useState(0)
  const { refresh: refreshList } = list

  useEffect(() => {
    let abandoned = false
    let timer: ReturnType<typeof setTimeout> | undefined
    void STATE_CLIENT.runs({ limit: STATE_LISTED_RUNS }).then(
      (page) => {
        if (abandoned) return
        setHeld(page.runs.map(summaryOfState))
        setStatePending(page.runs.length === 0 ? { state: 'empty', detail: null } : null)
      },
      (error: unknown) => {
        if (!abandoned) setStatePending(pendingOf(error))
      }
    )
    if (visible) timer = setTimeout(() => setTick((count) => count + 1), STATE_POLL_MS)
    return () => {
      abandoned = true
      clearTimeout(timer)
    }
  }, [tick, visible])

  const refresh = useCallback(
    (force = false) => {
      setTick((count) => count + 1)
      refreshList(force)
    },
    [refreshList]
  )
  const runs = useMemo(() => joinRuns(held, list.runs), [held, list.runs])
  return { ...list, runs, refresh, statePending }
}
