import { arrayBufferToUtf8String } from '@hyperfrontend/string-utils/browser'
import { generateKey } from '../generate-key/browser'
import { subtle } from '../subtle/browser'
import { createDecrypt } from './create-decrypt'

/**
 * Decrypts the output of `encrypt`, from either binding, with the password it was encrypted under (browser implementation).
 *
 * AES-GCM authenticates the whole message before decrypting it, so a wrong password and modified
 * bytes fail the same way.
 *
 * @param encrypted - The bytes `encrypt` returned
 * @param password - The password the message was encrypted under
 * @returns The original string
 * @throws {Error} When the bytes or the password are empty
 * @throws {DOMException} Named `OperationError` when the password is wrong or the bytes were modified
 */
export const decrypt = /*#__PURE__*/ createDecrypt(arrayBufferToUtf8String, generateKey, subtle)
