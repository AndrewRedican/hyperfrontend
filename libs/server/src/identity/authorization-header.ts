import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** What an `Authorization` header says. */
export interface AuthorizationReading {
  /** The scheme in lower case, or the empty scheme when the text before the first space is no scheme. The empty scheme matches nothing. */
  readonly scheme: string
  /** What follows the scheme and its spaces, or `null` when the header is too long or that rest is not one run of visible ASCII. */
  readonly credentials: string | null
}

// note: A scheme name: a letter, then letters, digits and hyphens.
const SCHEME = /^[A-Za-z][A-Za-z0-9-]*$/

// note: Credentials: one run of visible ASCII, so no space and no control character.
const CREDENTIALS = /^[!-~]+$/

// note: The spaces between a scheme and its credentials.
const LEADING_SPACES = /^ +/

// note: The longest header whose credentials are read.
const LONGEST_HEADER = 8192

/**
 * Reads the scheme and the credentials of an `Authorization` header, as the identity step and every authenticator that reads the header do.
 * The scheme is the text before the first space, whatever follows it, so `Digest username="x", realm="y"` has the scheme `digest`.
 * Node.js keeps the first `Authorization` header of a request and discards the rest; this reads what Node.js kept.
 *
 * @param header - The request's `authorization` header, or `undefined` when it has none.
 * @returns The scheme and the credentials, frozen, or `null` for a request without the header.
 *
 * @example Reading three headers
 * ```typescript
 * readAuthorization('Bearer eyJhbGciOiJFUzI1NiJ9.e30.c2ln') // { scheme: 'bearer', credentials: 'eyJhbGciOiJFUzI1NiJ9.e30.c2ln' }
 * readAuthorization('Digest username="x", realm="y"') // { scheme: 'digest', credentials: null }
 * readAuthorization(undefined) // null
 * ```
 */
export function readAuthorization(header: string | undefined): AuthorizationReading | null {
  if (header === undefined) {
    return null
  }
  const space = header.indexOf(' ')
  const first = space === -1 ? header : header.slice(0, space)
  const rest = header.slice(first.length).replace(LEADING_SPACES, '')
  return freeze({
    scheme: SCHEME.test(first) ? first.toLowerCase() : '',
    credentials: header.length <= LONGEST_HEADER && CREDENTIALS.test(rest) ? rest : null,
  })
}
