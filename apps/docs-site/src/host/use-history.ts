'use client'

import type { DurationHistory, HistoryState } from '@/lib/ci/estimate'
import type { RunRecord } from '@/lib/ci/model'
import type { RunSummary } from '@/lib/ci/run-browser'
import { HISTORY_RUNS, historyOf } from '@/lib/ci/estimate'
import { useEffect, useMemo, useState } from 'react'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { STATE_CLIENT, STATE_HOST, stateRefOf } from './run-state/client'
import { recordOfState } from './run-state/convert'

/** The history a run is estimated from. */
export interface FollowedHistory {
  /** The history, or null until it is read */
  history: DurationHistory | null
  /** Where it stands */
  state: HistoryState
}

/** What a read of some runs came to. */
interface Loaded {
  /** The runs read, joined */
  key: string
  /** The history, or null when no run could be read */
  history: DurationHistory | null
}

/**
 * The main runs before a run that ended, newest first.
 * @param runs - Every run the service lists
 * @param selected - The run to estimate
 * @returns One key per run: the run and its newest attempt, at most {@link HISTORY_RUNS}
 */
function earlierRunsFor(runs: readonly RunSummary[], selected: RunSummary): string[] {
  return runs
    .filter((run) => run.workflow === 'ci' && run.status === 'completed' && run.id !== selected.id && run.at < selected.at)
    .sort((left, right) => right.at - left.at)
    .map((run) => `${run.id}/${run.attempt}`)
    .slice(0, HISTORY_RUNS)
}

/**
 * One run of the history: the attempt the service holds, in the shape the estimates read durations from.
 * @param key - A run and its attempt
 * @returns The attempt's record, or null when the attempt or its plan cannot be read
 */
async function readRun(key: string): Promise<RunRecord | null> {
  try {
    const [run = '', attempt = ''] = key.split('/')
    const ref = stateRefOf(STATE_HOST, Number(run), Number(attempt))
    const [state, plan] = [await STATE_CLIENT.attempt(ref), await STATE_CLIENT.plan(ref)]
    return state === null || plan === null ? null : recordOfState(state, plan)
  } catch {
    return null
  }
}

/**
 * What the runs before a run say about how long its tasks take: the ended main runs the run-state service lists, read once each
 * and kept for the visit. Nothing is read until it is wanted.
 * @param runs - Every run the service lists
 * @param selected - The run to estimate, or null
 * @param wanted - Whether an estimate or an expected duration is on show
 * @returns The history and where it stands
 */
export function useHistory(runs: readonly RunSummary[], selected: RunSummary | null, wanted: boolean): FollowedHistory {
  const key = useMemo(() => (selected === null ? '' : earlierRunsFor(runs, selected).join(',')), [runs, selected])
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  useEffect(() => {
    if (!wanted || key === '') return
    let abandoned = false
    void promiseAll(key.split(',').map(readRun)).then((records: (RunRecord | null)[]) => {
      if (abandoned) return
      const read = records.filter((record): record is RunRecord => record !== null)
      setLoaded({ key, history: read.length === 0 ? null : historyOf(read) })
    })
    return () => {
      abandoned = true
    }
  }, [key, wanted])

  if (!wanted) return { history: loaded?.key === key ? loaded.history : null, state: 'idle' }
  if (key === '') return { history: null, state: 'error' }
  if (loaded?.key !== key) return { history: null, state: 'loading' }
  return { history: loaded.history, state: loaded.history === null ? 'error' : 'ready' }
}
