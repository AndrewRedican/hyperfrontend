import type { SameSite } from './types'
import { createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { ceil, max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** What a request's `Cookie` header holds under one name. */
export interface CookieReading {
  /** `none`: no pair of the name. `duplicate`: two or more. `malformed`: one, whose value is not 1 to 4096 characters of the base64url alphabet. `found`: one sound value. */
  readonly state: 'none' | 'duplicate' | 'malformed' | 'found'
  /** The value of the one pair, when the state is `found`; empty otherwise. */
  readonly value: string
}

/** How one cookie of the tier is written. */
export interface CookieShape {
  /** The cookie's full name, its prefix included. */
  readonly name: string
  /** The `SameSite` attribute. */
  readonly sameSite: SameSite
  /** `true` drops `Secure`, for plain http on a loopback host in development. */
  readonly insecure: boolean
}

// note: What a sealed value is written in; a cookie value of the tier holds nothing else.
const VALUE = /^[A-Za-z0-9_-]+$/

// note: The longest value read and the longest line written, the size browsers agree to keep.
const COOKIE_LIMIT = 4096

/**
 * Gives a cookie its full name: the `__Host-` prefix, which a sibling subdomain and a plain-http attacker cannot set, unless the cookie is for plain http in development.
 *
 * @param name - The cookie's name without its prefix.
 * @param insecure - `true` to leave the prefix out.
 * @returns The name a browser stores the cookie under.
 *
 * @example Naming the session cookie
 * ```typescript
 * cookieName('session', false) // '__Host-session'
 * cookieName('session', true) // 'session'
 * ```
 */
export function cookieName(name: string, insecure: boolean): string {
  return insecure ? name : `__Host-${name}`
}

/**
 * Takes the spaces and tabs off both ends of one part of a `Cookie` header.
 *
 * @param part - The text between two semicolons.
 * @returns The part without its padding.
 */
function trimmed(part: string): string {
  const padded = (at: number): boolean => part[at] === ' ' || part[at] === '\t'
  let start = 0
  let end = part.length
  while (start < end && padded(start)) {
    start += 1
  }
  while (end > start && padded(end - 1)) {
    end -= 1
  }
  return part.slice(start, end)
}

/**
 * Reads one cookie by its full name off a request's `Cookie` header. The header is split on `;`, each part trimmed of spaces and tabs and split at its first `=`,
 * and a part counts when its name equals the name exactly. A part without `=` has no name.
 *
 * @param header - The request's `cookie` header, or `undefined` when it has none.
 * @param name - The cookie's full name.
 * @returns What the header holds under the name, frozen.
 *
 * @example Reading the session cookie among others
 * ```typescript
 * readCookie('theme=dark; __Host-session=AQEC', '__Host-session') // { state: 'found', value: 'AQEC' }
 * readCookie('__Host-session=AQEC; __Host-session=AQED', '__Host-session') // { state: 'duplicate', value: '' }
 * readCookie('theme=dark', '__Host-session') // { state: 'none', value: '' }
 * ```
 */
export function readCookie(header: string | undefined, name: string): CookieReading {
  const found = (header ?? '')
    .split(';')
    .map(trimmed)
    .filter((part) => part.startsWith(`${name}=`))
    .map((part) => part.slice(name.length + 1))
  if (found.length !== 1) {
    return freeze({ state: found.length === 0 ? 'none' : 'duplicate', value: '' })
  }
  const value = found[0] as string
  return value.length <= COOKIE_LIMIT && VALUE.test(value) ? freeze({ state: 'found', value }) : freeze({ state: 'malformed', value: '' })
}

/**
 * Writes the attributes every cookie of the tier carries, in their fixed order. No line ever has `Domain` or `Expires`.
 *
 * @param shape - The cookie's `SameSite` and whether it is for plain http.
 * @param maxAge - The `Max-Age` in seconds.
 * @returns The attributes, each led by `; `.
 */
function attributes(shape: CookieShape, maxAge: number): string {
  return `; Path=/; Max-Age=${maxAge}; HttpOnly${shape.insecure ? '' : '; Secure'}; SameSite=${shape.sameSite === 'strict' ? 'Strict' : 'Lax'}`
}

/**
 * Writes the `Set-Cookie` line that stores a value: the name, the value, then `Path=/`, `Max-Age`, `HttpOnly`, `Secure` and `SameSite`, in that order.
 * `Max-Age` is the lifetime in whole seconds, rounded up and at least 1, so a browser drops the cookie when the server would refuse it.
 *
 * @param shape - The cookie's full name, its `SameSite` and whether it is for plain http.
 * @param value - The sealed value.
 * @param lifetimeMs - How long the cookie is good for, in milliseconds.
 * @returns The complete line.
 *
 * @example Writing a session cookie that is good for an hour
 * ```typescript
 * writeCookie({ name: '__Host-session', sameSite: 'lax', insecure: false }, 'AQEC', 3600000)
 * // '__Host-session=AQEC; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax'
 * ```
 */
export function writeCookie(shape: CookieShape, value: string, lifetimeMs: number): string {
  return `${shape.name}=${value}${attributes(shape, max(1, ceil(lifetimeMs / 1000)))}`
}

/**
 * Writes the `Set-Cookie` line that clears a cookie: the same name and attributes with an empty value and `Max-Age=0`.
 * A browser removes a cookie only when the clearing line matches the one that set it.
 *
 * @param shape - The cookie's full name, its `SameSite` and whether it is for plain http.
 * @returns The complete line.
 *
 * @example Clearing a session cookie
 * ```typescript
 * clearCookie({ name: '__Host-session', sameSite: 'lax', insecure: false })
 * // '__Host-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'
 * ```
 */
export function clearCookie(shape: CookieShape): string {
  return `${shape.name}=${attributes(shape, 0)}`
}

/**
 * Reads the name a `Set-Cookie` line sets: the text before its first `=`.
 *
 * @param line - A complete `Set-Cookie` line.
 * @returns The cookie's name, or the whole line when it has no `=`.
 *
 * @example Finding which cookie a line sets
 * ```typescript
 * cookieLineName('__Host-session=AQEC; Path=/; Max-Age=3600') // '__Host-session'
 * ```
 */
export function cookieLineName(line: string): string {
  return line.split('=', 1)[0] as string
}

/**
 * Tells whether a `Set-Cookie` line is one a browser keeps: at most 4096 bytes, the whole line counted.
 *
 * @param line - A complete `Set-Cookie` line.
 * @returns `true` for a line of 4096 bytes or fewer.
 *
 * @example Refusing a session whose roles do not fit
 * ```typescript
 * fitsCookie(`__Host-session=${'A'.repeat(5000)}; Path=/`) // false
 * ```
 */
export function fitsCookie(line: string): boolean {
  return createTextEncoder().encode(line).length <= COOKIE_LIMIT
}
