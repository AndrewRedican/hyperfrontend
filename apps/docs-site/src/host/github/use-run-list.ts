'use client'

import type { Pending } from '@/components/ci/placeholder'
import type { Execution } from '@/lib/ci/execution'
import type { RunIndex } from '@/lib/ci/model'
import type { Observation, Observations, PlanSummary, Plans, RunSummary } from '@/lib/ci/run-browser'
import type { CacheEntry } from './cache'
import type { GitHubRun, RunsPage } from './model'
import { pendingOf } from '@/components/ci/placeholder'
import { attemptKey, observe } from '@/lib/ci/run-browser'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { rateLimit, readCached } from './cache'
import { FetchFailure } from './fetch'
import { affordsList, listPace } from './poll'
import { mergeRuns } from './runs'
import { API_URL, CI_WORKFLOW_FILE, PR_WORKFLOW_FILE, RECORDS_URL } from './sources'

/** How old the lists may be before an unforced read asks for them again, in milliseconds. */
export const LIST_MAX_AGE_MS = 60_000

/** How many runs of each workflow GitHub is asked for. */
const LISTED_RUNS = 30

/** The address of the records index. */
export const INDEX_URL = `${RECORDS_URL}/index.json`

/**
 * The addresses of the runs GitHub lists, one per workflow: the repository's own list is mostly
 * the status workflows each merge starts, which push the pipeline's runs off its first page.
 */
export const RUNS_URLS: readonly string[] = [CI_WORKFLOW_FILE, PR_WORKFLOW_FILE].map(
  (file) => `${API_URL}/actions/workflows/${file}/runs?per_page=${LISTED_RUNS}`
)

/** Where what earlier visits read of finished attempts is kept, in the reader's own browser. */
const SEEN_STORAGE_KEY = 'hyperfrontend-ci:seen'

/** Where the plans read on their own are kept, in the reader's own browser: a run's plan never changes. */
const PLANS_STORAGE_KEY = 'hyperfrontend-ci:plans'

/** How many finished attempts are kept between visits. */
const SEEN_LIMIT = 120

/** The runs the page knows, from every source. */
export interface RunList {
  /** Every run, newest first */
  runs: RunSummary[]
  /** The runs GitHub listed, by id, for what the summaries leave out */
  listed: ReadonlyMap<number, GitHubRun>
  /** Why the records are not here yet, or null once they are */
  indexPending: Pending
  /** Why GitHub's list is not here yet, or null once it is; the records alone still make a browser */
  listPending: Pending
  /** When GitHub's list was last read, or null */
  readAt: number | null
  /** Reads both lists again; at once and past any copy when forced, else when they are old enough */
  refresh: (force?: boolean) => void
  /** Keeps what a read of an execution learned, so the list says what the views say */
  note: (execution: Execution) => void
  /** Keeps the plan read for a run whose execution was not */
  notePlan: (id: number, plan: PlanSummary) => void
  /** Keeps GitHub's word on an attempt whose execution was not read */
  noteAttempt: (observation: Observation) => void
}

/**
 * What earlier visits read of finished attempts.
 * @returns The observations, by attempt; none when storage is unavailable or holds nothing readable
 */
function restoreSeen(): Map<string, Observation> {
  try {
    const text = window.localStorage.getItem(SEEN_STORAGE_KEY)
    const kept = text === null ? [] : (parse(text) as Observation[])
    return createMap(kept.map((observation) => [attemptKey(observation.id, observation.attempt), observation] as const))
  } catch {
    return createMap()
  }
}

/**
 * Keeps what this visit read of finished attempts for the next one: what an attempt ended as never changes.
 * @param observed - The observations
 */
function persistSeen(observed: Observations): void {
  try {
    const finished = [...observed.values()]
      .filter((observation) => observation.status === 'completed')
      .sort((left, right) => right.readAt - left.readAt)
      .slice(0, SEEN_LIMIT)
    window.localStorage.setItem(SEEN_STORAGE_KEY, stringify(finished))
  } catch {
    // why: storage can be blocked or full; the observations then live for the page alone
  }
}

/**
 * The runs the records branch and GitHub list, joined with what the reads of executions learned.
 * Both lists are read on mount, again on a schedule the rate limit sets while the tab is visible,
 * and at once when asked; either source failing leaves the other's runs in place.
 * @param token - The reader's token, or null
 * @param visible - Whether the tab is visible
 * @returns The runs and the state of each source
 */
export function useRunList(token: string | null, visible: boolean): RunList {
  const [index, setIndex] = useState<RunIndex | null>(null)
  const [pages, setPages] = useState<readonly GitHubRun[] | null>(null)
  const [indexPending, setIndexPending] = useState<Pending>({ state: 'loading', detail: null })
  const [listPending, setListPending] = useState<Pending>({ state: 'loading', detail: null })
  const [readAt, setReadAt] = useState<number | null>(null)
  const [observed, setObserved] = useState<Observations>(() => createMap())
  const [plans, setPlans] = useState<Plans>(() => createMap())
  const [tick, setTick] = useState(0)
  const [beat, setBeat] = useState(0)
  // why: the schedule counts from the last read or the last time it asked for one, whichever is later, so a read under way is not asked for twice
  const asked = useRef(0)
  // why: a forced read must pass the copies the cache holds, and the effect reads the flag without re-running for it
  const forced = useRef(false)
  const refresh = useCallback((force = false) => {
    forced.current = forced.current || force
    setTick((count) => count + 1)
  }, [])

  useEffect(() => {
    asked.current = dateNow()
    setObserved((current) => createMap([...restoreSeen(), ...current]))
    try {
      const text = window.localStorage.getItem(PLANS_STORAGE_KEY)
      if (text !== null) setPlans((current) => createMap([...(parse(text) as [number, PlanSummary][]), ...current]))
    } catch {
      // why: storage can be blocked or hold something unreadable; the plans are then read again
    }
  }, [])

  const notePlan = useCallback((id: number, plan: PlanSummary) => {
    setPlans((current) => {
      if (current.has(id)) return current
      const merged = createMap([...current, [id, plan] as const])
      try {
        window.localStorage.setItem(PLANS_STORAGE_KEY, stringify([...merged].slice(-SEEN_LIMIT)))
      } catch {
        // why: storage can be blocked or full; the plan then lives for the page alone
      }
      return merged
    })
  }, [])

  const keep = useCallback((next: Observation, whole: boolean) => {
    setObserved((current) => {
      const key = attemptKey(next.id, next.attempt)
      const held = current.get(key)
      // why: a word on the attempt alone never replaces what a read of its whole execution learned
      if (held !== undefined && !whole) return current
      // why: a read that says nothing new leaves the list as it is, so a poll of an unchanged run renders nothing
      if (held !== undefined && stringify({ ...held, readAt: 0 }) === stringify({ ...next, readAt: 0 })) return current
      const merged = createMap([...current, [key, next] as const])
      if (next.status === 'completed') persistSeen(merged)
      return merged
    })
  }, [])
  const note = useCallback((execution: Execution) => keep(observe(execution), true), [keep])
  const noteAttempt = useCallback((observation: Observation) => keep(observation, false), [keep])

  useEffect(() => {
    // why: the reads are shared with other readers and never aborted; a stale mount only ignores their answers
    const controller = new AbortController()
    const maxAgeMs = forced.current ? 0 : LIST_MAX_AGE_MS
    forced.current = false
    const refusal = (error: unknown): Pending =>
      error instanceof FetchFailure && error.status === 403
        ? { state: 'error', detail: 'GitHub refused the request: the hourly limit is spent.' }
        : pendingOf(error)
    void readCached<RunIndex>(INDEX_URL, { maxAgeMs })
      .then((entry) => {
        if (controller.signal.aborted) return
        setIndex(entry.value)
        setIndexPending(entry.value.runs.length === 0 ? { state: 'empty', detail: null } : null)
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setIndexPending(pendingOf(error))
      })
    let failure: unknown = null
    void promiseAll(
      RUNS_URLS.map((url) =>
        readCached<RunsPage>(url, { maxAgeMs, token, persist: true }).catch((error: unknown) => {
          failure = error
          return null
        })
      )
    ).then((settled: (CacheEntry<RunsPage> | null)[]) => {
      if (controller.signal.aborted) return
      const read = settled.filter((entry): entry is CacheEntry<RunsPage> => entry !== null)
      if (read.length > 0) {
        setPages(read.flatMap((entry) => entry.value.workflow_runs))
        // why: the oldest of the copies is how fresh the list as a whole is
        setReadAt(min(...read.map((entry) => entry.fetchedAt)))
      }
      setListPending(read.length === settled.length ? null : refusal(failure))
    })
    return () => controller.abort()
  }, [tick, token])

  useEffect(() => {
    if (!visible) return
    // why: a new run, or another run's change of state, reaches the page only through the list, so it is read again while someone is looking; a tab shown again after a long while reads at once
    const since = max(readAt ?? 0, asked.current)
    const timer = setTimeout(
      () => {
        asked.current = dateNow()
        if (affordsList(rateLimit())) refresh()
        else setBeat((count) => count + 1)
      },
      max(0, since + listPace(rateLimit()) - dateNow())
    )
    return () => clearTimeout(timer)
  }, [visible, readAt, beat, refresh])

  const listed = useMemo(() => createMap((pages ?? []).map((run) => [run.id, run] as const)), [pages])
  // why: until both sources have answered once, a run would be listed as the one that answered first knows it, a rerun under way as the attempt its record is of
  const settled = indexPending?.state !== 'loading' && listPending?.state !== 'loading'
  const runs = useMemo(
    () => (settled ? mergeRuns(index, pages, observed, readAt, plans) : []),
    [settled, index, pages, observed, readAt, plans]
  )
  return { runs, listed, indexPending, listPending, readAt, refresh, note, notePlan, noteAttempt }
}
