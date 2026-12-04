import type { ArgumentProblem } from './rules'
import type { StoreError } from './store-error'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { firstProblem } from './rules'
import { isStoreError, storeError } from './store-error'

/**
 * Rejects an operation whose arguments are outside their rules, before anything is read or written.
 *
 * @param problems - What each check of an argument answered, in the order the arguments are written.
 * @throws {StoreError} With the first code among them, when there is one.
 *
 * @example Checking the arguments of a read
 * ```typescript
 * refuse(tenantProblem(tenant), keyProblem(key))
 * // throws the `store-argument-invalid` failure for a tenant or a key outside its rule
 * ```
 */
export function refuse(...problems: readonly ArgumentProblem[]): void {
  const problem = firstProblem(...problems)
  if (problem !== null) {
    throw storeError(problem)
  }
}

/**
 * Turns whatever a file operation threw into the failure a store rejects with.
 * A full volume and a spent quota are `store-full`; a failure that is already a store's own is passed on; anything else is `store-failed`.
 *
 * @param error - What the file system, or a stand-in for it, threw.
 * @returns The failure to reject with, which carries nothing of the path or of the system's message.
 *
 * @example A volume with no space left
 * ```typescript
 * fileFailure(Object.assign(new Error('no space left on device'), { code: 'ENOSPC' })).code // 'store-full'
 * fileFailure(new Error('permission denied')).code // 'store-failed'
 * ```
 */
export function fileFailure(error: unknown): StoreError {
  if (isStoreError(error)) {
    return error
  }
  const code: unknown = (error as NodeJS.ErrnoException | null)?.code
  return storeError(code === 'ENOSPC' || code === 'EDQUOT' ? 'store-full' : 'store-failed')
}

/**
 * Runs a piece of file access and rethrows what it throws as a store's failure.
 *
 * @param access - The file access to run.
 * @returns What the access returned.
 * @throws {StoreError} What `fileFailure` makes of anything the access threw.
 *
 * @example Reading the size of a file a store keeps
 * ```typescript
 * const size = guarded(() => files.size(path))
 * ```
 */
export function guarded<Result>(access: () => Result): Result {
  try {
    return access()
  } catch (error) {
    throw fileFailure(error)
  }
}

/**
 * Completes a caller's partial set of file functions with the default ones.
 *
 * @param defaults - Every function, as the built-in reads the disk.
 * @param given - The functions a caller replaced; one left out, or given as `undefined`, is the default.
 * @returns The whole set.
 *
 * @example Standing in for one function in a spec
 * ```typescript
 * const files = withDefaults(defaultFiles, { append: () => { throw new Error('disk gone') } })
 * ```
 */
export function withDefaults<Files extends object>(defaults: Files, given: Partial<Files> | undefined): Files {
  const replaced = (given ?? {}) as Record<string, unknown>
  return fromEntries(entries(defaults).map(([name, standard]) => [name, replaced[name] ?? standard])) as Files
}
