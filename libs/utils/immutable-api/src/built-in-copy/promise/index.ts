/**
 * Safe Promise factory and bound static methods.
 *
 * @module @hyperfrontend/immutable-api-utils/built-in-copy/promise
 */
/* lint-disable workspace/lib-require-jsdoc-example */

const _Promise = globalThis.Promise
const _Reflect = globalThis.Reflect
const _freeze = globalThis.Object.freeze

/**
 * (Safe copy) Creates a new Promise using the captured Promise constructor.
 * Use this instead of `new Promise()`.
 *
 * @param executor - The executor function.
 * @returns A new Promise instance.
 */
export const createPromise = <T>(
  executor: (resolve: (value: T | PromiseLike<T>) => void, reject: (reason?: unknown) => void) => void
): Promise<T> => _Reflect.construct(_Promise, [executor]) as Promise<T>

/**
 * (Safe copy) Returns a Promise that resolves with the given value.
 */
export const promiseResolve = /*#__PURE__*/ _Promise.resolve.bind(_Promise)

/**
 * (Safe copy) Returns a Promise that rejects with the given reason.
 */
export const promiseReject = /*#__PURE__*/ _Promise.reject.bind(_Promise)

/**
 * (Safe copy) Returns a Promise that resolves when all promises resolve.
 */
export const promiseAll = /*#__PURE__*/ _Promise.all.bind(_Promise)

/**
 * (Safe copy) Returns a Promise that resolves/rejects with the first settled promise.
 */
export const promiseRace = /*#__PURE__*/ _Promise.race.bind(_Promise)

/**
 * (Safe copy) Returns a Promise that resolves when all promises settle.
 */
export const promiseAllSettled = /*#__PURE__*/ _Promise.allSettled.bind(_Promise)

/**
 * (Safe copy) Returns a Promise that resolves with the first fulfilled promise.
 */
export const promiseAny = /*#__PURE__*/ _Promise.any.bind(_Promise)

/**
 * (Safe copy) Creates a Promise along with its resolve and reject functions.
 * Note: Available only in ES2024+ environments.
 */
// lint-disable-next-line typescript/no-explicit-any
export const promiseWithResolvers = /*#__PURE__*/ (_Promise as any).withResolvers?.bind(_Promise)

/**
 * (Safe copy) Namespace object containing all Promise factory functions.
 * Note: Importing this imports all methods in this namespace (no tree-shaking).
 */
export const Promise = /*#__PURE__*/ _freeze({
  create: createPromise,
  resolve: promiseResolve,
  reject: promiseReject,
  all: promiseAll,
  race: promiseRace,
  allSettled: promiseAllSettled,
  any: promiseAny,
  withResolvers: promiseWithResolvers,
} as const)
