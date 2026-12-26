/**
 * Safe copies of Function constructor and prototype methods.
 *
 * @module @hyperfrontend/immutable-api-utils/built-in-copy/function
 */
/* lint-disable workspace/lib-require-jsdoc-example */

const _Function = globalThis.Function
const _FunctionPrototype = _Function.prototype
const _Reflect = globalThis.Reflect
const _freeze = globalThis.Object.freeze

/**
 * (Safe copy) Creates a new Function using the captured Function constructor.
 * Use this instead of `new Function()`.
 *
 * NOTE: Dynamic code generation via Function constructor should be avoided when possible
 * due to security risks similar to eval().
 *
 * @param args - Function body and parameter strings.
 * @returns A new Function.
 */
export const createFunction = (...args: string[]): ((...args: unknown[]) => unknown) =>
  _Reflect.construct(_Function, args) as (...args: unknown[]) => unknown

/**
 * (Safe copy) Reference to the captured Function.prototype.
 */
export const functionPrototype = _FunctionPrototype

/**
 * (Safe copy) Reference to the captured Function.prototype.call.
 */
export const functionCall = _FunctionPrototype.call

/**
 * (Safe copy) Reference to the captured Function.prototype.apply.
 */
export const functionApply = _FunctionPrototype.apply

/**
 * (Safe copy) Reference to the captured Function.prototype.bind.
 */
export const functionBind = _FunctionPrototype.bind

/**
 * (Safe copy) Namespace object containing Function utilities.
 * Note: Importing this imports all methods in this namespace (no tree-shaking).
 */
export const Function = /*#__PURE__*/ _freeze({
  create: createFunction,
  prototype: functionPrototype,
  call: functionCall,
  apply: functionApply,
  bind: functionBind,
} as const)
