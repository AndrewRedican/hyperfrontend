/**
 * The records the main workflow keeps on the `ci-records` branch: the plan and every
 * environment's results of each attempt of a run under `runs/<run id>-<attempt>.json`, and
 * `index.json`, the newest runs first, each with the little a list needs and the attempts
 * recorded for it. A rerun adds an attempt beside the ones before it and replaces none. A record
 * keeps each task's first reasons only, and the branch keeps the records of every run the index
 * lists and no other.
 *
 * @module pipeline/records
 */

import type { ExplorerDocument } from './explorer'
import type {
  Chain,
  Environment,
  Outcome as OutcomeKind,
  Plan,
  PlanMode,
  PlanReason,
  PlanTask,
  RunResults,
  SkippedTask,
  TaskResult,
} from './model'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { Outcome } from './model'

/** The schema of the records. */
export const RECORDS_SCHEMA = 1

/** How many runs the index keeps, and so how many run records the branch holds. */
export const INDEX_LIMIT = 50

/** How many reasons a record keeps for each task; the run's `pipeline-plan` artifact holds them all. */
export const REASON_LIMIT = 5

/** The reasons a record keeps for a task. */
export interface RecordedReasons {
  /** The first reasons, up to the limit. */
  readonly reasons: readonly PlanReason[]
  /** How many more the plan gave. */
  readonly reasonsOmitted: number
}

/** A task of a recorded plan. */
export type RecordedTask = Omit<PlanTask, 'reasons'> & RecordedReasons

/** A skipped task of a recorded plan. */
export type RecordedSkip = Omit<SkippedTask, 'reasons'> & RecordedReasons

/** A chain of a recorded plan. */
export interface RecordedChain extends Omit<Chain, 'tasks'> {
  /** The tasks, prerequisites first. */
  readonly tasks: readonly RecordedTask[]
}

/** A plan as a record keeps it: every task, with its first reasons. */
export interface RecordedPlan extends Omit<Plan, 'chains' | 'skipped'> {
  /** The chains, in scheduling order. */
  readonly chains: readonly RecordedChain[]
  /** The tasks the selection skipped. */
  readonly skipped: readonly RecordedSkip[]
}

/** A task's result as a record keeps it: without the reasons its plan task gives. */
export type RecordedResult = Omit<TaskResult, 'reasons'>

/** An environment's results as a record keeps them. */
export interface RecordedResults extends Omit<RunResults, 'tasks'> {
  /** What every task ended as. */
  readonly tasks: readonly RecordedResult[]
}

/** Which workflow run a record is of. */
export interface RunIdentity {
  /** The run id. */
  readonly id: number
  /** The run number. */
  readonly number: number
  /** The run attempt. */
  readonly attempt: number
  /** The commit. */
  readonly sha: string
  /** The ref. */
  readonly ref: string
  /** The event that started it. */
  readonly event: string
  /** The run's page. */
  readonly url: string
  /** Who started this attempt, as GitHub names them; absent from a record written before runs kept it. */
  readonly actor?: string
  /** The first line of the head commit's message; absent from a record written before runs kept it. */
  readonly title?: string
}

/** What a run ended as, over every environment. */
export const RunOutcome = freeze({
  /** Every task of every environment succeeded. */
  Success: 'success',
  /** A task failed or was skipped behind a failure. */
  Failure: 'failure',
  /** A task was cancelled. */
  Cancelled: 'cancelled',
  /** An environment's results are missing or did not reach the end. */
  Incomplete: 'incomplete',
} as const)

/** One of the outcomes. */
export type RunOutcome = (typeof RunOutcome)[keyof typeof RunOutcome]

/** The record of one run. */
export interface RunRecord {
  /** The schema. */
  readonly schema: typeof RECORDS_SCHEMA
  /** Which run. */
  readonly run: RunIdentity
  /** When the record was written, epoch milliseconds. */
  readonly recordedAt: number
  /** The plan the run executed. */
  readonly plan: RecordedPlan
  /** Each environment's results, when the run uploaded them. */
  readonly results: Partial<Record<Environment, RecordedResults>>
}

/** One attempt of a run as the index lists it. */
export interface AttemptEntry {
  /** Which attempt. */
  readonly attempt: number
  /** When its record was written, epoch milliseconds. */
  readonly recordedAt: number
  /** What the run stood as once the attempt ended. */
  readonly outcome: RunOutcome
  /** When the first environment the attempt executed started, or null when it executed none. */
  readonly startedAt: number | null
  /** When the last environment the attempt executed ended, or null when it executed none. */
  readonly endedAt: number | null
  /** The environments the attempt executed itself; a rerun of some jobs carries the others over from an earlier attempt. */
  readonly executed: readonly Environment[]
  /** Who started the attempt; absent when its record does not say. */
  readonly actor?: string
}

/** One run as the index lists it: its newest attempt, and every attempt recorded. */
export interface RunIndexEntry extends RunIdentity {
  /** When the record was written, epoch milliseconds. */
  readonly recordedAt: number
  /** Whether the plan was selected or ran everything. */
  readonly mode: PlanMode
  /** Whether the plan published. */
  readonly main: boolean
  /** The environments the plan had chains for. */
  readonly environments: readonly Environment[]
  /** How many chains. */
  readonly chains: number
  /** How many tasks. */
  readonly tasks: number
  /** What the run ended as. */
  readonly outcome: RunOutcome
  /** When the first environment the newest attempt executed started, or null when none did; absent from an entry written before the index kept times. */
  readonly startedAt?: number | null
  /** When the last environment the newest attempt executed ended, or null when none did; absent like the start. */
  readonly endedAt?: number | null
  /** Every attempt recorded, oldest first; absent from an entry written before attempts were kept apart, whose one record is `runs/<run id>.json`. */
  readonly attempts?: readonly AttemptEntry[]
}

/** The index of the records. */
export interface RunIndex {
  /** The schema. */
  readonly schema: typeof RECORDS_SCHEMA
  /** The runs, newest first. */
  readonly runs: readonly RunIndexEntry[]
}

/**
 * The record of a run.
 *
 * @param run - Which run
 * @param plan - The plan it executed
 * @param results - Each environment's results that it uploaded
 * @param recordedAt - When the record is written
 * @returns The record, stamped with its schema
 */
export function runRecord(run: RunIdentity, plan: Plan, results: Partial<Record<Environment, RunResults>>, recordedAt: number): RunRecord {
  const kept: Partial<Record<Environment, RecordedResults>> = {}
  for (const environment of keys(results) as Environment[]) {
    const found = results[environment] as RunResults
    kept[environment] = { ...found, tasks: found.tasks.map(withoutReasons) }
  }
  return { schema: RECORDS_SCHEMA, run, recordedAt, plan: recordedPlan(plan), results: kept }
}

/**
 * A task's result without its reasons, which its plan task already gives.
 *
 * @param result - What the task ended as
 * @returns The result as a record keeps it
 */
function withoutReasons(result: TaskResult): RecordedResult {
  const { id, project, target, environment, outcome, exitCode, detail, startedAt, endedAt, durationMs, log } = result
  return { id, project, target, environment, outcome, exitCode, detail, startedAt, endedAt, durationMs, log }
}

/**
 * Reasons cut to the limit, counting what was left out.
 *
 * @param reasons - Every reason
 * @param limit - How many to keep
 * @returns The first reasons and how many more there were
 */
function capped(reasons: readonly PlanReason[], limit: number): RecordedReasons {
  return { reasons: reasons.slice(0, limit), reasonsOmitted: reasons.length > limit ? reasons.length - limit : 0 }
}

/**
 * A plan as a record keeps it: every task and skip with its first reasons.
 *
 * @param plan - The plan the run executed
 * @param limit - How many reasons to keep for each task
 * @returns The plan with its reasons cut
 */
export function recordedPlan(plan: Plan, limit: number = REASON_LIMIT): RecordedPlan {
  return {
    ...plan,
    chains: plan.chains.map((chain) => ({ ...chain, tasks: chain.tasks.map((task) => ({ ...task, ...capped(task.reasons, limit) })) })),
    skipped: plan.skipped.map((skip) => ({ ...skip, ...capped(skip.reasons, limit) })),
  }
}

/**
 * Where the record of one attempt of a run is kept.
 *
 * @param id - The run id
 * @param attempt - Which attempt
 * @returns The path, relative to the records directory
 */
export function recordPath(id: number, attempt: number): string {
  return `runs/${id}-${attempt}.json`
}

/**
 * Where the one record of a run was kept before attempts were kept apart.
 *
 * @param id - The run id
 * @returns The path, relative to the records directory
 */
export function singleRecordPath(id: number): string {
  return `runs/${id}.json`
}

/**
 * The run records the branch holds that the index no longer lists.
 *
 * @param index - The index after the run was listed
 * @param files - The names in the `runs` directory
 * @returns Their paths, relative to the records directory; names that are not run records are left alone
 */
export function staleRuns(index: RunIndex, files: readonly string[]): string[] {
  const listed = createSet(index.runs.map((run) => `${run.id}`))
  const digits = (text: string | undefined): boolean => text !== undefined && /^\d+$/.test(text)
  return files
    .filter((name) => {
      if (!name.endsWith('.json')) return false
      // why: a record is `<run id>.json` or `<run id>-<attempt>.json`, and nothing else in the directory is touched
      const [id, attempt, ...rest] = name.slice(0, -'.json'.length).split('-')
      return digits(id) && (attempt === undefined || digits(attempt)) && rest.length === 0 && !listed.has(id as string)
    })
    .map((name) => `runs/${name}`)
}

/**
 * The environments an attempt executed itself. A rerun of some jobs downloads the results the
 * other environments uploaded in an earlier attempt, and each results file names the attempt
 * that wrote it.
 *
 * @param record - The record of the attempt
 * @returns The environments whose results the attempt wrote, in plan order; results that name no run count as the attempt's own
 */
export function executedBy(record: RunRecord): Environment[] {
  return record.plan.environments.filter((environment) => {
    const results = record.results[environment]
    if (results === undefined) return false
    return results.run === undefined || results.run === null || results.run.attempt === record.run.attempt
  })
}

/**
 * One attempt as the index lists it.
 *
 * @param record - What the attempt left: its plan and the results it wrote or carried over
 * @returns The attempt, its times spanning the environments it executed itself
 */
export function attemptEntry(record: RunRecord): AttemptEntry {
  const executed = executedBy(record)
  const own = executed.map((environment) => record.results[environment] as RecordedResults)
  return {
    attempt: record.run.attempt,
    recordedAt: record.recordedAt,
    outcome: recordOutcome(record),
    startedAt: own.length === 0 ? null : min(...own.map((results) => results.startedAt)),
    endedAt: own.length === 0 ? null : max(...own.map((results) => results.endedAt)),
    executed,
    ...(record.run.actor === undefined ? {} : { actor: record.run.actor }),
  }
}

/**
 * What a record's run ended as.
 *
 * @param record - The run's record
 * @returns Incomplete when an environment's results are missing or did not end, else the worst task outcome
 */
export function recordOutcome(record: RunRecord): RunOutcome {
  const outcomes: OutcomeKind[] = []
  for (const environment of record.plan.environments) {
    const results = record.results[environment]
    if (results === undefined || !results.complete) return RunOutcome.Incomplete
    outcomes.push(...results.tasks.map((task) => task.outcome))
  }
  if (outcomes.some((outcome) => outcome === Outcome.Failure || outcome === Outcome.Skipped)) return RunOutcome.Failure
  if (outcomes.some((outcome) => outcome === Outcome.Cancelled)) return RunOutcome.Cancelled
  return RunOutcome.Success
}

/**
 * A record as the index lists it.
 *
 * @param record - The record of the run's newest attempt
 * @param earlier - The attempts recorded before it
 * @returns The entry the index lists the run as, every attempt oldest first
 */
export function indexEntry(record: RunRecord, earlier: readonly AttemptEntry[] = []): RunIndexEntry {
  const own = attemptEntry(record)
  return {
    ...record.run,
    recordedAt: record.recordedAt,
    mode: record.plan.mode,
    main: record.plan.main,
    environments: record.plan.environments,
    chains: record.plan.chains.length,
    tasks: record.plan.chains.reduce((count, chain) => count + chain.tasks.length, 0),
    outcome: own.outcome,
    startedAt: own.startedAt,
    endedAt: own.endedAt,
    attempts: [...earlier.filter((attempt) => attempt.attempt !== own.attempt), own].sort((left, right) => left.attempt - right.attempt),
  }
}

/**
 * The index with a run added or replaced, newest first.
 *
 * @param index - The index so far, or null for none
 * @param entry - The run
 * @param limit - How many runs to keep
 * @returns The index, newest first
 */
export function updateIndex(index: RunIndex | null, entry: RunIndexEntry, limit: number = INDEX_LIMIT): RunIndex {
  const others = (index?.runs ?? []).filter((run) => run.id !== entry.id)
  return { schema: RECORDS_SCHEMA, runs: [entry, ...others].sort((left, right) => right.number - left.number).slice(0, limit) }
}

/** What a record is made of. */
export interface RecordOptions {
  /** Which run. */
  readonly run: RunIdentity
  /** The plan it executed. */
  readonly plan: Plan
  /** Each environment's results that it uploaded. */
  readonly results: Partial<Record<Environment, RunResults>>
  /** The explorer document of the graph the plan was made from, or null when the run uploaded none. */
  readonly explorer: ExplorerDocument | null
  /** When the record is written. */
  readonly recordedAt: number
}

/** Where the records live. */
export interface RecordStore {
  /** Writes a JSON document at a path relative to the records directory. */
  readonly write: (path: string, value: unknown) => void
  /** The index so far, or null for none. */
  readonly readIndex: () => RunIndex | null
  /** The record at a path relative to the records directory, or null when it is absent; it may throw when the file does not parse. */
  readonly read: (path: string) => RunRecord | null
  /** The names in a directory relative to the records directory, or none when it is absent. */
  readonly list: (directory: string) => readonly string[]
  /** Removes a file at a path relative to the records directory. */
  readonly remove: (path: string) => void
}

/**
 * The record at a path, or nothing when it is absent or no longer parses: what a record written
 * earlier holds can cost the index its times, and never the run being recorded its own record.
 *
 * @param store - Where the records live
 * @param path - The path, relative to the records directory
 * @returns The record, or null
 */
function held(store: RecordStore, path: string): RunRecord | null {
  try {
    return store.read(path)
  } catch {
    return null
  }
}

/**
 * Who started an attempt and the title of its commit, as a record keeps them.
 *
 * @param actor - The login GitHub gives, or nothing
 * @param message - The head commit's message, whose first line is the title GitHub shows, or nothing
 * @returns The actor and the title, each left out when empty
 */
export function runLabels(actor: string | undefined, message: string | undefined): Pick<RunIdentity, 'actor' | 'title'> {
  const title = (message ?? '').trim().split(/\r?\n/)[0]?.trim() ?? ''
  return { ...(actor === undefined || actor === '' ? {} : { actor }), ...(title === '' ? {} : { title }) }
}

/**
 * The attempts of a run recorded before this one. A run recorded before attempts were kept apart
 * has one record under the run's id alone: it is moved to its attempt's own path, so the attempt
 * being recorded lands beside it and not over it.
 *
 * @param prior - The run as the index lists it so far, or null when it does not
 * @param attempt - The attempt being recorded
 * @param store - Where the records live
 * @returns The earlier attempts, oldest first
 */
function earlierAttempts(prior: RunIndexEntry | null, attempt: number, store: RecordStore): readonly AttemptEntry[] {
  if (prior === null) return []
  if (prior.attempts !== undefined) return prior.attempts.filter((entry) => entry.attempt !== attempt)
  const single = singleRecordPath(prior.id)
  const before = held(store, single)
  if (before === null) return []
  store.remove(single)
  if (before.run.attempt === attempt) return []
  store.write(recordPath(prior.id, before.run.attempt), before)
  return [attemptEntry(before)]
}

/**
 * The index with the times of every run that lacks them, read from its record. An entry written
 * before the index kept times has one record under the run's id alone.
 *
 * @param index - The runs listed, some from before the index kept times
 * @param store - Where the records live
 * @returns The index, each run with its times; null ones where the record cannot be read
 */
function withTimes(index: RunIndex, store: RecordStore): RunIndex {
  return {
    ...index,
    runs: index.runs.map((run) => {
      if (run.startedAt !== undefined) return run
      const before = held(store, singleRecordPath(run.id))
      const { startedAt, endedAt } = before === null ? { startedAt: null, endedAt: null } : attemptEntry(before)
      return { ...run, startedAt, endedAt }
    }),
  }
}

/**
 * Writes the record of one attempt of a run beside the attempts before it, the index with the
 * run listed, and the graph the plan was made from, then removes the records of the runs the
 * index no longer lists.
 *
 * @param options - The run, the plan, the results, the explorer document and the time
 * @param store - Where the records live
 * @returns The index after the run was listed
 */
export function writeRunRecord(options: RecordOptions, store: RecordStore): RunIndex {
  const record = runRecord(options.run, options.plan, options.results, options.recordedAt)
  const before = store.readIndex()
  const prior = before?.runs.find((run) => run.id === options.run.id) ?? null
  const earlier = earlierAttempts(prior, options.run.attempt, store)
  store.write(recordPath(options.run.id, options.run.attempt), record)
  const index = withTimes(updateIndex(before, indexEntry(record, earlier)), store)
  store.write('index.json', index)
  if (options.explorer !== null) store.write('graph/latest.json', options.explorer)
  for (const path of staleRuns(index, store.list('runs'))) store.remove(path)
  return index
}
