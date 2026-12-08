/**
 * The state a run publishes while it runs, carried beside the items of its run sink: a compact
 * plan beside the `pipeline plan` item, and each chain's ended tasks beside the chain's own item,
 * both as JSON a page can read without a token.
 *
 * @module pipeline/live
 */

import type { ItemView } from './checks'
import type { Chain, Environment, Origin, Plan, PlanMode, PlanTask, TaskResult, Weight } from './model'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { planSummary } from './report'

/** The schema of the state the items carry. */
export const LIVE_SCHEMA = 1

/** The name of the item carrying the plan. */
export const PLAN_CHECK_NAME = 'pipeline plan'

/** A run inherited tasks come from, as the compact plan lists it: an origin without the end of any one task. */
export type CompactOrigin = Omit<Origin, 'endedAt'>

/** A task of the compact plan. */
export interface CompactTask {
  /** The task id. */
  readonly id: string
  /** The target. */
  readonly target: string
  /** The slot it occupies. */
  readonly weight: Weight
  /** The tasks that must succeed first; empty when the plan was truncated. */
  readonly needs: readonly string[]
  /** The position, in the plan's origins, of the run the task inherits its outcome from; absent from a task that runs. */
  readonly from?: number
}

/** A chain of the compact plan. */
export interface CompactChain {
  /** The project. */
  readonly project: string
  /** Where it runs. */
  readonly environment: Environment
  /** Its scheduling rank. */
  readonly order: number
  /** Its tasks, prerequisites first. */
  readonly tasks: readonly CompactTask[]
}

/** The plan without its reasons: what a page needs to draw the run. */
export interface CompactPlan {
  /** The schema. */
  readonly schema: typeof LIVE_SCHEMA
  /** The base revision, or `all`. */
  readonly base: string
  /** The head revision, or null for the working tree. */
  readonly head: string | null
  /** Whether the plan was selected or runs everything. */
  readonly mode: PlanMode
  /** Whether the plan publishes. */
  readonly main: boolean
  /** The environments with chains. */
  readonly environments: readonly Environment[]
  /** The chains, in scheduling order. */
  readonly chains: readonly CompactChain[]
  /** How many tasks the plan skipped with a reason. */
  readonly skipped: number
  /** Whether the needs were dropped to fit the text limit. */
  readonly truncated: boolean
  /** The runs the inherited tasks come from, each listed once; absent when no task inherits. */
  readonly origins?: readonly CompactOrigin[]
}

/** One ended task as the chain's item carries it. */
export interface ChainTaskState {
  /** The task id. */
  readonly id: string
  /** What happened. */
  readonly outcome: TaskResult['outcome']
  /** The exit code, or null. */
  readonly exitCode: number | null
  /** Why it was skipped or cancelled, or null. */
  readonly detail: string | null
  /** When it started, or null. */
  readonly startedAt: number | null
  /** When it ended, or null. */
  readonly endedAt: number | null
  /** The workflow run the outcome is inherited from, or null for a run on this machine; absent from a task that ran. */
  readonly inherited?: number | null
}

/** A chain's state as its item carries it. */
export interface ChainState {
  /** The schema. */
  readonly schema: typeof LIVE_SCHEMA
  /** The project. */
  readonly project: string
  /** Where the chain runs. */
  readonly environment: Environment
  /** How many tasks the chain has. */
  readonly total: number
  /** The tasks that ended, in chain order. */
  readonly tasks: readonly ChainTaskState[]
}

/**
 * The plan without its reasons.
 *
 * @param plan - The plan published
 * @param limit - The most characters its JSON may take
 * @returns The compact plan; the needs are dropped when the JSON would not fit
 */
export function compactPlan(plan: Plan, limit: number): CompactPlan {
  const origins: CompactOrigin[] = []
  const positions = createMap<PlanTask, number>()
  // why: a run id on each of several hundred inherited tasks would cost the text limit, so each run is listed once and a task names it by position
  for (const task of plan.chains.flatMap((chain) => chain.tasks)) {
    if (task.inherited === undefined) continue
    const { run, attempt, sha, url, tree, node } = task.inherited
    const origin: CompactOrigin = { run, attempt, sha, url, tree, node }
    const known = origins.findIndex((listed) => stringify(listed) === stringify(origin))
    positions.set(task, known === -1 ? origins.push(origin) - 1 : known)
  }
  const compactTask = (task: PlanTask, withNeeds: boolean): CompactTask => {
    const compact = { id: task.id, target: task.target, weight: task.weight, needs: withNeeds ? task.needs : [] }
    return positions.has(task) ? { ...compact, from: positions.get(task) } : compact
  }
  const shape = (withNeeds: boolean): CompactPlan => ({
    schema: LIVE_SCHEMA,
    base: plan.base,
    head: plan.head,
    mode: plan.mode,
    main: plan.main,
    environments: plan.environments,
    chains: plan.chains.map((chain: Chain) => ({
      project: chain.project,
      environment: chain.environment,
      order: chain.order,
      tasks: chain.tasks.map((task) => compactTask(task, withNeeds)),
    })),
    skipped: plan.skipped.length,
    truncated: !withNeeds,
    ...(origins.length === 0 ? {} : { origins }),
  })
  const full = shape(true)
  return stringify(full).length <= limit ? full : shape(false)
}

/**
 * What the `pipeline plan` item shows: the plan summary and the compact plan.
 *
 * @param plan - The plan published
 * @param limit - The most characters the compact plan's JSON may take
 * @returns The title, the body and the text
 */
export function planCheckOutput(plan: Plan, limit: number): ItemView {
  const tasks = plan.chains.reduce((count, chain) => count + chain.tasks.length, 0)
  return {
    title: `${plan.chains.length} chains, ${tasks} tasks`,
    body: planSummary(plan).join('\n'),
    text: stringify(compactPlan(plan, limit)),
  }
}

/**
 * A chain's state as JSON.
 *
 * @param chain - The chain whose tasks ended
 * @param results - The tasks of the chain that ended
 * @returns The JSON text
 */
export function chainState(chain: Chain, results: readonly TaskResult[]): string {
  const state: ChainState = {
    schema: LIVE_SCHEMA,
    project: chain.project,
    environment: chain.environment,
    total: chain.tasks.length,
    tasks: results.map(({ id, outcome, exitCode, detail, startedAt, endedAt, inherited }) => ({
      id,
      outcome,
      exitCode,
      detail,
      startedAt,
      endedAt,
      ...(inherited === undefined ? {} : { inherited: inherited.run }),
    })),
  }
  return stringify(state)
}
