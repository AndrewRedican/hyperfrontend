import { randomBytes } from 'node:crypto'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'

// note: The letters a reference's random part is written in: Crockford's base 32, which leaves out i, l, o and u so that a reference read aloud or copied by hand is not mistaken.
const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'

// note: A reference as a visitor may write it back, in either case: `fb-`, the time in base 36, `-`, ten letters of the alphabet.
const REFERENCE = /^fb-([0-9a-z]{1,10})-([0-9a-hjkmnp-tv-z]{10})$/

// note: How many digits an id writes its time in: every time a date can hold fits in fifteen.
const TIME_DIGITS = 15

/** A record's place in the store and the reference its visitor is given for it. */
export interface Named {
  /** The id the record is kept under: its time in fifteen digits, `-`, and its random part, so the store lists records oldest first. */
  readonly id: string
  /** What the visitor is told: `fb-`, the time in base 36, `-`, and the same random part. */
  readonly reference: string
}

/**
 * Writes a time as an id begins with it.
 *
 * @param at - Milliseconds since the epoch.
 * @returns The time in fifteen digits, padded with zeros, so ids sort as their times do.
 *
 * @example
 * ```typescript
 * idTime(1796601600000) // => '001796601600000'
 * ```
 */
export function idTime(at: number): string {
  return `${at}`.padStart(TIME_DIGITS, '0')
}

/**
 * Draws letters of the alphabet a reference is written in, five random bits each.
 *
 * @param count - How many letters.
 * @param random - The source of random bytes.
 * @returns The letters, one for each byte drawn.
 *
 * @example
 * ```typescript
 * randomLetters(10, randomBytes) // => 'k7q2m9xw4t', with other random letters
 * ```
 */
export function randomLetters(count: number, random: (size: number) => Uint8Array): string {
  return [...random(count)].map((byte) => ALPHABET[byte % 32]).join('')
}

/**
 * Names a new record: ten random letters, fifty bits, so a reference cannot be guessed from another, and the time it was received, so the
 * store lists records in the order they came and a reference finds its record without an index.
 *
 * @param at - When the record was received, in milliseconds since the epoch.
 * @param random - The source of random bytes; the system's when omitted.
 * @returns The id and the reference.
 *
 * @example
 * ```typescript
 * nameRecord(1796601600000)
 * // => { id: '001796601600000-k7q2m9xw4t', reference: 'fb-mxci7eo0-k7q2m9xw4t' }, with other random letters
 * ```
 */
export function nameRecord(at: number, random: (size: number) => Uint8Array = randomBytes): Named {
  const part = randomLetters(10, random)
  return { id: `${idTime(at)}-${part}`, reference: `fb-${at.toString(36)}-${part}` }
}

/**
 * Reads a reference a visitor or the operator wrote back into the id of its record.
 *
 * @param text - The reference, in either case, with spaces around it.
 * @returns The id, or `null` for text that is no reference.
 *
 * @example
 * ```typescript
 * idOfReference('FB-mxci7eo0-K7Q2M9XW4T') // => '001796601600000-k7q2m9xw4t'
 * idOfReference('fb-1-short') // => null
 * ```
 */
export function idOfReference(text: string): string | null {
  const found = REFERENCE.exec(text.trim().toLowerCase())
  return found === null ? null : `${idTime(parseInt(found[1] as string, 36))}-${found[2] as string}`
}

/**
 * Writes the reference of a record from its id.
 *
 * @param id - The id the record is kept under.
 * @returns Its reference.
 *
 * @example
 * ```typescript
 * referenceOfId('001796601600000-k7q2m9xw4t') // => 'fb-mxci7eo0-k7q2m9xw4t'
 * ```
 */
export function referenceOfId(id: string): string {
  const [time = '', part = ''] = id.split('-')
  return `fb-${parseInt(time, 10).toString(36)}-${part}`
}

/**
 * Reads the time an id begins with.
 *
 * @param id - The id the record is kept under.
 * @returns When the record was received, in milliseconds since the epoch.
 */
export function timeOfId(id: string): number {
  return parseInt(id.slice(0, TIME_DIGITS), 10)
}
