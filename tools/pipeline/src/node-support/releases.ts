/**
 * Releases and days as the Node.js support check compares them: a release is
 * `major.minor.patch`, a day is `YYYY-MM-DD` in UTC.
 *
 * @module node-support/releases
 */

import { dateParse } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { isNaN } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'

/** The length of a day in milliseconds. */
const DAY_MS = 86_400_000

/**
 * Whether a text holds decimal digits and nothing else.
 *
 * @param text - What to test
 * @returns True for one digit or more
 */
function isDigits(text: string): boolean {
  return text !== '' && [...text].every((char) => char >= '0' && char <= '9')
}

/**
 * Whether a text is a release: `major.minor.patch`, digits only.
 *
 * @param text - The text, such as `22.24.0`
 * @returns True for a release
 */
export function isRelease(text: string): boolean {
  const parts = text.split('.')
  return parts.length === 3 && parts.every(isDigits)
}

/**
 * Whether a text is a day: `YYYY-MM-DD`, naming a month that exists.
 *
 * @param text - The text, such as `2027-04-30`
 * @returns True for a day
 */
export function isDay(text: string): boolean {
  const parts = text.split('-')
  return parts.length === 3 && parts.every(isDigits) && parts.map((part) => part.length).join('-') === '4-2-2' && !isNaN(dateParse(text))
}

/**
 * Orders two releases, lowest first.
 *
 * @param left - A release
 * @param right - Another release
 * @returns A negative number when the left one is lower, zero when they are the same release, a positive number otherwise
 */
export function compareReleases(left: string, right: string): number {
  const ours = left.split('.').map(Number)
  const theirs = right.split('.').map(Number)
  return ours[0] - theirs[0] || ours[1] - theirs[1] || ours[2] - theirs[2]
}

/**
 * How many days lie between two days.
 *
 * @param from - The earlier day
 * @param to - The later day
 * @returns The count of days, negative when `to` is the earlier one
 */
export function daysBetween(from: string, to: string): number {
  return (dateParse(to) - dateParse(from)) / DAY_MS
}
