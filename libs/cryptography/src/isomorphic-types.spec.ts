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
  Holds<Same<typeof browser.createHash, typeof node.createHash>>,
  Holds<Same<typeof browser.createKeyAgreement, typeof node.createKeyAgreement>>,
  Holds<Same<typeof browser.createVault, typeof node.createVault>>,
  Holds<Same<typeof browser.decrypt, typeof node.decrypt>>,
  Holds<Same<typeof browser.encrypt, typeof node.encrypt>>,
  Holds<Same<typeof browser.expandKey, typeof node.expandKey>>,
  Holds<Same<typeof browser.generateKey, typeof node.generateKey>>,
  Holds<Same<typeof browser.getRandomValues, typeof node.getRandomValues>>,
  Holds<Same<typeof browser.getTimeBasedPassword, typeof node.getTimeBasedPassword>>,
  Holds<Same<typeof browser.getTimeBasedPasswords, typeof node.getTimeBasedPasswords>>,
  Holds<Same<typeof browser.open, typeof node.open>>,
  Holds<Same<typeof browser.seal, typeof node.seal>>,
  Holds<Same<typeof browser.stretchPassword, typeof node.stretchPassword>>,
  Holds<Same<typeof browser.subtle, typeof node.subtle>>,
]
