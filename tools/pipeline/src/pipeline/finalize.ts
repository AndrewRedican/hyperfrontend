/**
 * Settles what a run left behind: every task it was running when its job stopped ends as
 * cancelled, and every item it showed running and never ended is shown ended, as cancelled with
 * the tasks that had ended by then when the run stopped short of the chain, and with the chain's
 * own outcome when every task of it has a result.
 *
 * @module pipeline/finalize
 */

import type { RunSink } from '@hyperfrontend/forge/runs'
import type { ChainOutcome, CheckRecords } from './checks'
import type { Plan, RunResults, TaskResult } from './model'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { chainConclusion, chainOutput, checkName } from './checks'
import { Outcome } from './model'

/** What settling needs. */
export interface SettleOptions {
  /** The items the run showed, by name. */
  readonly records: CheckRecords
  /** The plan the run executed, or null when it is not at hand. */
  readonly plan: Plan | null
  /** The results the run wrote so far, or null when it wrote none. */
  readonly results: RunResults | null
  /** The sink they are shown on. */
  readonly sink: RunSink
  /** The commit they are shown beside. */
  readonly commit: string
}

/** One check run settling completed. */
export interface Settled {
  /** The name of the check run. */
  readonly name: string
  /** What it was ended as. */
  readonly conclusion: ChainOutcome
}

/** What settling did. */
export interface Settlement {
  /** The check runs, each completed unless the API would not take its completion. */
  readonly records: CheckRecords
  /** The check runs settled here, with what each was completed as. */
  readonly settled: readonly Settled[]
  /** The names of the check runs the API would not complete, which stay in progress. */
  readonly unsettled: readonly string[]
  /** What the API answered the first of those with, or null when every one was completed. */
  readonly reason: string | null
}

/** Why a task that was running when its job stopped has no outcome of its own. */
export const STOPPED_DETAIL = 'did not end: the job was stopped'

/**
 * The results a stopped run left, closed: every task the file names as running ends as cancelled,
 * from its own start to now, and the run ends now. The results stay incomplete, since the run
 * never reached its end by itself.
 *
 * @param results - What the run's file holds, written as its last task started or ended
 * @param now - When the run is settled, epoch milliseconds
 * @param logOf - The log a task left, workspace-relative, or null when it left none
 * @returns The results with no task running: the ended tasks, then the stopped ones in the order they started
 */
export function closeStopped(results: RunResults, now: number, logOf: (id: string) => string | null): RunResults {
  const stopped = (results.running ?? []).map(
    (task): TaskResult => ({
      ...task,
      outcome: Outcome.Cancelled,
      exitCode: null,
      detail: STOPPED_DETAIL,
      endedAt: now,
      durationMs: now - task.startedAt,
      log: logOf(task.id),
    })
  )
  return { ...results, endedAt: now, durationMs: now - results.startedAt, tasks: [...results.tasks, ...stopped], running: [] }
}

/** What the check run says when the run ended before the chain did. */
const TITLE = 'the run ended before the chain finished'

/**
 * Completes every open check run: with the chain's own conclusion when every task of the chain
 * has a result, which is what a run leaves when the API refused it mid-way, and as cancelled
 * otherwise. Check runs are best-effort, so a completion the API will not take leaves that check
 * run open and is reported, never thrown.
 *
 * @param options - The records, the plan, the partial results, the sink and the commit
 * @returns The records, the check runs settled with their conclusions, and the ones left open with the first reason
 */
export async function settleChecks(options: SettleOptions): Promise<Settlement> {
  const settled: Settled[] = []
  const unsettled: string[] = []
  let reason: string | null = null
  const records: Record<string, CheckRecords[string]> = { ...options.records }
  for (const [name, record] of entries(records)) {
    if (record.completed) continue
    const chain = options.plan?.chains.find((candidate) => checkName(candidate) === name)
    const ended = chain === undefined ? [] : (options.results?.tasks ?? []).filter((task) => task.project === chain.project)
    const whole = chain !== undefined && ended.length === chain.tasks.length
    const conclusion = whole ? chainConclusion(ended) : 'cancelled'
    const partial =
      ended.length === 0 ? `${TITLE}; no task of it had ended` : `${TITLE}; ${ended.length} of ${chain?.tasks.length} tasks had ended`
    const view =
      chain === undefined
        ? { title: TITLE, body: 'The plan the chain belongs to is not at hand.' }
        : chainOutput(chain, ended, whole ? `${ended.length} tasks, ${conclusion}` : partial)
    try {
      await options.sink.show({ commit: options.commit, name, state: conclusion, url: null, handle: record.handle, ...view })
      records[name] = { handle: record.handle, completed: true }
      settled.push({ name, conclusion })
    } catch (error) {
      unsettled.push(name)
      reason ??= error instanceof Error ? error.message : String(error)
    }
  }
  return { records: fromEntries(entries(records)), settled, unsettled, reason }
}
