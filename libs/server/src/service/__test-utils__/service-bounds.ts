import type { ExchangeBounds } from '../exchange'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** The request and stream bounds of a service that sets none, for a spec that builds an exchange or a listener by hand. */
export const SERVICE_BOUNDS: ExchangeBounds = freeze({ requestTimeoutMs: 60000, readIdleTimeoutMs: 60000, streamIdleTimeoutMs: 60000 })
