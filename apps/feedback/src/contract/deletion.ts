import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { idOfReference, randomLetters } from './reference'

// note: How many letters a deletion key's secret has: 26 of five bits, 130 bits, so a code cannot be guessed however many are tried.
const SECRET_LETTERS = 26

// note: A secret as a visitor may write it back: 26 letters of the alphabet a reference is written in.
const SECRET = /^[0-9a-hjkmnp-tv-z]{26}$/

/** The key a report may be deleted with: the secret its visitor is given, and the digest kept in its place. */
export interface DeletionKey {
  /** What the visitor is given, inside the deletion code, and the service never keeps. */
  readonly secret: string
  /** The secret's SHA-256 digest in hexadecimal, kept with the report. */
  readonly digest: string
}

/** A deletion code read back: the report it names and the secret that proves it was given for that report. */
export interface DeletionCode {
  /** The id the report is kept under. */
  readonly id: string
  /** The secret the code carries. */
  readonly secret: string
}

/**
 * Writes a secret's digest, the form in which a deletion key is kept.
 *
 * @param secret - The letters a visitor is given.
 * @returns Its SHA-256 digest in hexadecimal.
 */
function digestOf(secret: string): string {
  return createHash('sha256').update(secret).digest('hex')
}

/**
 * Makes the deletion key of a new report: a secret nobody else is given, and the digest that is kept with the report so the secret
 * itself is never stored.
 *
 * @param random - The source of random bytes; the system's when omitted.
 * @returns The secret and its digest.
 *
 * @example
 * ```typescript
 * const key = createDeletionKey()
 * holdsKey(key.secret, key.digest) // => true
 * ```
 */
export function createDeletionKey(random: (size: number) => Uint8Array = randomBytes): DeletionKey {
  const secret = randomLetters(SECRET_LETTERS, random)
  return { secret, digest: digestOf(secret) }
}

/**
 * Writes the deletion code a visitor is given for a report: its reference, `-`, and the secret, so the one string names the report and
 * proves it was given for it.
 *
 * @param reference - The report's reference.
 * @param secret - The secret of its deletion key.
 * @returns The reference and the secret, joined by a hyphen.
 *
 * @example
 * ```typescript
 * deletionCode('fb-mxci7eo0-k7q2m9xw4t', '0123456789abcdefghjkmnpqrs')
 * // => 'fb-mxci7eo0-k7q2m9xw4t-0123456789abcdefghjkmnpqrs'
 * ```
 */
export function deletionCode(reference: string, secret: string): string {
  return `${reference}-${secret}`
}

/**
 * Reads a deletion code a visitor wrote back.
 *
 * @param text - The code, in either case, with spaces around it.
 * @returns The report's id and the secret, or `null` for text that is no deletion code.
 *
 * @example
 * ```typescript
 * readDeletionCode('FB-mxci7eo0-k7q2m9xw4t-0123456789ABCDEFGHJKMNPQRS')
 * // => { id: '001796601600000-k7q2m9xw4t', secret: '0123456789abcdefghjkmnpqrs' }
 * readDeletionCode('fb-mxci7eo0-k7q2m9xw4t') // => null
 * ```
 */
export function readDeletionCode(text: string): DeletionCode | null {
  const cleaned = text.trim().toLowerCase()
  const cut = cleaned.lastIndexOf('-')
  const secret = cleaned.slice(cut + 1)
  const id = idOfReference(cleaned.slice(0, cut))
  return id !== null && SECRET.test(secret) ? { id, secret } : null
}

/**
 * Tells whether a secret is the one a kept digest was made from, comparing the digests in constant time.
 *
 * @param secret - The secret a visitor sent.
 * @param digest - The digest kept with the report.
 * @returns `true` when the secret is the report's.
 *
 * @example
 * ```typescript
 * holdsKey('0123456789abcdefghjkmnpqrs', createDeletionKey().digest) // => false
 * ```
 */
export function holdsKey(secret: string, digest: string): boolean {
  return timingSafeEqual(Buffer.from(digestOf(secret), 'hex'), Buffer.from(digest, 'hex'))
}
