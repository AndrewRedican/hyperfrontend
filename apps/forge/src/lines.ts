import type { ForgeEnvironment } from '@hyperfrontend/forge/service'
import type { ServiceDefinition } from '@hyperfrontend/server'
import type { LineShippingDeps, LineVariables } from '@hyperfrontend/server/lines'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { defineEnvironment } from '@hyperfrontend/server/environment'
import { lineVariables, openLines } from '@hyperfrontend/server/lines'

/** The group the instance's environment adds to Forge's own. */
export type LogsEnvironment = {
  /** The log store's origin and the instance's key there. */
  readonly logs: LineVariables
}

/** The environment of a Forge whose lines are shipped: Forge's own groups, and the log store's. */
export type InstanceEnvironment = ForgeEnvironment & LogsEnvironment

/**
 * Adds the shipping of its lines to a Forge: the log store's two variables beside those Forge reads, and the sink the runner hands every
 * line it writes. With either variable unset the lines go to standard output alone.
 *
 * @param forge - The definition Forge gives, which has no group of the name.
 * @param deps - The transport, the clock and the bounds of the shipper; the kernel's when omitted.
 * @returns The same service, whose environment holds one group more.
 *
 * @example A Forge whose lines reach the log store
 * ```typescript
 * import { defineForge } from '@hyperfrontend/forge/service'
 * import { runService } from '@hyperfrontend/server'
 *
 * void runService(withShippedLines(defineForge({ settings, readmeWorker: new URL(import.meta.url) })))
 * ```
 */
export function withShippedLines(
  forge: ServiceDefinition<ForgeEnvironment>,
  deps?: LineShippingDeps
): ServiceDefinition<InstanceEnvironment> {
  const { environment } = forge
  const logs = defineEnvironment({ logs: lineVariables() })
  return {
    ...forge,
    // how: a contract does not give back the shape it was built from, so the two are read side by side; the runner loads neither until both have no issue
    environment: freeze({
      variables: freeze([...environment.variables, ...logs.variables]),
      check: (env) => freeze([...environment.check(env), ...logs.check(env)]),
      load: (env) => freeze({ ...environment.load(env), ...logs.load(env) }),
    }),
    lines: (values, context) => openLines(values.logs, { report: context.report, ...deps }),
  }
}
