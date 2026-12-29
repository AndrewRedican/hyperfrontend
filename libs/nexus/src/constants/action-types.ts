export { ACTION_TYPES } from '../types/action'

/**
 * Convenience exports for individual action types
 * Accessing through ACTION_TYPES.* to avoid destructuring issues
 */
import { ACTION_TYPES as _ACTION_TYPES } from '../types/action'

/**
 * Action a broker answers with when it receives a malformed or unexpected action; fires `invalid` on the side that sent it
 */
export const INVALID_REQUEST = _ACTION_TYPES.INVALID_REQUEST
/** Action that opens a handshake: carries the requester's contract and, when security is negotiated, its offer */
export const REQUEST_CONNECTION = _ACTION_TYPES.REQUEST_CONNECTION
/** Action a requester sends to withdraw a handshake that has not completed */
export const CANCEL_CONNECTION = _ACTION_TYPES.CANCEL_CONNECTION
/** Action that confirms a withdrawn handshake was cancelled on the other side */
export const CANCEL_CONNECTION_ACKNOWLEDGED = _ACTION_TYPES.CANCEL_CONNECTION_ACKNOWLEDGED
/**
 * Action that accepts a handshake: carries the responder's contract, and is re-sent until the requester opens the connection
 */
export const ACCEPT_CONNECTION = _ACTION_TYPES.ACCEPT_CONNECTION
/** Action that refuses a handshake, with the reason; fires `deny` on the requester */
export const DENY_CONNECTION = _ACTION_TYPES.DENY_CONNECTION
/** Action that starts an orderly close: the other side flushes, acknowledges and closes */
export const CLOSE_CONNECTION = _ACTION_TYPES.CLOSE_CONNECTION
/** Action that confirms an orderly close, letting the side that started it finish closing */
export const CLOSE_CONNECTION_ACKNOWLEDGED = _ACTION_TYPES.CLOSE_CONNECTION_ACKNOWLEDGED
/** Action that tears a connection down at once, with no acknowledgement */
export const DESTROY_CONNECTION = _ACTION_TYPES.DESTROY_CONNECTION
/** Action that completes a handshake once the requester has the acceptance, with its security confirmation when security was negotiated */
export const OPEN_CONNECTION = _ACTION_TYPES.OPEN_CONNECTION
/** Action that carries one user message over an open connection */
export const NEW_MESSAGE = _ACTION_TYPES.NEW_MESSAGE

/** Sealed control action that confirms the sender derived the session keys; never routed */
export const SECURITY_CONFIRMED = _ACTION_TYPES.SECURITY_CONFIRMED
