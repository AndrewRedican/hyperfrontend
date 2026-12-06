import type {
  AttemptRef,
  AttemptState,
  EndedLegState,
  EndedTaskState,
  LegResults,
  LegState,
  RunList,
  RunPlan,
  RunSummary,
  TaskState,
} from '@hyperfrontend/forge/runs'
import type { LegSource, Numbered, Reckoning } from '../state/derive'
import type { StoredAttempt, StoredRun, StoredTask, StoredTasks } from '../state/documents'
import type { IndexEntry } from '../state/retention'
import type { Held, Listed, StateStore } from '../state/store'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { attemptOutcome, attemptStatus, isSettled, legSources, legState, phaseStates, runSummary, taskState } from '../state/derive'

/** A run with every attempt of it the service holds. */
export interface Family {
  /** The run as stored. */
  readonly run: StoredRun
  /** Its attempts, lowest first, at least one. */
  readonly attempts: readonly Numbered[]
}

/** Which page of an index a list is read from. */
export interface ListQuery {
  /** The index. */
  readonly collection: 'by-time' | 'by-commit' | 'by-change'
  /** What the ids of the entries asked for start with. */
  readonly prefix: string
  /** The id of the last run an earlier page answered, or `undefined` for the first page. */
  readonly after: string | undefined
  /** How many runs the page holds at most. */
  readonly limit: number
}

/**
 * Reads a run and every attempt of it the service holds.
 *
 * @param state - The tenant's documents.
 * @param host - The service's name for the CI host.
 * @param run - The CI host's id for the run.
 * @returns The run and its attempts, or null where the service holds no attempt of such a run.
 *
 * @example Reading a run that was removed
 * ```typescript
 * declare const state: StateStore
 *
 * await loadFamily(state, 'ci', '8127') // => null
 * ```
 */
export async function loadFamily(state: StateStore, host: string, run: string): Promise<Family | null> {
  const stored = await state.read<StoredRun>('runs', `${host}/${run}`)
  const attempts: Numbered[] = []
  for (const number of stored === null ? [] : stored.value.attempts) {
    // why: an attempt is listed in its run before its own document is written, so one that is listed may not be there yet
    const attempt = await state.read<StoredAttempt>('attempts', `${host}/${run}/${number}`)
    if (attempt !== null) {
      attempts.push({ number, attempt: attempt.value })
    }
  }
  return stored === null || attempts.length === 0 ? null : { run: stored.value, attempts }
}

/**
 * Reads the tasks of the leg an attempt shows, as a reader sees them and in the order the plan of the attempt that ran the leg has them.
 *
 * @param state - The tenant's documents.
 * @param ref - The run.
 * @param source - The leg and the attempt that ran it.
 * @returns Every task of the leg that has a report.
 */
async function tasksOf(state: StateStore, ref: Omit<AttemptRef, 'attempt'>, source: LegSource): Promise<TaskState[]> {
  const id = `${ref.host}/${ref.run}/${source.from.number}`
  const tasks = await state.read<StoredTasks>('tasks', `${id}/${source.name}`)
  if (tasks === null) {
    return []
  }
  // why: a task is stored only against the plan of its attempt, so the plan is there and names every task that is
  const plan = (await state.read<RunPlan>('plans', id)) as Held<RunPlan>
  const order = createMap(
    plan.value.chains.flatMap((chain) => (chain.leg === source.name ? chain.tasks : [])).map((task, index) => [task.id, index] as const)
  )
  const place = (task: StoredTask): number => order.get(task.report.id) as number
  return [...tasks.value.tasks].sort((left, right) => place(left) - place(right)).map(taskState)
}

/**
 * Builds one attempt as a reader sees it: its legs in plan order, own and carried, the tasks of each, its phases in the order the repository's
 * settings list them, and what it ended as.
 *
 * @param state - The tenant's documents.
 * @param family - The run and its attempts.
 * @param ref - The attempt asked for.
 * @param phases - The names a phase may have, in the order they are answered.
 * @param clock - The service's clock and the silence it allows.
 * @returns The attempt, or null where the run has none of that number.
 *
 * @example Reading an attempt that was never opened
 * ```typescript
 * declare const state: StateStore
 * declare const family: Family
 * declare const clock: Reckoning
 *
 * await attemptView(state, family, { host: 'ci', run: '8127', attempt: 9 }, ['plan'], clock) // => null
 * ```
 */
export async function attemptView(
  state: StateStore,
  family: Family,
  ref: AttemptRef,
  phases: readonly string[],
  clock: Reckoning
): Promise<AttemptState | null> {
  const self = family.attempts.find(({ number }) => number === ref.attempt)
  if (self === undefined) {
    return null
  }
  const { attempt } = self
  const sources = legSources(self, family.attempts)
  const tasks: [string, TaskState[]][] = []
  for (const source of sources) {
    tasks.push([source.name, await tasksOf(state, ref, source)])
  }
  return {
    schema: 1,
    ref: { host: ref.host, run: ref.run, attempt: ref.attempt },
    header: attempt.header,
    kind: attempt.kind,
    status: attemptStatus(attempt, clock),
    outcome: attemptOutcome(self, sources, clock),
    planned: attempt.plan === null ? null : attempt.plan.summary,
    legs: sources.map((source) => legState(source, isSettled(attempt, clock), clock)),
    tasks: fromEntries(tasks),
    phases: phaseStates(attempt, phases),
    end: attempt.end,
    conflict: attempt.conflict,
    runReceivedAt: family.run.runReceivedAt,
    receivedAt: attempt.receivedAt,
    updatedAt: attempt.updatedAt,
  }
}

/**
 * Lists the legs of an attempt as a reader sees them, own and carried, in plan order.
 *
 * @param family - The run and its attempts.
 * @param attempt - Which try is asked for.
 * @param clock - The service's clock and the silence it allows.
 * @returns The legs, or null where the run has no attempt of that number.
 *
 * @example What the publish gate reads while it waits
 * ```typescript
 * declare const family: Family
 * declare const clock: Reckoning
 *
 * legsView(family, 2, clock)?.map(({ leg, outcome }) => [leg, outcome]) // => [['linux', 'success'], ['windows', null]]
 * ```
 */
export function legsView(family: Family, attempt: number, clock: Reckoning): LegState[] | null {
  const self = family.attempts.find(({ number }) => number === attempt)
  return self === undefined
    ? null
    : legSources(self, family.attempts).map((source) => legState(source, isSettled(self.attempt, clock), clock))
}

/**
 * Builds the results of one ended leg of an attempt, own or carried: the leg as it ended and every task of it that ended, with the attempt
 * that ran it and that attempt's commit.
 *
 * @param state - The tenant's documents.
 * @param family - The run and its attempts.
 * @param ref - The attempt asked for.
 * @param leg - Which leg of the plan, by name.
 * @param clock - The service's clock and the silence it allows.
 * @returns The results, or null while the leg has not ended.
 *
 * @example The results of a leg an attempt carries name the attempt that ran it
 * ```typescript
 * declare const state: StateStore
 * declare const family: Family
 * declare const clock: Reckoning
 *
 * const results = await resultsView(state, family, { host: 'ci', run: '8127', attempt: 2 }, 'windows', clock)
 * results?.ref.attempt // => 1
 * ```
 */
export async function resultsView(
  state: StateStore,
  family: Family,
  ref: AttemptRef,
  leg: string,
  clock: Reckoning
): Promise<LegResults | null> {
  const self = family.attempts.find(({ number }) => number === ref.attempt)
  const source = self === undefined ? undefined : legSources(self, family.attempts).find(({ name }) => name === leg)
  if (source === undefined || source.held.report.state !== 'ended') {
    return null
  }
  const tasks = await tasksOf(state, ref, source)
  return {
    schema: 1,
    ref: { host: ref.host, run: ref.run, attempt: source.from.number },
    commit: source.from.attempt.header.commit,
    leg: legState(source, true, clock) as EndedLegState,
    tasks: tasks.filter((task): task is EndedTaskState => task.state === 'ended'),
  }
}

/**
 * Reads one page of an index into summaries of its runs, newest first. An entry whose run is not there, which retention can leave for a
 * moment, is passed over, and the page is filled from the entries after it.
 *
 * @param state - The tenant's documents.
 * @param query - The index, the prefix, where the page starts and how many runs it holds.
 * @param clock - The service's clock and the silence it allows.
 * @returns The page: its runs, and the id of the last entry read where more may follow.
 *
 * @example The first page of every run of a repository
 * ```typescript
 * declare const state: StateStore
 * declare const clock: Reckoning
 *
 * const page = await listView(state, { collection: 'by-time', prefix: 'all/', after: undefined, limit: 30 }, clock)
 * page.next // => null on the last page
 * ```
 */
export async function listView(state: StateStore, query: ListQuery, clock: Reckoning): Promise<RunList> {
  const runs: RunSummary[] = []
  let after = query.after
  let page: Listed<IndexEntry>
  do {
    page = await state.list<IndexEntry>(query.collection, query.prefix, query.limit - runs.length, after)
    for (const entry of page.data) {
      const { host, run } = entry.value
      const family = await loadFamily(state, host, run)
      after = entry.id
      if (family !== null) {
        runs.push(runSummary({ host, run }, family.run, family.attempts, clock))
      }
    }
  } while (page.more && runs.length < query.limit)
  // why: a page with more after it holds at least one entry, so the last one read names where the next page starts
  return { schema: 1, runs, next: page.more ? (after as string) : null }
}
