import { getTimeBasedPassword } from '../get-time-based-password/browser'
import { createTimeBasedPasswords } from './create-get-time-based-passwords'

/**
 * Derives the values of the current, previous and next UTC time windows (browser implementation).
 * The adjacent windows let a receiver accept a peer whose clock is one window out of step.
 *
 * The value comes from the clock alone, with no secret mixed in, so it is not an RFC 6238 TOTP:
 * anyone who knows the window can compute it. Combine it with a secret before using it as a credential.
 *
 * @param currentUtcTime - The current UTC time for password generation
 * @param baseTimeWindow - The base time window in minutes that defines password validity periods
 * @returns An object containing generator functions for current, previous, and next window passwords
 */
export const getTimeBasedPasswords = /*#__PURE__*/ createTimeBasedPasswords(getTimeBasedPassword)
