import { error, warn, log, info, debug } from '@hyperfrontend/immutable-api-utils/built-in-copy/console'
import { createLogger } from './create-logger'

/**
 * The shared logger, writing through the console methods captured when the module loads
 */
export const logger = /*#__PURE__*/ createLogger(error, warn, log, info, debug)
