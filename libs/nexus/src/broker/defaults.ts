import type { BrokerSettings } from './types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/**
 * Default broker settings
 * Used when settings are partially provided
 */
export const defaultBrokerSettings: Partial<BrokerSettings> = /*#__PURE__*/ freeze({
  whitelist: /*#__PURE__*/ freeze([]),
  blacklist: /*#__PURE__*/ freeze([]),
  contractExtension: false,
  logLevel: 'error',
} as Partial<BrokerSettings>)
