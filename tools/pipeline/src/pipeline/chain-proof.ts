/**
 * What a leg's own record proves of one project's chain there. The record is the results file the
 * leg's run rewrites as every task starts and ends, so it says how each task of a chain ended
 * whether the leg ended by itself, was stopped part-way, or failed in another chain. A chain is
 * proven when the record stands on the tree the plan was made on and holds every task of the chain
 * as a success; anything less names the task that fell short, the cause before its consequences.
 *
 * @module pipeline/chain-proof
 */

import type { Chain, PlanTask, RunResults, TaskResult } from './model'
import { checkNameOf } from './checks'
import { Outcome } from './model'

/** How many characters of a tree's id a sentence shows. */
const SHORT_ID = 7

/** A task of a chain that the record does not hold as a success. */
interface Shortfall {
  /** How close to the cause it is: a failure before a cancellation, before a task that never ended, before a skip, before a task that never started. */
  readonly rank: number
  /** What the record says of it. */
  readonly text: string
}

/**
 * What an ended task that did not succeed is said to have done.
 *
 * @param result - The task as the record holds it
 * @returns The shortfall
 */
function endedShort(result: TaskResult): Shortfall {
  const why = result.detail === null ? '' : ` (${result.detail})`
  if (result.outcome === Outcome.Failure) return { rank: 0, text: `${result.id} failed` }
  if (result.outcome === Outcome.Cancelled) return { rank: 1, text: `${result.id} was cancelled${why}` }
  return { rank: 3, text: `${result.id} was skipped${why}` }
}

/**
 * Why a planned task is no success in the record.
 *
 * @param task - The planned task
 * @param results - The leg's record
 * @returns The shortfall, or null when the record holds the task as a success
 */
function shortfallOf(task: PlanTask, results: RunResults): Shortfall | null {
  const result = results.tasks.find((candidate) => candidate.id === task.id)
  if (result !== undefined) return result.outcome === Outcome.Success ? null : endedShort(result)
  const running = (results.running ?? []).some((candidate) => candidate.id === task.id)
  return running ? { rank: 2, text: `${task.id} was still running when the leg stopped` } : { rank: 4, text: `${task.id} never started` }
}

/**
 * The chain the plan gives a project on a leg.
 *
 * @param chains - The plan's chains
 * @param project - Whose chain is looked for
 * @param leg - Where the chain runs
 * @returns The chain, or undefined when the plan gives the project none there
 */
export function chainOn(chains: readonly Chain[], project: string, leg: string): Chain | undefined {
  return chains.find((chain) => chain.project === project && chain.environment === leg)
}

/** What a proof is asked of. */
export interface ProofOptions {
  /** The plan's chains. */
  readonly chains: readonly Chain[]
  /** The tree the plan was made on, or undefined for a plan that recorded none. */
  readonly tree: string | undefined
  /** The leg's record. */
  readonly results: RunResults
  /** The project whose chain is asked about. */
  readonly project: string
  /** The leg the record was asked for. */
  readonly leg: string
}

/**
 * Why a leg's record is no proof that a project's chain succeeded there.
 *
 * @param options - The plan's chains and tree, the leg's record, the project and the leg
 * @returns The reason, naming the task closest to the cause; null when the record proves the chain, or the plan gives the project no chain on the leg
 *
 * @example One failed test among a leg's chains
 * ```typescript
 * chainProof({ chains, tree, results, project: 'lib-forge', leg: 'windows' })
 * // => 'lib-forge (windows) did not succeed: lib-forge:test failed'
 * chainProof({ chains, tree, results, project: 'lib-logging', leg: 'windows' }) // => null
 * ```
 */
export function chainProof(options: ProofOptions): string | null {
  const { results, project, leg } = options
  const chain = chainOn(options.chains, project, leg)
  if (chain === undefined) return null
  if (results.environment !== leg) return `the results handed for ${leg} are those of ${results.environment}`
  const { tree } = options
  const stoodOn = results.tested?.tree
  if (tree !== undefined && stoodOn !== tree) {
    // why: results that name no tree could be those of any commit, so they prove nothing of the tree the plan publishes
    if (stoodOn === undefined) return `the results of ${leg} name no tree they stand on`
    return `the results of ${leg} stand on the tree ${stoodOn.slice(0, SHORT_ID)}, and the plan on ${tree.slice(0, SHORT_ID)}`
  }
  const short = chain.tasks.flatMap((task) => shortfallOf(task, results) ?? []).sort((left, right) => left.rank - right.rank)
  const [first, ...rest] = short
  if (first === undefined) return null
  const others = rest.length === 0 ? '' : `, and ${rest.length} more of its ${chain.tasks.length} tasks did not succeed`
  return `${checkNameOf(project, leg)} did not succeed: ${first.text}${others}`
}
