'use client'

import type { CheckRunsPage, GitHubRun } from '@/lib/ci/model'
import type { Observation, PlanSummary, RunSummary } from '@/lib/ci/run-browser'
import { rateLimit, readCached } from '@/lib/ci/cache'
import { epochOf, planCheckFor, planOfCheck } from '@/lib/ci/execution'
import { observeAttempt } from '@/lib/ci/run-browser'
import { API_URL, planChecksUrl } from '@/lib/ci/sources'
import { useEffect, useMemo } from 'react'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { COMPLETED_MAX_AGE_MS } from './use-execution'

/** How many of the hour's requests must be left before a plan is read for a row nobody opened: the followed run comes first. */
const SPARE_REQUESTS = 30

/**
 * Reads the plan of each listed run that has none: a pull request run leaves no record, and
 * GitHub lists a run without its plan, so its row would say less than a recorded run's until
 * someone opened it. One request a run, once, kept for later visits, one run at a time, and only
 * while the hour's requests are plentiful and no run is being followed live.
 * @param rows - The runs on the page of the browser
 * @param listed - The runs GitHub listed, by id
 * @param idle - Whether no run is being followed live
 * @param token - The reader's token, or null
 * @param onPlan - Told each plan read
 */
export function usePlans(
  rows: readonly RunSummary[],
  listed: ReadonlyMap<number, GitHubRun>,
  idle: boolean,
  token: string | null,
  onPlan: (id: number, plan: PlanSummary) => void
): void {
  // why: the rows change identity with every tick of the list, and only which runs lack a plan matters
  const wanted = useMemo(
    () =>
      rows
        .filter((run) => run.plan === null && run.status === 'completed' && listed.has(run.id))
        .map((run) => run.id)
        .join(','),
    [rows, listed]
  )

  useEffect(() => {
    if (!idle || wanted === '') return
    let abandoned = false
    void (async () => {
      for (const id of wanted.split(',').map((text) => parseInt(text, 10))) {
        const run = listed.get(id)
        const rate = rateLimit()
        if (abandoned || run === undefined || (rate.remaining !== null && rate.remaining < SPARE_REQUESTS)) return
        try {
          const named = await readCached<CheckRunsPage>(planChecksUrl(run.head_sha), { maxAgeMs: COMPLETED_MAX_AGE_MS, token })
          const check = planCheckFor(named.value.check_runs, epochOf(run.created_at), run.id)
          const plan = check === null ? null : planOfCheck(check)
          if (plan !== null && !abandoned)
            onPlan(id, {
              mode: plan.mode,
              main: plan.main,
              environments: plan.environments,
              chains: plan.chains.length,
              tasks: plan.chains.reduce((count, chain) => count + chain.tasks.length, 0),
            })
        } catch {
          // why: a plan that cannot be read leaves its row saying so, which it already does
          return
        }
      }
    })()
    return () => {
      abandoned = true
    }
  }, [wanted, idle, token, listed, onPlan])
}

/**
 * Reads how each earlier attempt of the selected run ended, when neither a record nor a read of
 * its execution has said: GitHub's own word on the attempt, one request each, which never changes
 * and is kept for later visits. Without it a run started again would list its earlier attempts
 * with nothing known of them until each was opened.
 * @param summary - The selected run, or null
 * @param token - The reader's token, or null
 * @param onAttempt - Told what GitHub says of each attempt
 */
export function useAttempts(summary: RunSummary | null, token: string | null, onAttempt: (observation: Observation) => void): void {
  const id = summary?.id ?? null
  const wanted = useMemo(
    () =>
      summary === null || summary.listed === false
        ? ''
        : summary.attempts
            .filter((attempt) => attempt.status === null && attempt.record === null && attempt.attempt < summary.attempt)
            .map((attempt) => attempt.attempt)
            .join(','),
    [summary]
  )

  useEffect(() => {
    if (id === null || wanted === '') return
    let abandoned = false
    void (async () => {
      for (const attempt of wanted.split(',')) {
        const rate = rateLimit()
        if (abandoned || (rate.remaining !== null && rate.remaining < SPARE_REQUESTS)) return
        try {
          const entry = await readCached<GitHubRun>(`${API_URL}/actions/runs/${id}/attempts/${attempt}`, {
            maxAgeMs: COMPLETED_MAX_AGE_MS,
            token,
          })
          if (!abandoned) onAttempt(observeAttempt(entry.value, entry.fetchedAt))
        } catch {
          // why: an attempt GitHub will not describe stays listed as unread, which it already is
          return
        }
      }
    })()
    return () => {
      abandoned = true
    }
  }, [id, wanted, token, onAttempt])
}
