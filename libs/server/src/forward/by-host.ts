import type { NoContext, Step } from '../service/contract'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { create, freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { refuseOptions } from '../service/option-checks'
import { isHostName } from './upstream-check'

/** Host names, lower-case, each to the step that answers for it. */
export type HostTable<Needs extends object = NoContext> = Readonly<Record<string, Step<Needs>>>

// note: The most hosts one table holds.
const MOST_HOSTS = 64

// note: A port as a Host header may end with one: a colon and digits.
const PORT = /:[0-9]+$/

/**
 * Lists what is wrong with a host table. A key is named by its position, never by its text.
 *
 * @param table - The table as given, which no compiler need have seen.
 * @returns One sentence per problem.
 */
function tableProblems(table: unknown): string[] {
  if (typeof table !== 'object' || table === null || isArray(table)) {
    return ['"table" must be an object.']
  }
  const names = keys(table)
  if (names.length < 1 || names.length > MOST_HOSTS) {
    return [`"table" must hold 1 to ${MOST_HOSTS} hosts.`]
  }
  return names.flatMap((name, index) => [
    ...(isHostName(name) ? [] : [`table key ${index + 1} must be a lower-case host name without a port.`]),
    ...(typeof (table as Record<string, unknown>)[name] === 'function' ? [] : [`the step of table key ${index + 1} must be a function.`]),
  ])
}

/**
 * Reads the host a request names: the `Host` header, lower-cased, a port removed only as a colon and digits at its end. A bracketed literal,
 * a second colon, an empty or non-digit port, a trailing dot or an empty value names no host.
 *
 * @param header - The request's `Host` header, if it has one.
 * @returns The host, or `null` when it names none a table could hold.
 */
function requestHost(header: string | undefined): string | null {
  const host = (header ?? '').toLowerCase().replace(PORT, '')
  return isHostName(host) ? host : null
}

/**
 * Builds a step that runs the step the request's host names, and calls `next` for a host the table does not hold. The host is the `Host`
 * header, lower-cased, without a port; a bracketed literal, a malformed port, a trailing dot, an empty value or no `Host` at all matches
 * nothing. A repeated `Host` never reaches a step: the listener refuses it with 400. A match annotates `host` with the table's key, never the
 * header as sent, and the chosen step receives the outer `next`, so a step that delegates reaches the step after this one.
 *
 * @param table - Lower-case host names, 1 to 64 of them, each to a step: a `forward`, a `router` or a refusal.
 * @returns The step.
 * @throws {TypeError} `Invalid byHost options:` and one line per problem, each naming a key by its position and never by its text.
 *
 * @example Telling two upstreams apart by host
 * ```typescript
 * import { startService } from '@hyperfrontend/server'
 * import { byHost, forward } from '@hyperfrontend/server/forward'
 *
 * const runs = forward({ origin: 'http://runs.svc.internal:8080', name: 'runs', plainHttpHosts: ['.svc.internal'] })
 * const stats = forward({ origin: 'http://stats.svc.internal:8080', name: 'stats', plainHttpHosts: ['.svc.internal'] })
 * await startService({ port: 8080, steps: [byHost({ 'runs.example': runs, 'stats.example': stats })] })
 * // a request for any other host reaches the step after byHost, here the 404 a pipeline answers past its last step
 * ```
 */
export function byHost<Needs extends object = NoContext>(table: HostTable<Needs>): Step<Needs> {
  refuseOptions('byHost', tableProblems(table))
  // how: without a prototype, a host spelled like a member of Object.prototype finds nothing it was not given
  const steps = create(null) as Record<string, Step<Needs>>
  for (const name of keys(table)) {
    steps[name] = table[name] as Step<Needs>
  }
  freeze(steps)
  return (request, context, next) => {
    const host = requestHost(request.headers.host)
    const chosen = host === null ? undefined : steps[host]
    if (chosen === undefined) {
      return next()
    }
    context.annotate('host', host as string)
    return chosen(request, context, next)
  }
}
