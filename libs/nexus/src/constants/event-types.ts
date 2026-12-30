/** Channel event fired when a connection opens */
export const OPEN = 'open' as const
/** Channel event fired when a connection has closed */
export const CLOSE = 'close' as const
/** Channel event fired when a handshake is cancelled */
export const CANCEL = 'cancel' as const
/** Channel event fired when the other side refuses a handshake */
export const DENY = 'deny' as const
/** Channel event fired when the other side reports an action of ours as invalid */
export const INVALID = 'invalid' as const
