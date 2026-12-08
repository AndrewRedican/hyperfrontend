/**
 * What a task's environment leaves out: every variable through which the host hands the job its
 * credentials, so no task, its tests and the third-party code they install included, holds the
 * run's credentials. A publish of a main run keeps the variables the registry's client asks the
 * host with, because it signs provenance; it is known by its executor, never by a target's name.
 *
 * @module run-state/credentials
 */

/** The executor that publishes a library. */
export const PUBLISH_EXECUTOR = '@hyperfrontend/workspace:publish'

/** What decides which variables a task goes without. */
export interface WithheldOptions {
  /** The variables through which the host hands the job its credentials. */
  readonly credentialVariables: readonly string[]
  /** The few of them a publishing task keeps. */
  readonly provenanceVariables: readonly string[]
  /** The executor of the task's target, or null where none resolves. */
  readonly executor: string | null
  /** Whether the plan is a main run's, the only kind that publishes. */
  readonly main: boolean
}

/**
 * The variables a task's environment leaves out.
 *
 * @param options - The host's variables, the task's executor and whether the plan publishes
 * @returns The names to leave out
 */
export function withheldVariables(options: WithheldOptions): readonly string[] {
  const { credentialVariables, provenanceVariables, executor, main } = options
  const publishes = main && executor === PUBLISH_EXECUTOR
  return publishes ? credentialVariables.filter((name) => !provenanceVariables.includes(name)) : credentialVariables
}

/**
 * A child's environment: the base and the entries set on top, less the names withheld.
 *
 * @param base - The process environment
 * @param extra - Entries set on top
 * @param withheld - Names left out of both
 * @returns The variables the child starts with
 */
export function childEnvironment(
  base: Readonly<Record<string, string | undefined>>,
  extra: Readonly<Record<string, string>>,
  withheld: readonly string[]
): Record<string, string | undefined> {
  const merged: Record<string, string | undefined> = { ...base, ...extra }
  for (const name of withheld) merged[name] = undefined
  return merged
}
