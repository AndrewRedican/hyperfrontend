import { utf8StringToUint8Array } from '@hyperfrontend/string-utils/node'
import { generateKey } from '../generate-key/node'
import { getRandomValues } from '../get-random-values/node'
import { subtle } from '../subtle/node'
import { createEncrypt } from './create-encrypt'

/**
 * Encrypts a string under a password with AES-GCM (Node.js implementation).
 *
 * The key is derived from the password with PBKDF2 under a random salt, using `keyStretchingConfig`,
 * and every call draws a new IV. Both travel in the result, so the password is all `decrypt` needs,
 * and the same message encrypted twice gives two different results.
 *
 * @param message - The text to encrypt; must not be empty
 * @param password - The password to derive the key from; must not be empty
 * @returns The 16-byte salt, the 12-byte IV, then the ciphertext with its 16-byte tag
 * @throws {Error} When the message or the password is empty
 */
export const encrypt = /*#__PURE__*/ createEncrypt(utf8StringToUint8Array, getRandomValues, generateKey, subtle)
