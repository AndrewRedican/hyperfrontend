/**
 * Sets two recorded runs side by side: what each stood on, what each planned, how much of it each
 * really ran and how much it kept from an earlier run, the tasks only one of them planned, and the
 * tasks both ran that ended differently, failures first. It answers what differed between the run of a pull
 * request and the run of the merge that followed it from the files the two left.
 *
 * @module pipeline/compare
 */

import type { Plan, RunResults, TaskResult } from './model'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { compareText } from '@hyperfrontend/workspace/graph'
import { formatDuration } from '@hyperfrontend/workspace/progress'
import { Outcome } from './model'

/** What a run left. */
export interface Recorded {
  /** What the run is called in the comparison. */
  readonly name: string
  /** Its plan, or null when it left none. */
  readonly plan: Plan | null
  /** The results of each leg that left any. */
  readonly results: readonly RunResults[]
}

/** How many characters of a tree's or a commit's id a line shows. */
const SHORT_ID = 7

/** How many tasks that ended differently are listed before the rest are counted. */
const LISTED = 40

/** The order the tasks that ended differently are listed in, by how the second run ended them: a failure is a cause, a skip its consequence. */
const CAUSE_FIRST: readonly string[] = [Outcome.Failure, Outcome.Cancelled, Outcome.Skipped, Outcome.Success]

/**
 * The tasks a run planned, each `<leg> <task id>`, with the target of each.
 *
 * @param run - The run whose plan is read
 * @returns The targets by key
 */
function plannedOf(run: Recorded): Map<string, string> {
  return createMap(
    (run.plan?.chains ?? []).flatMap((chain) => chain.tasks.map((task) => [`${task.environment} ${task.id}`, task.target] as const))
  )
}

/**
 * The results of a run, each by `<leg> <task id>`.
 *
 * @param run - The run whose legs' results are read
 * @returns The results by key
 */
function resultsOf(run: Recorded): Map<string, TaskResult> {
  return createMap(run.results.flatMap((leg) => leg.tasks.map((task) => [`${leg.environment} ${task.id}`, task] as const)))
}

/**
 * What a group of keys holds, counted by leg and target.
 *
 * @param keys - `<leg> <task id>` each
 * @param targets - The target of each key
 * @returns Such as `24 publish on linux, 15 deploy on linux`
 */
function counted(keys: readonly string[], targets: ReadonlyMap<string, string>): string {
  const by = createMap<string, number>()
  for (const key of keys) {
    const group = `${targets.get(key)} on ${key.slice(0, key.indexOf(' '))}`
    by.set(group, (by.get(group) ?? 0) + 1)
  }
  return [...by.entries()]
    .sort(([left], [right]) => compareText(left, right))
    .map(([group, count]) => `${count} ${group}`)
    .join(', ')
}

/**
 * How a task ended in a run, in a few words.
 *
 * @param task - The task's result
 * @returns The outcome, with the run it was kept from or how long it ran
 */
function ended(task: TaskResult): string {
  if (task.inherited !== undefined)
    return `${task.outcome}, kept from ${task.inherited.run === null ? 'a local run' : `run ${task.inherited.run}`}`
  return task.startedAt === null ? task.outcome : `${task.outcome} in ${formatDuration(task.durationMs)}`
}

/**
 * One leg of a run in a cell: the Node.js release, and how many tasks ran, were kept from an earlier run, and did not succeed.
 *
 * @param run - The run the cell describes
 * @param leg - Which leg of the run
 * @returns The cell, or a dash where the run left no results of the leg
 */
function legCell(run: Recorded, leg: string): string {
  const results = run.results.find((candidate) => candidate.environment === leg)
  if (results === undefined) return '—'
  const kept = results.tasks.filter((task) => task.inherited !== undefined).length
  const short = results.tasks.filter((task) => task.outcome !== Outcome.Success).length
  const whole = results.complete ? '' : ', cut short'
  return `Node.js ${results.node ?? 'unknown'}: ${results.tasks.length - kept} ran, ${kept} kept, ${short} did not succeed${whole}`
}

/**
 * The tree a run stood on.
 *
 * @param run - The run asked about
 * @returns The tree's id, or null when neither its plan nor its results name one
 */
function treeOf(run: Recorded): string | null {
  return run.plan?.tested?.tree ?? run.results.find((results) => results.tested !== undefined)?.tested?.tree ?? null
}

/**
 * Whether the two runs checked the same files, in a sentence.
 *
 * @param left - One run
 * @param right - The other
 * @returns The sentence
 */
function standing(left: Recorded, right: Recorded): string {
  const [one, other] = [treeOf(left), treeOf(right)]
  if (one === null || other === null) return 'One of the two names no tree, so whether they checked the same files cannot be told.'
  return one === other
    ? `Both stand on the tree ${one.slice(0, SHORT_ID)}: every task the two share read the same files.`
    : `They stand on different trees, ${one.slice(0, SHORT_ID)} and ${other.slice(0, SHORT_ID)}.`
}

/**
 * The comparison of two recorded runs.
 *
 * @param left - One run, such as a pull request's
 * @param right - The other, such as the merge's
 * @returns The Markdown lines
 *
 * @example A pull request's run beside the run of its merge
 * ```typescript
 * compareRuns({ name: 'pull request', plan, results }, { name: 'main', plan: merged, results: after })
 * ```
 */
export function compareRuns(left: Recorded, right: Recorded): string[] {
  const [plannedLeft, plannedRight] = [plannedOf(left), plannedOf(right)]
  const [resultsLeft, resultsRight] = [resultsOf(left), resultsOf(right)]
  const onlyLeft = [...plannedLeft.keys()].filter((key) => !plannedRight.has(key))
  const onlyRight = [...plannedRight.keys()].filter((key) => !plannedLeft.has(key))
  const legs = [...createSet([...left.results, ...right.results].map((results) => results.environment))].sort(compareText)
  const differing = [...resultsLeft]
    .flatMap(([key, before]) => {
      const after = resultsRight.get(key)
      return after === undefined || after.outcome === before.outcome ? [] : [{ key, before, after }]
    })
    .sort(
      (one, other) => CAUSE_FIRST.indexOf(one.after.outcome) - CAUSE_FIRST.indexOf(other.after.outcome) || compareText(one.key, other.key)
    )
  const keptThenRan = [...resultsLeft].filter(([key, before]) => {
    const after = resultsRight.get(key)
    return before.inherited !== undefined && after !== undefined && after.inherited === undefined && after.startedAt !== null
  }).length
  const lines = [
    `## ${left.name} and ${right.name}`,
    '',
    standing(left, right),
    '',
    `|  | ${left.name} | ${right.name} |`,
    '| --- | --- | --- |',
    `| base | ${left.plan?.base.slice(0, SHORT_ID) ?? '—'} | ${right.plan?.base.slice(0, SHORT_ID) ?? '—'} |`,
    `| planned tasks | ${plannedLeft.size} | ${plannedRight.size} |`,
    ...legs.map((leg) => `| ${leg} | ${legCell(left, leg)} | ${legCell(right, leg)} |`),
    '',
    `Planned by ${left.name} alone: ${onlyLeft.length === 0 ? 'nothing' : `${onlyLeft.length} tasks (${counted(onlyLeft, plannedLeft)})`}.`,
    `Planned by ${right.name} alone: ${onlyRight.length === 0 ? 'nothing' : `${onlyRight.length} tasks (${counted(onlyRight, plannedRight)})`}.`,
    `${keptThenRan} tasks that ${left.name} kept from an earlier run without running them ran in ${right.name}.`,
  ]
  if (differing.length === 0) return [...lines, '', 'No task both ran ended differently.']
  return [
    ...lines,
    '',
    `### Ended differently (${differing.length})`,
    '',
    `| leg | task | ${left.name} | ${right.name} |`,
    '| --- | --- | --- | --- |',
    ...differing.slice(0, LISTED).map(({ key, before, after }) => {
      const [leg, id] = [key.slice(0, key.indexOf(' ')), key.slice(key.indexOf(' ') + 1)]
      return `| ${leg} | \`${id}\` | ${ended(before)} | ${ended(after)} |`
    }),
    ...(differing.length > LISTED ? [`| | and ${differing.length - LISTED} more | | |`] : []),
  ]
}
