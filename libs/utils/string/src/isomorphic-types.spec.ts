/**
 * The compiler's proof that every isomorphic export of this package has one type on every
 * platform: the typecheck target fails when a mirrored value differs. Written from the
 * `isomorphic` groups of project.json by `workspace/lib-isomorphic-exports --fix`; edit those instead.
 *
 * @module isomorphic-types
 */
import type * as browser from './browser/index'
import type * as node from './node/index'

/** True when `A` and `B` are the same type, overloads, optionality and readonly included. */
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

/** Compiles only for `true`. */
type Holds<T extends true> = T

/** One holding identity per isomorphic export and platform. */
export type Parity = [
  Holds<Same<typeof browser.base64ToUint8Array, typeof node.base64ToUint8Array>>,
  Holds<Same<typeof browser.fromBase64, typeof node.fromBase64>>,
  Holds<Same<typeof browser.toBase64, typeof node.toBase64>>,
  Holds<Same<typeof browser.uint8ArrayToBase64, typeof node.uint8ArrayToBase64>>,
  Holds<Same<typeof browser.utf8StringToUint8Array, typeof node.utf8StringToUint8Array>>,
]
