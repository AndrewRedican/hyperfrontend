'use client'

import type { DurationHistory, HistoryState } from '@/lib/ci/estimate'
import type { RunRecord } from '@/lib/ci/model'
import type { RunSummary } from '@/lib/ci/run-browser'
import { HISTORY_RUNS, historyOf, historyRunsFor } from '@/lib/ci/estimate'
import { useEffect, useMemo, useState } from 'react'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { readCached } from './github/cache'
import { COMPLETED_MAX_AGE_MS } from './github/read'
import { recordUrl } from './github/sources'
import { STATE_CLIENT, stateRefOf } from './run-state/client'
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

/** The prefix of a run the run-state service holds, in the key of what is read. */
const STATE_PREFIX = 'state:'

/**
 * The main runs before a run that the run-state service holds and that ended, newest first.
 * @param runs - Every run known
 * @param selected - The run to estimate
 * @returns One key per run: the service's host, the run and its newest attempt
 */
function stateRunsFor(runs: readonly RunSummary[], selected: RunSummary): string[] {
  return runs
    .filter(
      (run) =>
        run.stateHost !== null && run.workflow === 'ci' && run.status === 'completed' && run.id !== selected.id && run.at < selected.at
    )
    .sort((left, right) => right.at - left.at)
    .map((run) => `${STATE_PREFIX}${run.stateHost}/${run.id}/${run.attempt}`)
    .slice(0, HISTORY_RUNS)
}

/**
 * One run of the history: its record on the records branch, or the attempt the service holds in the shape of one.
 * @param key - A record's path, or a run the service holds
 * @returns The record, or null when it cannot be read
 */
async function readRun(key: string): Promise<RunRecord | null> {
  try {
    if (!key.startsWith(STATE_PREFIX)) return (await readCached<RunRecord>(recordUrl(key), { maxAgeMs: COMPLETED_MAX_AGE_MS })).value
    const [host = '', run = '', attempt = ''] = key.slice(STATE_PREFIX.length).split('/')
    const ref = stateRefOf(host, Number(run), Number(attempt))
    const [state, plan] = [await STATE_CLIENT.attempt(ref), await STATE_CLIENT.plan(ref)]
    return state === null || plan === null ? null : recordOfState(state, plan)
  } catch {
    return null
  }
}

/**
 * What the runs before a run say about how long its tasks take: the main runs the run-state
 * service holds first, then the records of the records branch, read once each and kept for the
 * visit. Nothing is read until it is wanted.
 * @param runs - Every run known
 * @param selected - The run to estimate, or null
 * @param wanted - Whether an estimate or an expected duration is on show
 * @returns The history and where it stands
 */
export function useHistory(runs: readonly RunSummary[], selected: RunSummary | null, wanted: boolean): FollowedHistory {
  const key = useMemo(
    () => (selected === null ? '' : [...stateRunsFor(runs, selected), ...historyRunsFor(runs, selected)].slice(0, HISTORY_RUNS).join(',')),
    [runs, selected]
  )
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
