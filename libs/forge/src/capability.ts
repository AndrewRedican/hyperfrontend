import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** A capability a provider has. */
export interface Present<C> {
  /** The capability itself, never a stand-in. */
  readonly value: C
  /** Always `null`: there is nothing to explain. */
  readonly reason: null
}

/** A capability a provider lacks, with the one sentence a composition root prints once. */
export interface Absent {
  /** Always `null`: there is nothing to call. */
  readonly value: null
  /** Why the capability is missing, as one sentence for a person. */
  readonly reason: string
}

/** What an adapter's factory answers for one capability. Never a stub: a consumer that holds `value` holds the real thing. */
export type Capability<C> = Present<C> | Absent

/**
 * Answers a capability a provider has.
 *
 * @param value - The capability itself.
 * @returns The answer of a factory, frozen, with no reason.
 *
 * @example A factory that answers by what its environment holds
 * ```typescript
 * import type { Capability, Releases } from '@hyperfrontend/forge'
 * import { absent, present } from '@hyperfrontend/forge'
 *
 * declare function releasesWith(token: string): Releases
 *
 * function releases(environment: Readonly<Record<string, string | undefined>>): Capability<Releases> {
 *   const token = environment['RELEASE_TOKEN']
 *   return token === undefined ? absent('RELEASE_TOKEN is not set, so no release is published.') : present(releasesWith(token))
 * }
 * ```
 */
export function present<C>(value: C): Present<C> {
  return freeze({ value, reason: null })
}

/**
 * Answers a capability a provider lacks.
 *
 * @param reason - Why it is missing, as one sentence a composition root prints once.
 * @returns The answer of a factory, frozen, with no value.
 *
 * @example A consumer takes the capability or prints the reason, and never calls a stand-in
 * ```typescript
 * import type { Capability, ChangeRequests } from '@hyperfrontend/forge'
 * import { absent } from '@hyperfrontend/forge'
 *
 * const answer: Capability<ChangeRequests> = absent('This host has no change requests.')
 *
 * const { value: changeRequests, reason } = answer
 * if (changeRequests === null) {
 *   process.stdout.write(`${reason}\n`)
 * } else {
 *   await changeRequests.find('feature/login')
 * }
 * ```
 */
export function absent(reason: string): Absent {
  return freeze({ value: null, reason })
}
