/**
 * What a plan and a run look like to a reader: the plan summary with every chain, the first
 * reasons of every task and every skip, the run summary with the totals, the task table, what
 * became of each publish and a Mermaid timeline, and the table a chain's check run shows.
 *
 * @module pipeline/report
 */

import type { Chain, Origin, Outcome as OutcomeKind, Plan, PlanReason, PlanTask, RunResults, SkippedTask, TaskResult } from './model'
import type { ScheduleResult } from './schedule'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { ReasonRule } from '@hyperfrontend/workspace/graph'
import { failureExcerpt, formatDuration } from '@hyperfrontend/workspace/progress'
import { inheritanceLine, originName } from './inherit'
import { Outcome } from './model'
import { nearLimitLines } from './near-limit'

/** The mark of each outcome in a table. */
const MARKS: Readonly<Record<OutcomeKind, string>> = { success: '✅', failure: '❌', skipped: '⏭️', cancelled: '🚫' }

/** What an inherited task is counted and shown as, apart from the tasks that ran. */
const INHERITED = 'inherited'

/** The mark of an inherited task in a table. */
const INHERITED_MARK = '↩️'

/** How many reasons of one task the plan summary lists before it counts the rest: the plan file keeps them all. */
const REASONS_SHOWN = 5

/** The Mermaid tag of each outcome; a skipped task never ran, so it never draws a bar. */
const TAGS: Readonly<Record<OutcomeKind, string>> = { success: 'done', failure: 'crit', cancelled: 'active', skipped: 'done' }

/**
 * A task's result from what the scheduler recorded, with the excerpt of its log when it failed.
 *
 * @param task - The planned task
 * @param result - What the scheduler recorded for it
 * @param readLog - Reads a log file by its workspace-relative path
 * @returns The result as the run file records it
 */
export function taskResult(task: PlanTask, result: ScheduleResult, readLog: (path: string) => string): TaskResult {
  const { id, project, target, environment, reasons } = task
  const { outcome, exitCode, detail, startedAt, endedAt, durationMs, log, coverage, nearLimit, portable } = result
  const ended: TaskResult = { id, project, target, environment, reasons, outcome, exitCode, detail, startedAt, endedAt, durationMs, log }
  const excerpt = outcome === Outcome.Failure && log !== null ? failureExcerpt(readLog(log)) : null
  return {
    ...ended,
    ...(excerpt === null ? {} : { excerpt }),
    ...(coverage === undefined ? {} : { coverage }),
    ...(nearLimit === undefined ? {} : { nearLimit }),
    ...(portable === undefined ? {} : { portable }),
  }
}

/**
 * Why an inherited task did not run, as its result and the plan summary say it.
 *
 * @param origin - Where the task really ran
 * @returns The run and its head commit, or for a run on this machine the tree and when the task ended
 */
function inheritedDetail(origin: Origin): string {
  const where = origin.sha === null ? `that ended ${createDate(origin.endedAt).toISOString()}` : `(${origin.sha.slice(0, 7)})`
  return `${INHERITED} from ${originName(origin)} ${where}: nothing it reads changed since`
}

/**
 * The results of the tasks that keep an earlier outcome: each a success that did not run here,
 * with no exit code, no log and no times, naming the run it comes from.
 *
 * @param tasks - Planned tasks, marked or not
 * @returns One result per marked task, in the order given
 */
export function inheritedResults(tasks: readonly PlanTask[]): TaskResult[] {
  return tasks.flatMap((task) => {
    const { id, project, target, environment, reasons, inherited } = task
    if (inherited === undefined) return []
    const detail = inheritedDetail(inherited)
    const outcome = Outcome.Success
    return [
      {
        id,
        project,
        target,
        environment,
        reasons,
        outcome,
        exitCode: null,
        detail,
        startedAt: null,
        endedAt: null,
        durationMs: 0,
        log: null,
        inherited,
      },
    ]
  })
}

/**
 * The failed tasks with the excerpt of each, folded open, for a summary or a check run.
 *
 * @param results - The tasks
 * @returns The lines, or none when no task carries an excerpt
 */
export function failureLines(results: readonly TaskResult[]): string[] {
  const failed = results.filter((task) => task.excerpt !== undefined)
  if (failed.length === 0) return []
  return [
    '### Failures',
    '',
    ...failed.flatMap((task) => [
      `<details open><summary><code>${task.id}</code></summary>`,
      '',
      '````text',
      task.excerpt as string,
      '````',
      '',
      '</details>',
      '',
    ]),
  ]
}

/**
 * Text safe inside a table cell.
 *
 * @param text - Any text
 * @returns The text with backslashes and pipes escaped and newlines replaced
 */
function cell(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}

/**
 * One reason as a reader sees it.
 *
 * @param reason - The reason described
 * @returns The rule, the file and the sentence, then the path when there is one
 */
export function describePlanReason(reason: PlanReason): string {
  const head = `${reason.rule}${reason.file === null ? '' : ` ${reason.file}`}: ${reason.message}`
  return reason.path.length === 0 ? head : `${head} (via ${reason.path.join(' → ')})`
}

/**
 * The range a plan covers.
 *
 * @param plan - The plan whose range is read
 * @returns `all` or `<base> → <head>`
 */
function rangeOf(plan: Plan): string {
  if (plan.mode === 'all') return 'every project, every target'
  return `${plan.base.slice(0, 12)} → ${plan.head === null ? 'working tree' : plan.head.slice(0, 12)}`
}

/**
 * The reasons of one task as a summary lists them: the first few, then how many more there are.
 *
 * @param reasons - Every reason of the task
 * @param indent - What each line starts with
 * @returns One line per reason shown, and one counting the rest when there are more
 */
function reasonLines(reasons: readonly PlanReason[], indent: string): string[] {
  const shown = reasons.slice(0, REASONS_SHOWN).map((reason) => `${indent}- ${describePlanReason(reason)}`)
  return reasons.length > REASONS_SHOWN ? [...shown, `${indent}- and ${reasons.length - REASONS_SHOWN} more`] : shown
}

/**
 * The lines of a skipped decision. A skipped task carries one `unreachable` reason per changed
 * file that does not reach it, so several of them are said in one line.
 *
 * @param decision - A task the plan left out
 * @returns The task, its first reasons of the other rules, and how many changed files do not reach it
 */
function skippedLines(decision: SkippedTask): string[] {
  const unreachable = decision.reasons.filter((reason) => reason.rule === ReasonRule.Unreachable).length
  if (unreachable < 2) return [`- \`${decision.task}\``, ...reasonLines(decision.reasons, '  ')]
  return [
    `- \`${decision.task}\``,
    ...reasonLines(
      decision.reasons.filter((reason) => reason.rule !== ReasonRule.Unreachable),
      '  '
    ),
    `  - ${ReasonRule.Unreachable}: none of the ${unreachable} changed files reaches it`,
  ]
}

/**
 * A plan in one sentence: how it was selected, its range, and how much it holds.
 *
 * @param plan - The plan described
 * @returns The sentence
 */
export function planLine(plan: Plan): string {
  const tasks = plan.chains.reduce((count, chain) => count + chain.tasks.length, 0)
  const counts = plan.environments
    .map((environment) => `${plan.chains.filter((chain) => chain.environment === environment).length} ${environment}`)
    .join(', ')
  return `${plan.mode === 'all' ? 'Full' : 'Affected'} plan (${rangeOf(plan)}): ${plan.chains.length} chains (${counts}), ${tasks} tasks${plan.main ? ', publishing' : ''}.`
}

/**
 * The Markdown summary of a plan, bounded so that a change of many files still fits what a CI
 * host takes as a job summary: at most five reasons per task, and one line for the changed files
 * that do not reach a skipped task.
 *
 * @param plan - The plan summarised
 * @returns The lines
 */
export function planSummary(plan: Plan): string[] {
  const lines = ['## Pipeline plan', '', planLine(plan)]
  const inheritance = inheritanceLine(plan)
  if (inheritance !== null) lines.push('', `${inheritance}. A task marked ${INHERITED_MARK} keeps the outcome of that earlier run.`)
  if (plan.drift.length > 0) lines.push('', `Registry drift: ${plan.drift.join(', ')}.`)
  if (plan.chains.length === 0) return [...lines, '', 'Nothing to run.']
  lines.push('', '| # | chain | environment | tasks |', '| --- | --- | --- | --- |')
  for (const chain of plan.chains) {
    const targets = chain.tasks.map((task) => `\`${task.target}\`${task.inherited === undefined ? '' : INHERITED_MARK}`)
    lines.push(`| ${chain.order} | ${chain.project} | ${chain.environment} | ${targets.join(' ')} |`)
  }
  lines.push('', '<details><summary>Why each task runs</summary>', '')
  for (const chain of plan.chains) {
    lines.push(`- **${chain.project} (${chain.environment})**`)
    for (const task of chain.tasks) {
      const needs = task.needs.length === 0 ? '' : ` after ${task.needs.join(', ')}`
      lines.push(
        `  - \`${task.id}\`${needs}`,
        ...(task.inherited === undefined ? [] : [`    - ${inheritedDetail(task.inherited)}`]),
        ...reasonLines(task.reasons, '    ')
      )
    }
  }
  lines.push('', '</details>')
  if (plan.skipped.length > 0)
    lines.push(
      '',
      `<details><summary>Skipped tasks (${plan.skipped.length})</summary>`,
      '',
      ...plan.skipped.flatMap(skippedLines),
      '',
      '</details>'
    )
  return lines
}

/**
 * The totals of a run, the tasks that kept an earlier outcome counted apart from the ones that ran.
 *
 * @param results - The run
 * @returns One sentence
 */
export function totalsLine(results: RunResults): string {
  const by = createMap<string, number>()
  for (const task of results.tasks) {
    const kind = task.inherited === undefined ? task.outcome : INHERITED
    by.set(kind, (by.get(kind) ?? 0) + 1)
  }
  const busy = results.tasks.reduce((sum, task) => sum + task.durationMs, 0)
  const parts = [Outcome.Success, Outcome.Failure, Outcome.Skipped, Outcome.Cancelled, INHERITED]
    .filter((outcome) => by.has(outcome))
    .map((outcome) => `${by.get(outcome)} ${outcome}`)
  return `${results.tasks.length} tasks (${parts.join(', ')}), wall-clock ${formatDuration(results.durationMs)}, runner time ${formatDuration(busy)}.`
}

/**
 * The rows of a task table.
 *
 * @param results - The tasks
 * @param withChain - Whether a chain column leads
 * @returns The lines
 */
function taskRows(results: readonly TaskResult[], withChain: boolean): string[] {
  return results.map((task) => {
    const columns = [
      task.inherited === undefined ? `${MARKS[task.outcome]} ${task.outcome}` : `${INHERITED_MARK} ${INHERITED}`,
      task.startedAt === null ? '' : formatDuration(task.durationMs),
      cell(task.detail ?? ''),
    ]
    return `| ${withChain ? `${task.project} | ` : ''}\`${task.id}\` | ${columns.join(' | ')} |`
  })
}

/**
 * The table a chain's check run shows.
 *
 * @param chain - The chain shown
 * @param results - Its results
 * @returns The lines
 */
export function chainTable(chain: Chain, results: readonly TaskResult[]): string[] {
  return [
    `${chain.project} on ${chain.environment}, ${results.length} tasks.`,
    '',
    '| task | outcome | duration | detail |',
    '| --- | --- | --- | --- |',
    ...taskRows(results, false),
  ]
}

/**
 * The Mermaid timeline of a run: one section per chain, one bar per task that ran.
 *
 * @param results - The run
 * @param plan - The plan the run executed
 * @returns The lines, fenced, or none when no task ran
 */
export function timelineLines(results: RunResults, plan: Plan): string[] {
  const header = ['```mermaid', 'gantt', `  title ${results.environment}`, '  dateFormat x', '  axisFormat %H:%M:%S']
  const lines: string[] = []
  for (const chain of plan.chains) {
    if (chain.environment !== results.environment) continue
    const ran = results.tasks.filter((task) => task.project === chain.project && task.startedAt !== null)
    if (ran.length === 0) continue
    lines.push(`  section ${chain.project}`)
    for (const task of ran)
      lines.push(`  ${task.target} (${formatDuration(task.durationMs)}) :${TAGS[task.outcome]}, ${task.startedAt}, ${task.endedAt}`)
  }
  // why: a diagram with no bar says nothing, and a run whose tasks all kept an earlier outcome starts none
  return lines.length === 0 ? [] : [...header, ...lines, '```']
}

/** The target that publishes a project's version. */
const PUBLISH = 'publish'

/** What a publish that ended each way is said to have done; a held one was kept back by something outside itself, named beside it. */
const PUBLISH_WORDS: Readonly<Record<OutcomeKind, string>> = {
  success: 'published',
  failure: 'failed',
  skipped: 'held',
  cancelled: 'cancelled',
}

/**
 * What a run decided for each package it was to publish: which went out, which were held and by what. A held publish names the chain
 * and the task that held it, or the publish it had to follow with what held that one, so the table alone answers why a package is
 * not on the registry.
 *
 * @param results - The tasks of the leg that publishes
 * @param published - What a publish that succeeded is said to have done; `published` unless the run only rehearsed
 * @returns The lines, or none when the leg was to publish nothing
 *
 * @example One package held by its own chain on another leg
 * ```typescript
 * publishLines(results.tasks)
 * // => ['### Publishes', '', '1 of 2 published.', '', '| package | publish | held or failed by |', '| --- | --- | --- |',
 * //     '| lib-a | ✅ published |  |',
 * //     '| lib-b | ⏭️ held | sibling-environment: lib-b (windows) did not succeed: lib-b:test failed |', '']
 * ```
 */
export function publishLines(results: readonly TaskResult[], published = PUBLISH_WORDS.success): string[] {
  const publishes = results.filter((task) => task.target === PUBLISH)
  if (publishes.length === 0) return []
  const went = publishes.filter((task) => task.outcome === Outcome.Success).length
  return [
    '### Publishes',
    '',
    `${went} of ${publishes.length} ${published}.`,
    '',
    '| package | publish | held or failed by |',
    '| --- | --- | --- |',
    ...publishes.map((task) => {
      const word = task.outcome === Outcome.Success ? published : PUBLISH_WORDS[task.outcome]
      const why = task.outcome === Outcome.Success ? '' : cell(task.detail ?? `${task.id} ${task.outcome}`)
      return `| ${task.project} | ${MARKS[task.outcome]} ${word} | ${why} |`
    }),
    '',
  ]
}

/**
 * The Markdown summary of a run.
 *
 * @param results - The run summarised
 * @param plan - The plan the run executed, or null when it is not at hand, which leaves the timeline out
 * @returns The lines
 */
export function runSummary(results: RunResults, plan: Plan | null): string[] {
  return [
    `## Pipeline run (${results.environment})`,
    '',
    totalsLine(results),
    '',
    '| chain | task | outcome | duration | detail |',
    '| --- | --- | --- | --- | --- |',
    ...taskRows(results.tasks, true),
    '',
    ...publishLines(results.tasks),
    ...failureLines(results.tasks),
    ...nearLimitLines(results.tasks),
    ...(plan === null ? [] : timelineLines(results, plan)),
  ]
}
