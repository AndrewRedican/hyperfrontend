import { createHash } from '../create-hash/node'
import { createGetTimeBasedPassword } from './create-get-time-based-password'

/**
 * Derives the value of a UTC time window, optionally the previous or next one (Node.js implementation).
 * The same time and window give the same string on any machine.
 * Uses Node.js crypto module for hash generation.
 *
 * The value comes from the clock alone, with no secret mixed in, so it is not an RFC 6238 TOTP:
 * anyone who knows the window can compute it. Combine it with a secret before using it as a credential.
 *
 * @param currentUtcTime - The current UTC time for password generation
 * @param baseTimeWindow - The base time window in minutes that defines password validity period
 * @param windowOffset - The window offset (-1 for previous window, 0 for current, 1 for next window)
 * @returns A promise that resolves to the generated time-based password
 */
export const getTimeBasedPassword = /*#__PURE__*/ createGetTimeBasedPassword(createHash)
