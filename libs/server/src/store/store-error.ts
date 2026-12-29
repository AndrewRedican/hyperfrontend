import type { HttpError } from '../service/http-error'
import { defineProperty, freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { symbolFor } from '@hyperfrontend/immutable-api-utils/built-in-copy/symbol'
import { httpError, isHttpError } from '../service/http-error'

/**
 * Every code a built-in store rejects with. The list may grow in a minor release:
 * a consumer that switches over a code keeps a default branch.
 */
export type StoreErrorCode =
  | 'store-argument-invalid'
  | 'store-cursor-invalid'
  | 'store-value-too-large'
  | 'store-value-invalid'
  | 'store-digest-mismatch'
  | 'store-busy'
  | 'store-unavailable'
  | 'store-closed'
  | 'store-full'
  | 'store-corrupt'
  | 'store-failed'

/** What a store refuses or fails with. Also an `HttpError`, so the pipeline's boundary renders it by its status. */
export interface StoreError extends HttpError {
  /** Which refusal or failure it is. It is also the error's message, and nothing of an argument or of an engine's own message is beside it. */
  readonly code: StoreErrorCode
}

/** How one code is rendered when nothing catches it. */
interface Rendering {
  /** The response status. */
  readonly status: number
  /** The headers the response carries. */
  readonly headers: Readonly<Record<string, string>>
}

// note: A registered symbol, so the store entry, the SQLite entry and a second copy of the package each recognise the others' failures.
const BRAND = /*#__PURE__*/ symbolFor('@hyperfrontend/server/store-error')

// note: What a client is told when a store may answer a moment later.
const RETRY_SOON: Readonly<Record<string, string>> = /*#__PURE__*/ freeze({ 'Retry-After': '1' })

// note: The four codes a client can cause are a 500 on purpose: only the service knows whether the value came from the request.
const RENDERINGS: Readonly<Record<StoreErrorCode, Rendering>> = /*#__PURE__*/ freeze({
  'store-argument-invalid': { status: 500, headers: {} },
  'store-cursor-invalid': { status: 500, headers: {} },
  'store-value-too-large': { status: 500, headers: {} },
  'store-value-invalid': { status: 500, headers: {} },
  'store-digest-mismatch': { status: 500, headers: {} },
  'store-busy': { status: 503, headers: RETRY_SOON },
  'store-unavailable': { status: 503, headers: RETRY_SOON },
  'store-closed': { status: 503, headers: {} },
  'store-full': { status: 507, headers: {} },
  'store-corrupt': { status: 500, headers: {} },
  'store-failed': { status: 500, headers: {} },
})

/**
 * Builds the failure a store rejects with: an `HttpError` with the status and the headers of its code, marked as a store's.
 * Its name is `HttpError` and its message is the code, so nothing of an argument or of an engine's message travels with it.
 *
 * @param code - Which refusal or failure it is.
 * @returns The failure, ready to reject with.
 * @throws {TypeError} For a code that is none of the store's own, which no compiled caller can pass.
 *
 * @example Rejecting an operation the store is too busy for
 * ```typescript
 * import { storeError } from '@hyperfrontend/server/store'
 *
 * const error = storeError('store-busy')
 * error.status // 503
 * error.headers // { 'Retry-After': '1' }
 * error.message // 'store-busy'
 * ```
 */
export function storeError(code: StoreErrorCode): StoreError {
  const { status, headers } = RENDERINGS[code]
  return defineProperty(httpError(status, code, headers), BRAND, { value: true }) as StoreError
}

/**
 * Recognises a store's failure built by any copy of the package in the process. It never throws.
 *
 * @param value - Anything an operation of a store rejected with.
 * @returns `true` only for a well-formed `HttpError` that carries the store's mark.
 *
 * @example Answering 422 for a digest that came from the request
 * ```typescript
 * import { httpError } from '@hyperfrontend/server'
 * import { isStoreError } from '@hyperfrontend/server/store'
 *
 * try {
 *   await blobs.put(tenant, digest, request.body.stream(1048576))
 * } catch (error) {
 *   if (isStoreError(error) && error.code === 'store-digest-mismatch') throw httpError(422, 'digest-mismatch')
 *   throw error
 * }
 * ```
 */
export function isStoreError(value: unknown): value is StoreError {
  try {
    return isHttpError(value) && (value as unknown as Record<PropertyKey, unknown>)[BRAND] === true
  } catch {
    // why: a getter or a proxy trap on a rejected value may throw, and whoever asks must still get an answer
    return false
  }
}
