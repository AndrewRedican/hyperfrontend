import { utf8StringToUint8Array } from '@hyperfrontend/string-utils/node'
import { subtle } from '../subtle/node'
import { createKeyGenerator } from './create-key-generator'

/**
 * Derives the non-extractable AES-GCM-256 key that `encrypt` and `decrypt` use from a password and a salt,
 * with PBKDF2 under `keyStretchingConfig` (Node.js implementation).
 *
 * @param password - The password; a non-empty string
 * @param salt - The salt, such as the first 16 bytes of an `encrypt` result
 * @returns A key permitted to encrypt and decrypt
 * @throws {Error} When the password is not a non-empty string, or the salt is missing
 */
export const generateKey = /*#__PURE__*/ createKeyGenerator(subtle, utf8StringToUint8Array)
