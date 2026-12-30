/**
 * The compiler's proof that every isomorphic export of this package has one type on every
 * platform: the typecheck target fails when a mirrored value differs. Written from the
 * `isomorphic` groups of project.json by `workspace/lib-isomorphic-exports --fix`; edit those instead.
 *
 * @module isomorphic-types
 */
import type * as browserChannel from './browser/channel/index'
import type * as browserData from './browser/data/index'
import type * as browserV3 from './browser/v3/index'
import type * as browserV4 from './browser/v4/index'
import type * as nodeChannel from './node/channel/index'
import type * as nodeData from './node/data/index'
import type * as nodeV3 from './node/v3/index'
import type * as nodeV4 from './node/v4/index'

/** True when `A` and `B` are the same type, overloads, optionality and readonly included. */
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

/** Compiles only for `true`. */
type Holds<T extends true> = T

/** One holding identity per isomorphic export and platform. */
export type Parity = [
  Holds<Same<typeof browserChannel.createChannel, typeof nodeChannel.createChannel>>,
  Holds<Same<typeof browserChannel.createChannelStore, typeof nodeChannel.createChannelStore>>,
  Holds<Same<typeof browserData.createData, typeof nodeData.createData>>,
  Holds<Same<typeof browserV3.createProtocol, typeof nodeV3.createProtocol>>,
  Holds<Same<typeof browserV4.createProtocol, typeof nodeV4.createProtocol>>,
]
