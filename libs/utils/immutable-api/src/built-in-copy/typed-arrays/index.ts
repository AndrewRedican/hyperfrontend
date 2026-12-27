/**
 * Safe TypedArray and ArrayBuffer factories for protected array construction.
 *
 * @module @hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays
 */
/* lint-disable workspace/lib-require-jsdoc-example */

const _ArrayBuffer = globalThis.ArrayBuffer
// why: SharedArrayBuffer is hidden on pages without cross-origin isolation, so capture it guarded to keep this module import-safe everywhere
const _SharedArrayBuffer = typeof globalThis.SharedArrayBuffer === 'function' ? globalThis.SharedArrayBuffer : undefined
const _DataView = globalThis.DataView
const _Uint8Array = globalThis.Uint8Array
const _Uint8ClampedArray = globalThis.Uint8ClampedArray
const _Uint16Array = globalThis.Uint16Array
const _Uint32Array = globalThis.Uint32Array
const _Int8Array = globalThis.Int8Array
const _Int16Array = globalThis.Int16Array
const _Int32Array = globalThis.Int32Array
const _Float32Array = globalThis.Float32Array
const _Float64Array = globalThis.Float64Array
const _BigInt64Array = globalThis.BigInt64Array
const _BigUint64Array = globalThis.BigUint64Array
const _Reflect = globalThis.Reflect
const _freeze = globalThis.Object.freeze
const _TypeError = globalThis.TypeError

/**
 * (Safe copy) Creates a new ArrayBuffer using the captured ArrayBuffer constructor.
 * Use this instead of `new ArrayBuffer()`.
 *
 * @param byteLength - The size, in bytes, of the array buffer to create.
 * @returns A new ArrayBuffer instance.
 *
 * @example Creating ArrayBuffer
 * ```typescript
 * const buffer = createArrayBuffer(16)
 * // => ArrayBuffer { byteLength: 16 }
 * ```
 */
export const createArrayBuffer = (byteLength: number): ArrayBuffer => _Reflect.construct(_ArrayBuffer, [byteLength]) as ArrayBuffer

/**
 * (Safe copy) Returns true if arg is an ArrayBuffer or SharedArrayBuffer.
 */
export const isView = _ArrayBuffer.isView

/**
 * (Safe copy) Creates a new SharedArrayBuffer using the captured SharedArrayBuffer constructor.
 * Use this instead of `new SharedArrayBuffer()`.
 *
 * @param byteLength - The size, in bytes, of the shared array buffer to create.
 * @returns A new SharedArrayBuffer instance.
 * @throws {TypeError} When the SharedArrayBuffer constructor is unavailable (for example on pages without cross-origin isolation).
 *
 * @example Creating SharedArrayBuffer for workers
 * ```typescript
 * const sharedBuffer = createSharedArrayBuffer(1024)
 * // Can be shared between workers via postMessage
 * ```
 */
export const createSharedArrayBuffer = (byteLength: number): SharedArrayBuffer => {
  if (_SharedArrayBuffer === undefined) {
    throw new _TypeError('SharedArrayBuffer is not available in this environment')
  }
  return _Reflect.construct(_SharedArrayBuffer, [byteLength]) as SharedArrayBuffer
}

/**
 * (Safe copy) Creates a new DataView using the captured DataView constructor.
 * Use this instead of `new DataView()`.
 *
 * @param buffer - The ArrayBuffer or SharedArrayBuffer to view.
 * @param byteOffset - Optional byte offset to start the view.
 * @param byteLength - Optional byte length of the view.
 * @returns A new DataView instance.
 *
 * @example Creating DataView for binary data
 * ```typescript
 * const buffer = createArrayBuffer(8)
 * const view = createDataView(buffer)
 * view.setInt32(0, 42, true) // little-endian
 * view.getInt32(0, true) // => 42
 * ```
 */
export const createDataView = <TArrayBuffer extends ArrayBuffer | SharedArrayBuffer>(
  buffer: TArrayBuffer,
  byteOffset?: number,
  byteLength?: number
): DataView<TArrayBuffer> => _Reflect.construct(_DataView, [buffer, byteOffset, byteLength]) as DataView<TArrayBuffer>

/**
 * (Safe copy) Creates a new Uint8Array using the captured Uint8Array constructor.
 * Use this instead of `new Uint8Array()`.
 *
 * Supports all standard Uint8Array constructor overloads:
 * - `createUint8Array(length)` - Creates array of given length
 * - `createUint8Array(arrayLike)` - Creates from array-like or iterable
 * - `createUint8Array(buffer, byteOffset?, length?)` - Creates view over buffer
 *
 * @param length - The length of the array to create.
 * @returns A new Uint8Array instance.
 *
 * @example Creating Uint8Array
 * ```typescript
 * const bytes = createUint8Array(4)
 * bytes[0] = 255
 * // From array
 * const fromArray = createUint8Array([0x48, 0x65, 0x6c, 0x6c, 0x6f])
 * ```
 */
export function createUint8Array(length: number): Uint8Array<ArrayBuffer>
export function createUint8Array(array: ArrayLike<number> | Iterable<number>): Uint8Array<ArrayBuffer>
export function createUint8Array<TArrayBuffer extends ArrayBufferLike>(
  buffer: TArrayBuffer,
  byteOffset?: number,
  length?: number
): Uint8Array<TArrayBuffer>
export function createUint8Array(
  arg: number | ArrayLike<number> | Iterable<number> | ArrayBufferLike,
  byteOffset?: number,
  length?: number
): Uint8Array {
  if (typeof arg === 'number') {
    return _Reflect.construct(_Uint8Array, [arg]) as Uint8Array
  }
  if (arg instanceof _ArrayBuffer || (_SharedArrayBuffer !== undefined && arg instanceof _SharedArrayBuffer)) {
    return _Reflect.construct(_Uint8Array, [arg, byteOffset, length]) as Uint8Array
  }
  return _Reflect.construct(_Uint8Array, [arg]) as Uint8Array
}

/**
 * (Safe copy) Creates a new Uint8Array from an array-like or iterable object.
 */
export const uint8ArrayFrom = /*#__PURE__*/ _Uint8Array.from.bind(_Uint8Array) as typeof Uint8Array.from

/**
 * (Safe copy) Creates a new Uint8Array from a variable number of arguments.
 */
export const uint8ArrayOf = /*#__PURE__*/ _Uint8Array.of.bind(_Uint8Array) as typeof Uint8Array.of

/**
 * (Safe copy) Creates a new Uint8ClampedArray using the captured Uint8ClampedArray constructor.
 * Use this instead of `new Uint8ClampedArray()`.
 *
 * @param length - Number of elements to allocate in the clamped array.
 * @returns A new Uint8ClampedArray instance.
 *
 * @example Creating Uint8ClampedArray for pixels
 * ```typescript
 * const pixels = createUint8ClampedArray(4) // RGBA
 * pixels[0] = 300 // Clamped to 255
 * pixels[1] = -10 // Clamped to 0
 * ```
 */
export const createUint8ClampedArray = (length: number): Uint8ClampedArray<ArrayBuffer> =>
  _Reflect.construct(_Uint8ClampedArray, [length]) as Uint8ClampedArray<ArrayBuffer>

/**
 * (Safe copy) Creates a new Uint8ClampedArray from an array-like or iterable object.
 */
export const uint8ClampedArrayFrom = /*#__PURE__*/ _Uint8ClampedArray.from.bind(_Uint8ClampedArray) as typeof Uint8ClampedArray.from

/**
 * (Safe copy) Creates a new Uint8ClampedArray from a variable number of arguments.
 */
export const uint8ClampedArrayOf = /*#__PURE__*/ _Uint8ClampedArray.of.bind(_Uint8ClampedArray) as typeof Uint8ClampedArray.of

/**
 * (Safe copy) Creates a new Uint16Array using the captured Uint16Array constructor.
 * Use this instead of `new Uint16Array()`.
 *
 * @param length - The length of the array.
 * @returns A new Uint16Array instance.
 *
 * @example Creating Uint16Array
 * ```typescript
 * const shorts = createUint16Array(2)
 * shorts[0] = 65535 // Max value for 16-bit unsigned
 * ```
 */
export const createUint16Array = (length: number): Uint16Array<ArrayBuffer> =>
  _Reflect.construct(_Uint16Array, [length]) as Uint16Array<ArrayBuffer>

/**
 * (Safe copy) Creates a new Uint16Array from an array-like or iterable object.
 */
export const uint16ArrayFrom = /*#__PURE__*/ _Uint16Array.from.bind(_Uint16Array) as typeof Uint16Array.from

/**
 * (Safe copy) Creates a new Uint16Array from a variable number of arguments.
 */
export const uint16ArrayOf = /*#__PURE__*/ _Uint16Array.of.bind(_Uint16Array) as typeof Uint16Array.of

/**
 * (Safe copy) Creates a new Uint32Array using the captured Uint32Array constructor.
 * Use this instead of `new Uint32Array()`.
 *
 * @param length - The length of the array.
 * @returns A new Uint32Array instance.
 *
 * @example Creating Uint32Array
 * ```typescript
 * const ints = createUint32Array(4)
 * ints[0] = 0xFFFFFFFF // Max 32-bit unsigned value
 * ```
 */
export const createUint32Array = (length: number): Uint32Array<ArrayBuffer> =>
  _Reflect.construct(_Uint32Array, [length]) as Uint32Array<ArrayBuffer>

/**
 * (Safe copy) Creates a new Uint32Array from an array-like or iterable object.
 */
export const uint32ArrayFrom = /*#__PURE__*/ _Uint32Array.from.bind(_Uint32Array) as typeof Uint32Array.from

/**
 * (Safe copy) Creates a new Uint32Array from a variable number of arguments.
 */
export const uint32ArrayOf = /*#__PURE__*/ _Uint32Array.of.bind(_Uint32Array) as typeof Uint32Array.of

/**
 * (Safe copy) Creates a new Int8Array using the captured Int8Array constructor.
 * Use this instead of `new Int8Array()`.
 *
 * @param length - The length of the array.
 * @returns A new Int8Array instance.
 *
 * @example Creating Int8Array
 * ```typescript
 * const signed = createInt8Array(2)
 * signed[0] = -128 // Min value
 * signed[1] = 127  // Max value
 * ```
 */
export const createInt8Array = (length: number): Int8Array<ArrayBuffer> =>
  _Reflect.construct(_Int8Array, [length]) as Int8Array<ArrayBuffer>

/**
 * (Safe copy) Creates a new Int8Array from an array-like or iterable object.
 */
export const int8ArrayFrom = /*#__PURE__*/ _Int8Array.from.bind(_Int8Array) as typeof Int8Array.from

/**
 * (Safe copy) Creates a new Int8Array from a variable number of arguments.
 */
export const int8ArrayOf = /*#__PURE__*/ _Int8Array.of.bind(_Int8Array) as typeof Int8Array.of

/**
 * (Safe copy) Creates a new Int16Array using the captured Int16Array constructor.
 * Use this instead of `new Int16Array()`.
 *
 * @param length - The length of the array.
 * @returns A new Int16Array instance.
 *
 * @example Creating Int16Array
 * ```typescript
 * const shorts = createInt16Array(2)
 * shorts[0] = -32768 // Min value
 * shorts[1] = 32767  // Max value
 * ```
 */
export const createInt16Array = (length: number): Int16Array<ArrayBuffer> =>
  _Reflect.construct(_Int16Array, [length]) as Int16Array<ArrayBuffer>

/**
 * (Safe copy) Creates a new Int16Array from an array-like or iterable object.
 */
export const int16ArrayFrom = /*#__PURE__*/ _Int16Array.from.bind(_Int16Array) as typeof Int16Array.from

/**
 * (Safe copy) Creates a new Int16Array from a variable number of arguments.
 */
export const int16ArrayOf = /*#__PURE__*/ _Int16Array.of.bind(_Int16Array) as typeof Int16Array.of

/**
 * (Safe copy) Creates a new Int32Array using the captured Int32Array constructor.
 * Use this instead of `new Int32Array()`.
 *
 * @param length - The length of the array.
 * @returns A new Int32Array instance.
 *
 * @example Creating Int32Array
 * ```typescript
 * const ints = createInt32Array(2)
 * ints[0] = -2147483648 // Min value
 * ints[1] = 2147483647  // Max value
 * ```
 */
export const createInt32Array = (length: number): Int32Array<ArrayBuffer> =>
  _Reflect.construct(_Int32Array, [length]) as Int32Array<ArrayBuffer>

/**
 * (Safe copy) Creates a new Int32Array from an array-like or iterable object.
 */
export const int32ArrayFrom = /*#__PURE__*/ _Int32Array.from.bind(_Int32Array) as typeof Int32Array.from

/**
 * (Safe copy) Creates a new Int32Array from a variable number of arguments.
 */
export const int32ArrayOf = /*#__PURE__*/ _Int32Array.of.bind(_Int32Array) as typeof Int32Array.of

/**
 * (Safe copy) Creates a new Float32Array using the captured Float32Array constructor.
 * Use this instead of `new Float32Array()`.
 *
 * @param length - The length of the array.
 * @returns A new Float32Array instance.
 *
 * @example Creating Float32Array
 * ```typescript
 * const floats = createFloat32Array(3)
 * floats[0] = 3.14
 * floats[1] = -273.15
 * ```
 */
export const createFloat32Array = (length: number): Float32Array<ArrayBuffer> =>
  _Reflect.construct(_Float32Array, [length]) as Float32Array<ArrayBuffer>

/**
 * (Safe copy) Creates a new Float32Array from an array-like or iterable object.
 */
export const float32ArrayFrom = /*#__PURE__*/ _Float32Array.from.bind(_Float32Array) as typeof Float32Array.from

/**
 * (Safe copy) Creates a new Float32Array from a variable number of arguments.
 */
export const float32ArrayOf = /*#__PURE__*/ _Float32Array.of.bind(_Float32Array) as typeof Float32Array.of

/**
 * (Safe copy) Creates a new Float64Array using the captured Float64Array constructor.
 * Use this instead of `new Float64Array()`.
 *
 * @param length - The length of the array.
 * @returns A new Float64Array instance.
 *
 * @example Creating Float64Array
 * ```typescript
 * const doubles = createFloat64Array(2)
 * doubles[0] = Math.PI
 * doubles[1] = Number.MAX_VALUE
 * ```
 */
export const createFloat64Array = (length: number): Float64Array<ArrayBuffer> =>
  _Reflect.construct(_Float64Array, [length]) as Float64Array<ArrayBuffer>

/**
 * (Safe copy) Creates a new Float64Array from an array-like or iterable object.
 */
export const float64ArrayFrom = /*#__PURE__*/ _Float64Array.from.bind(_Float64Array) as typeof Float64Array.from

/**
 * (Safe copy) Creates a new Float64Array from a variable number of arguments.
 */
export const float64ArrayOf = /*#__PURE__*/ _Float64Array.of.bind(_Float64Array) as typeof Float64Array.of

/**
 * (Safe copy) Creates a new BigInt64Array using the captured BigInt64Array constructor.
 * Use this instead of `new BigInt64Array()`.
 *
 * @param length - The length of the array.
 * @returns A new BigInt64Array instance.
 *
 * @example Creating BigInt64Array
 * ```typescript
 * const bigInts = createBigInt64Array(2)
 * bigInts[0] = -9223372036854775808n // Min value
 * bigInts[1] = 9223372036854775807n  // Max value
 * ```
 */
export const createBigInt64Array = (length: number): BigInt64Array<ArrayBuffer> =>
  _Reflect.construct(_BigInt64Array, [length]) as BigInt64Array<ArrayBuffer>

/**
 * (Safe copy) Creates a new BigInt64Array from an array-like or iterable object.
 */
export const bigInt64ArrayFrom = /*#__PURE__*/ _BigInt64Array.from.bind(_BigInt64Array) as typeof BigInt64Array.from

/**
 * (Safe copy) Creates a new BigInt64Array from a variable number of arguments.
 */
export const bigInt64ArrayOf = /*#__PURE__*/ _BigInt64Array.of.bind(_BigInt64Array) as typeof BigInt64Array.of

/**
 * (Safe copy) Creates a new BigUint64Array using the captured BigUint64Array constructor.
 * Use this instead of `new BigUint64Array()`.
 *
 * @param length - The length of the array.
 * @returns A new BigUint64Array instance.
 *
 * @example Creating BigUint64Array
 * ```typescript
 * const bigUints = createBigUint64Array(2)
 * bigUints[0] = 0n
 * bigUints[1] = 18446744073709551615n // Max value
 * ```
 */
export const createBigUint64Array = (length: number): BigUint64Array<ArrayBuffer> =>
  _Reflect.construct(_BigUint64Array, [length]) as BigUint64Array<ArrayBuffer>

/**
 * (Safe copy) Creates a new BigUint64Array from an array-like or iterable object.
 */
export const bigUint64ArrayFrom = /*#__PURE__*/ _BigUint64Array.from.bind(_BigUint64Array) as typeof BigUint64Array.from

/**
 * (Safe copy) Creates a new BigUint64Array from a variable number of arguments.
 */
export const bigUint64ArrayOf = /*#__PURE__*/ _BigUint64Array.of.bind(_BigUint64Array) as typeof BigUint64Array.of

/**
 * (Safe copy) Namespace object containing all TypedArray utilities.
 * Note: Importing this imports all methods in this namespace (no tree-shaking).
 */
export const TypedArrays = /*#__PURE__*/ _freeze({
  createArrayBuffer,
  isView,
  createSharedArrayBuffer,
  createDataView,
  createUint8Array,
  uint8ArrayFrom,
  uint8ArrayOf,
  createUint8ClampedArray,
  uint8ClampedArrayFrom,
  uint8ClampedArrayOf,
  createUint16Array,
  uint16ArrayFrom,
  uint16ArrayOf,
  createUint32Array,
  uint32ArrayFrom,
  uint32ArrayOf,
  createInt8Array,
  int8ArrayFrom,
  int8ArrayOf,
  createInt16Array,
  int16ArrayFrom,
  int16ArrayOf,
  createInt32Array,
  int32ArrayFrom,
  int32ArrayOf,
  createFloat32Array,
  float32ArrayFrom,
  float32ArrayOf,
  createFloat64Array,
  float64ArrayFrom,
  float64ArrayOf,
  createBigInt64Array,
  bigInt64ArrayFrom,
  bigInt64ArrayOf,
  createBigUint64Array,
  bigUint64ArrayFrom,
  bigUint64ArrayOf,
} as const)
