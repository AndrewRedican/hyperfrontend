/**
 * Rehearses a plan: the scheduler and the publish gate a run uses run every leg of it, with each
 * task's outcome said by a scenario in place of a process. What a failure on one leg does to the
 * chains behind it and to each publish is then seen in a moment and on any machine, for a plan made
 * here or one a run recorded, and a run's own recorded results can be replayed to ask what it
 * should have published.
 *
 * @module pipeline/rehearse
 */

import type { HostJob } from '@hyperfrontend/forge'
import type { RunOutcome } from './execute'
import type { LocalTask } from './local'
import type { Environment, Plan, RunResults, TaskResult } from './model'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { runEnvironmentPlan } from './environment'
import { Environment as Environments, Outcome } from './model'
import { behindGate, PUBLISH_TARGET, publishGate } from './publish-gate'
import { planLine, publishLines } from './report'

/** The leg that publishes, which waits for every other. */
export const PUBLISHING_LEG: Environment = Environments.Linux

/** How the tasks of a rehearsal are said to end. */
export interface Scenario {
  /** The tasks that fail, each `<leg>:<task id>`. */
  readonly fail?: readonly string[]
  /** The tasks at whose start their leg is stopped, each `<leg>:<task id>`: that task and whatever had not started end cancelled. */
  readonly stop?: readonly string[]
  /** The legs whose job leaves no results. */
  readonly lose?: readonly string[]
  /** What a run recorded: a sibling leg's results are taken as they are, and the publishing leg's say how each of its tasks before the publishes ended. */
  readonly recorded?: readonly RunResults[]
}

/** What a rehearsal shows. */
export interface Rehearsal {
  /** The results of every leg that left any, the legs the publishes wait for first. */
  readonly results: readonly RunResults[]
  /** How each sibling leg's job ended, as the CI host would list it. */
  readonly jobs: readonly HostJob[]
  /** What the publish gate said as it decided. */
  readonly said: readonly string[]
}

/** How long the gate of a rehearsal waits between two tries, which pass without a pause. */
const NO_WAIT = { timeoutMs: 1, intervalMs: 0, sleep: async (): Promise<void> => undefined }

/**
 * What a rehearsal prints, writes to disk and reads of a task's log: nothing.
 *
 * @returns No text
 */
function nothing(): string {
  return ''
}

/**
 * The name a scenario gives a task of a leg.
 *
 * @param leg - Where the task runs
 * @param id - The task id
 * @returns `<leg>:<task id>`
 */
function keyOf(leg: string, id: string): string {
  return `${leg}:${id}`
}

/**
 * The tasks of a leg that are or follow a publish: a replay decides these again and never reads them from the record.
 *
 * @param tasks - The leg's tasks
 * @returns Their ids
 */
function releaseTasks(tasks: readonly LocalTask[]): Set<string> {
  const release = createSet(tasks.filter((task) => task.target === PUBLISH_TARGET).map((task) => task.id))
  // why: a task can be listed before the task it needs, so the pass repeats until it adds nothing
  for (let grown = true; grown; ) {
    grown = false
    for (const task of tasks) {
      if (release.has(task.id) || !task.needs.some((need) => release.has(need))) continue
      release.add(task.id)
      grown = true
    }
  }
  return release
}

/**
 * How a task a record holds ended, as the runner of a replay answers it.
 *
 * @param recorded - The task as the record holds it
 * @returns The outcome
 */
function replayed(recorded: TaskResult): RunOutcome {
  return { outcome: recorded.outcome, exitCode: recorded.exitCode, log: null, detail: recorded.detail }
}

/**
 * Runs one leg of the plan under the scenario.
 *
 * @param plan - The plan whose chains on the leg are run
 * @param leg - Which leg of the plan runs
 * @param scenario - What its tasks do
 * @param gated - Wraps the leg's runner, for the leg that publishes
 * @returns The leg's results
 */
async function runLeg(
  plan: Plan,
  leg: Environment,
  scenario: Scenario,
  gated: (run: (task: LocalTask) => Promise<RunOutcome>, signal: AbortSignal) => (task: LocalTask) => Promise<RunOutcome>
): Promise<RunResults> {
  const controller = new AbortController()
  const tasks = plan.chains
    .filter((chain) => chain.environment === leg)
    .flatMap((chain) => chain.tasks.map((task) => ({ ...task, order: 0 })))
  const release = releaseTasks(tasks)
  const record = (scenario.recorded ?? []).find((results) => results.environment === leg)
  const recorded = createMap((record?.tasks ?? []).map((task) => [task.id, task] as const))
  let clock = 0
  const run = async (task: LocalTask): Promise<RunOutcome> => {
    const key = keyOf(leg, task.id)
    if ((scenario.stop ?? []).includes(key)) {
      controller.abort()
      return { outcome: Outcome.Cancelled, exitCode: null, log: null, detail: 'rehearsed: the leg was stopped as the task started' }
    }
    if ((scenario.fail ?? []).includes(key)) return { outcome: Outcome.Failure, exitCode: 1, log: null, detail: null }
    const before = record === undefined || release.has(task.id) ? undefined : recorded.get(task.id)
    if (before !== undefined) return replayed(before)
    // why: a record that ended holds every task, so a task it lacks is one the plan gained since; a record cut short never reached the task
    if (record !== undefined && !release.has(task.id) && !record.complete)
      return { outcome: Outcome.Cancelled, exitCode: null, log: null, detail: 'rehearsed: the recorded leg stopped before the task' }
    return { outcome: Outcome.Success, exitCode: 0, log: null, detail: null }
  }
  return runEnvironmentPlan({
    plan,
    environment: leg,
    parallel: 1,
    heavy: 1,
    run: gated(run, controller.signal),
    readLog: nothing,
    checks: null,
    say: nothing,
    write: nothing,
    log: null,
    identity: null,
    node: process.version,
    now: () => (clock += 1),
    signal: controller.signal,
  })
}

/**
 * How a sibling leg's job ended, as the CI host would list it.
 *
 * @param leg - Whose job is asked about
 * @param results - What its run left, or null for a job that left nothing
 * @param stopped - Whether the scenario stopped the leg
 * @returns The job: a failure for one that left nothing or holds a task that did not succeed, cancelled for one stopped or cut short
 */
function jobOf(leg: string, results: RunResults | null, stopped: boolean): HostJob {
  const ended = { name: leg, leg, state: 'ended' } as const
  if (results === null) return { ...ended, outcome: 'failure' }
  if (stopped || !results.complete) return { ...ended, outcome: 'cancelled' }
  return { ...ended, outcome: results.tasks.every((task) => task.outcome === Outcome.Success) ? 'success' : 'failure' }
}

/**
 * Rehearses a plan under a scenario: the legs the publishes wait for first, then the leg that
 * publishes behind the gate, which reads those legs' results the way a run reads them.
 *
 * @param plan - The plan, made here or recorded by a run
 * @param scenario - What the tasks do; every task succeeds unless it says otherwise
 * @returns Every leg's results, how each sibling job ended, and what the gate said
 *
 * @example One test failing on one leg
 * ```typescript
 * const rehearsal = await rehearse(plan, { fail: ['windows:lib-forge:test'] })
 * rehearsalLines(plan, rehearsal) // the publishes table names lib-forge as held and every other package as going out
 * ```
 */
export async function rehearse(plan: Plan, scenario: Scenario = {}): Promise<Rehearsal> {
  const siblings = plan.environments.filter((leg) => leg !== PUBLISHING_LEG)
  const left = createMap<string, RunResults>()
  const jobs: HostJob[] = []
  for (const leg of siblings) {
    const record = (scenario.recorded ?? []).find((results) => results.environment === leg)
    const lost = (scenario.lose ?? []).includes(leg)
    const results = lost ? null : (record ?? (await runLeg(plan, leg, scenario, (run) => run)))
    if (results !== null) left.set(leg, results)
    jobs.push(
      jobOf(
        leg,
        results,
        (scenario.stop ?? []).some((key) => key.startsWith(`${leg}:`))
      )
    )
  }
  const said: string[] = []
  const publishing = plan.environments.includes(PUBLISHING_LEG)
    ? await runLeg(plan, PUBLISHING_LEG, scenario, (run, signal) =>
        behindGate(
          publishGate({
            ...NO_WAIT,
            plan,
            legs: siblings,
            fetchJobs: async () => jobs,
            readResults: async (leg) => {
              const results = left.get(leg)
              if (results === undefined) throw createError(`the run holds no results of ${leg}`)
              return results
            },
            report: (line) => said.push(line),
            signal,
          }),
          signal,
          run
        )
      )
    : null
  return { results: [...left.values(), ...(publishing === null ? [] : [publishing])], jobs, said }
}

/** How many tasks of a leg that did not succeed are listed before the rest are counted. */
const LISTED = 10

/** The order a leg's tasks that did not succeed are listed in: a failure is a cause, a cancellation or a skip its consequence. */
const CAUSE_FIRST: readonly string[] = [Outcome.Failure, Outcome.Cancelled, Outcome.Skipped]

/** The mark and word of a job's outcome in the lines of a rehearsal. */
const JOB_WORDS: Readonly<Record<string, string>> = { success: '✅ success', failure: '❌ failure', cancelled: '🚫 cancelled' }

/**
 * A rehearsal as a reader sees it: the plan in a sentence, each leg with the tasks that did not
 * succeed there, and what became of each publish.
 *
 * @param plan - The plan rehearsed
 * @param rehearsal - What the rehearsal showed
 * @returns The Markdown lines, the publishes table last
 */
export function rehearsalLines(plan: Plan, rehearsal: Rehearsal): string[] {
  const lines = ['## Rehearsal', '', planLine(plan), '']
  for (const leg of plan.environments) {
    const results = rehearsal.results.find((candidate) => candidate.environment === leg)
    const job = rehearsal.jobs.find((candidate) => candidate.leg === leg)
    const ended = job === undefined ? '' : `, its job ${JOB_WORDS[job.outcome as string]}`
    if (results === undefined) {
      lines.push(`- **${leg}** left no results${ended}`)
      continue
    }
    // why: the publishes have a table of their own below
    const tasks = results.tasks.filter((task) => task.target !== PUBLISH_TARGET)
    const short = tasks.filter((task) => task.outcome !== Outcome.Success)
    lines.push(`- **${leg}**: ${tasks.length - short.length} of ${tasks.length} tasks succeeded${ended}`)
    // why: a stopped leg cancels everything it had not started, and the task that says why is the one that failed or was stopped first
    const causeFirst = [...short].sort((left, right) => CAUSE_FIRST.indexOf(left.outcome) - CAUSE_FIRST.indexOf(right.outcome))
    for (const task of causeFirst.slice(0, LISTED))
      lines.push(`  - \`${task.id}\` ${task.outcome}${task.detail === null ? '' : `: ${task.detail}`}`)
    if (short.length > LISTED) lines.push(`  - and ${short.length - LISTED} more`)
  }
  const publishing = rehearsal.results.find((candidate) => candidate.environment === PUBLISHING_LEG)
  return [...lines, '', ...publishLines(publishing?.tasks ?? [], 'would publish')]
}
