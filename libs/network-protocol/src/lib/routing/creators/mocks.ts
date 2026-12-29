import type { Channel } from '../../channel/model'
import type { Topic } from '../../topic/model'
import type { RoutedUnencryptedPacket, RoutedWirePacket, Subscriptions, Router, RoutingOptions } from '../model'
import { createWeakMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/weak-map'
import { unencryptedPacket, wirePacket } from '../../packet/creators/mocks'
import { topicId } from '../../topic/creators/mocks'

/** The mock unencrypted packet addressed to the mock topic */
export const routedUnencryptedPacket: RoutedUnencryptedPacket = {
  topicId,
  packet: unencryptedPacket,
}

/** The mock wire packet addressed to the mock topic */
export const routedWirePacket: RoutedWirePacket = {
  topicId,
  packet: wirePacket,
}

/** An empty map of channels to the topics they follow, shared by both routing options */
export const subscriptions: Subscriptions = createWeakMap<Channel, Topic[]>()

/** Routing options whose subscriptions stay fixed, so a router's result can be reused across messages */
export const staticRouting: RoutingOptions = {
  isDynamic: false,
  subscriptions,
}

/** Routing options whose subscriptions may change, so the router is called again for each message */
export const dynamicRouting: RoutingOptions = {
  isDynamic: true,
  subscriptions,
}

/**
 * Mock router that returns static routing options.
 *
 * @returns Static routing configuration
 *
 * @example Using the mock router
 * ```typescript
 * const options = router([], [])
 * // => { isDynamic: false, subscriptions: WeakMap }
 * ```
 */
export const router: Router = () => staticRouting
