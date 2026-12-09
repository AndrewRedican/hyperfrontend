/**
 * The `pipeline plan` item a run shows on its run sink: the plan's summary, for a reader of the
 * host's own display. Nothing reads it back; the plan itself is the run state's.
 *
 * @module pipeline/live
 */

import type { ItemView } from './checks'
import type { Plan } from './model'
import { planSummary } from './report'

/** The name of the item carrying the plan. */
export const PLAN_CHECK_NAME = 'pipeline plan'

/**
 * What the `pipeline plan` item shows: how many chains and tasks, and the plan summary.
 *
 * @param plan - The plan published
 * @returns The title and the body
 */
export function planCheckOutput(plan: Plan): ItemView {
  const tasks = plan.chains.reduce((count, chain) => count + chain.tasks.length, 0)
  return { title: `${plan.chains.length} chains, ${tasks} tasks`, body: planSummary(plan).join('\n') }
}
