/**
 * Browser-side channel management for secure bidirectional communication.
 *
 * @module @hyperfrontend/network-protocol/browser/channel
 */
import { createChannelFactory } from '../../lib/channel/creators/create-channel'
import { createChannelStoreFactory } from '../../lib/channel/creators/create-channel-store'
import { createReceiver } from '../receiver'
import { createSender } from '../sender'

/**
 * Creates a channel (browser binding): binds one protocol provider to one negotiated session over the given send and receive callbacks.
 * Throws in the caller's frame when the provider cannot key the session.
 */
export const createChannel = /*#__PURE__*/ createChannelFactory(createSender, createReceiver)
/**
 * Creates a store that holds channels and finds or removes them by name or id; its `create` makes each channel with `createChannel` (browser binding).
 */
export const createChannelStore = /*#__PURE__*/ createChannelStoreFactory(createChannel)
export type {
  HelloExchange,
  Protocol,
  ProtocolProvider,
  StopResumeControl,
  OutboundPipeline,
  InboundPipeline,
  Channel,
  ChannelOptions,
  ChannelCreater,
  ChannelEntry,
  ChannelStore,
} from '../../lib/channel/model'
export type { PacketDrop, PacketDropHandler, PacketDropStage } from '../../lib/packet/model'
export type { HelloOutcome, ProtocolSession, SessionRole } from '../../lib/security/model'
export { getFirstInvalidProtocolProperty } from '../../lib/channel/validations/get-first-invalid-protocol-property'
export { isValidChannel } from '../../lib/channel/validations/is-valid-channel'
export { isValidLabel } from '../../lib/channel/validations/is-valid-label'
export { isValidReceiver } from '../../lib/channel/validations/is-valid-receiver'
export { isValidSender } from '../../lib/channel/validations/is-valid-sender'
export { isValidSession } from '../../lib/channel/validations/is-valid-session'
