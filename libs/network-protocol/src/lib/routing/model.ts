/* lint-disable typescript/no-explicit-any */
import type { Channel } from '../channel/model'
import type { UnencryptedPacket } from '../packet/model'
import type { Topic } from '../topic/model'

/**
 * A packet routed to a specific topic.
 */
export interface RoutedPacket {
  /** Topic identifier for routing */
  topicId: string
  /** The packet payload */
  packet: unknown
}

/**
 * A routed packet carrying sealed wire bytes.
 */
export interface RoutedWirePacket extends RoutedPacket {
  /** The sealed frame */
  packet: Uint8Array
}

/**
 * A routed packet with unencrypted payload.
 */
export interface RoutedUnencryptedPacket<T = any> extends RoutedPacket {
  /** Unencrypted packet with typed payload */
  packet: UnencryptedPacket<T>
}

/** Maps channels to their subscribed topics */
export type Subscriptions = WeakMap<Channel, Topic[]>

/**
 * A subscription map and a hint, as a `Router` returns them. No function this package
 * exports reads them: the delivery loop that consults them is yours to write.
 */
export interface RoutingOptions {
  /**
   * A hint for your delivery code: `true` when the subscriptions may change between messages
   * and the router should be called again for each one, `false` when its result can be reused.
   */
  isDynamic: boolean

  /**
   * Maps each channel to the topics it subscribes to.
   */
  subscriptions: Subscriptions
}

/**
 * The shape of a function you write to map the available channels to the topics each one
 * subscribes to. The package declares the type; it never calls a router or delivers by topic.
 *
 * @param channels The channels that may receive messages.
 * @param topics The topics messages can belong to.
 * @returns RoutingOptions The subscription map and the `isDynamic` hint for your delivery code.
 */
export type Router = (channels: Channel[], topics: Topic[]) => RoutingOptions
