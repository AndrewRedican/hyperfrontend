import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { defineProperties } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { symbolFor } from '@hyperfrontend/immutable-api-utils/built-in-copy/symbol'

/** Why a call on a host or a service failed. */
export interface ForgeError extends Error {
  /** `refused`: the other side said no and no retry changes it. `unavailable`: no answer, or a failure on its side. `limited`: told to wait. */
  readonly kind: 'refused' | 'unavailable' | 'limited'
  /** How long the other side asked the caller to wait, when it said. */
  readonly retryAfterMs: number | null
  /** The other side's own code or status, as text, for a log. Never parsed by a consumer. */
  readonly detail: string | null
}

/** What a failure may carry beside its kind and its message. */
export interface ForgeErrorOptions {
  /** How long the other side asked the caller to wait. */
  readonly retryAfterMs?: number
  /** The other side's own code or status, as text, for a log. */
  readonly detail?: string
}

// note: A registered symbol, so an adapter, a client and a consumer that each inline a copy of the package recognise one another's failures.
const BRAND = /*#__PURE__*/ symbolFor('@hyperfrontend/forge/error')

// note: Every kind a failure has, for the predicate.
const KINDS: readonly string[] = ['refused', 'unavailable', 'limited']

/**
 * Builds the one kind of error a call on a host or a service rejects with. A thing that is not there is no failure of a read:
 * it resolves `null` for it.
 *
 * @param kind - Whether the other side said no, gave no answer, or said to wait.
 * @param message - What failed, for a person.
 * @param options - How long to wait, and the other side's own code, when it gave them.
 * @returns The error, ready to reject with.
 *
 * @example Telling a wait from a refusal when a host answers
 * ```typescript
 * import { forgeError } from '@hyperfrontend/forge'
 *
 * function failureOf(status: number, retryAfterSeconds: number | null): Error {
 *   if (status === 429) {
 *     return forgeError('limited', 'The host asked to wait.', { retryAfterMs: (retryAfterSeconds ?? 60) * 1000, detail: '429' })
 *   }
 *   return forgeError(status >= 500 ? 'unavailable' : 'refused', 'The host did not accept the call.', { detail: `${status}` })
 * }
 * ```
 */
export function forgeError(kind: ForgeError['kind'], message: string, options?: ForgeErrorOptions): ForgeError {
  return defineProperties(createError(message), {
    name: { value: 'ForgeError' },
    kind: { value: kind, enumerable: true },
    retryAfterMs: { value: options?.retryAfterMs ?? null, enumerable: true },
    detail: { value: options?.detail ?? null, enumerable: true },
    [BRAND]: { value: true },
  }) as ForgeError
}

/**
 * Recognises an error built by any copy of the package in the process. It never throws.
 *
 * @param value - Anything a call rejected with.
 * @returns `true` only for a failure that carries the package's mark and one of its kinds.
 *
 * @example Waiting as long as a host asked, and giving up on anything else
 * ```typescript
 * import type { ChangeRequest, ChangeRequests } from '@hyperfrontend/forge'
 * import { isForgeError } from '@hyperfrontend/forge'
 *
 * async function findOnce(changeRequests: ChangeRequests, branch: string): Promise<ChangeRequest | null> {
 *   try {
 *     return await changeRequests.find(branch)
 *   } catch (error) {
 *     if (isForgeError(error) && error.kind === 'limited') {
 *       await new Promise((resolve) => setTimeout(resolve, error.retryAfterMs ?? 1000))
 *       return changeRequests.find(branch)
 *     }
 *     throw error
 *   }
 * }
 * ```
 */
export function isForgeError(value: unknown): value is ForgeError {
  try {
    if (typeof value !== 'object' || value === null) {
      return false
    }
    const candidate = value as Record<PropertyKey, unknown>
    return candidate[BRAND] === true && KINDS.includes(candidate['kind'] as string)
  } catch {
    // why: a getter or a proxy trap on a rejected value may throw, and whoever asks must still get an answer
    return false
  }
}
