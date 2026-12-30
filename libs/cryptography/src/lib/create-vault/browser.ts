import { decrypt } from '../decrypt/browser'
import { encrypt } from '../encrypt/browser'
import { getRandomValues } from '../get-random-values/browser'
import { createValueCreator } from './create-value-creator'

/**
 * Creates a vault that keeps labelled strings encrypted in memory under a password it generates (browser implementation).
 *
 * `getPassword` hands the password out once. In single-use mode, the first read that finds a value
 * closes the vault. The password lives in the same process, so a vault keeps values out of debugger
 * views and accidental logs, not away from code running in that process.
 *
 * @param singleUse - Whether the first read that finds a value closes the vault; defaults to false
 * @returns A frozen vault
 */
export const createVault = /*#__PURE__*/ createValueCreator(getRandomValues, encrypt, decrypt)
