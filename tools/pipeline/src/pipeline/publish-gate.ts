/**
 * What stands between a publish and the registry: the gate of every sibling leg the plan gives
 * chains, asked together for the project that publishes, and the runner that asks it before it
 * runs a publish. The command line and the rehearsal both run their tasks through these, so what
 * a rehearsal shows is what a run decides.
 *
 * @module pipeline/publish-gate
 */

import type { RunOutcome } from './execute'
import type { Plan } from './model'
import type { GateOptions } from './siblings'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { Outcome } from './model'
import { siblingGate } from './siblings'

/** The target that publishes a project's version. */
export const PUBLISH_TARGET = 'publish'

/** Answers why a project's publish must not run, or null when it may. */
export type PublishGate = (project: string) => Promise<string | null>

/** What the gates of a run share. */
export interface PublishGateOptions extends Omit<GateOptions, 'name' | 'plan'> {
  /** The plan the run executes. */
  readonly plan: Plan
  /** The sibling legs the publishes wait for, as the command line names them. */
  readonly legs: readonly string[]
}

/**
 * The gate of a run's publishes: one gate per sibling leg the plan gives chains, asked together.
 * A leg the plan gives no chain has no job to wait for, so it gates nothing.
 *
 * @param options - The plan, the sibling legs and what every leg's gate shares
 * @returns The gate, answering the first leg's reason that closes it
 */
export function publishGate(options: PublishGateOptions): PublishGate {
  const { plan, legs, ...shared } = options
  const planned: readonly string[] = plan.environments
  const gates = legs.filter((name) => planned.includes(name)).map((name) => siblingGate({ ...shared, name, plan }))
  return async (project) => (await promiseAll(gates.map((open) => open(project)))).find((closed) => closed !== null) ?? null
}

/** What the gated runner reads off a task. */
interface GatedTask {
  /** The chain's project. */
  readonly project: string
  /** The target. */
  readonly target: string
}

/**
 * A runner that asks the gate before it runs a publish. A publish the gate closes for is skipped
 * with the gate's reason, or cancelled when the run was interrupted while it waited, like every
 * other task that had not run by then. Any other task runs as it is.
 *
 * @param gate - The gate of the run's publishes
 * @param signal - Aborted when the run is interrupted
 * @param run - Runs one task
 * @returns The runner
 */
export function behindGate<Task extends GatedTask>(
  gate: PublishGate,
  signal: AbortSignal | undefined,
  run: (task: Task) => Promise<RunOutcome>
): (task: Task) => Promise<RunOutcome> {
  return async (task) => {
    if (task.target !== PUBLISH_TARGET) return run(task)
    const closed = await gate(task.project)
    if (closed === null) return run(task)
    return { outcome: signal?.aborted === true ? Outcome.Cancelled : Outcome.Skipped, exitCode: null, log: null, detail: closed }
  }
}
