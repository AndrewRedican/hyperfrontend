import type { Reader } from '../environment/readers'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

// note: The hosts that never leave the machine, as a parsed URL spells them; plain http to one of them crosses no network.
const LOOPBACK_HOSTS: readonly string[] = freeze(['localhost', '127.0.0.1', '[::1]'])

// note: Visible ASCII, the class every string of a principal belongs to; an issuer becomes one.
const VISIBLE = /^[!-~]+$/

// note: The most characters an issuer may have, which is the bound of a principal's issuer.
const LONGEST_ISSUER = 255

/**
 * Tells whether a parsed URL points at this machine: its host is `localhost`, `127.0.0.1` or `[::1]`.
 *
 * @param url - The parsed URL.
 * @returns `true` for one of the three loopback spellings.
 *
 * @example Telling a development provider from a deployed one
 * ```typescript
 * isLoopback(new URL('http://127.0.0.1:9000/jwks')) // true
 * isLoopback(new URL('http://issuer.example/jwks')) // false
 * ```
 */
export function isLoopback(url: URL): boolean {
  return LOOPBACK_HOSTS.includes(url.hostname)
}

/**
 * Parses a text as an address the tier may call or send a browser to: `https`, or `http` on a loopback host, with no credentials and no fragment.
 * It is the rule for a key set's address, a redirect address and every endpoint a discovery document names.
 *
 * @param value - The value offered as a URL, which no compiler need have seen.
 * @returns The parsed URL, or `null` for a value that is no string, does not parse or is refused.
 *
 * @example Reading the address of a key set
 * ```typescript
 * parseProviderUrl('https://issuer.example/jwks?v=2')?.href // 'https://issuer.example/jwks?v=2'
 * parseProviderUrl('http://issuer.example/jwks') // null
 * parseProviderUrl('https://user:pass@issuer.example/jwks') // null
 * parseProviderUrl('https://issuer.example/jwks#keys') // null
 * ```
 */
export function parseProviderUrl(value: unknown): URL | null {
  if (typeof value !== 'string' || value.includes('#')) {
    return null
  }
  let url: URL
  try {
    url = createURL(value)
  } catch {
    // why: the parser's error quotes its input, and all that matters here is that the text is no URL
    return null
  }
  const schemeAccepted = url.protocol === 'https:' || (url.protocol === 'http:' && isLoopback(url))
  return schemeAccepted && url.username === '' && url.password === '' ? url : null
}

/**
 * Tells whether a text is an issuer as its tokens spell it: 1 to 255 visible ASCII characters with no `?` and no `#`,
 * that parse as an `https` URL, or `http` on a loopback host, without credentials, and that already are the parser's own spelling, give or take one trailing slash.
 * An issuer is compared as written and never normalised, so a spelling the parser would change, such as an upper-case host, a default port,
 * a dot segment or surrounding whitespace, could never equal what a provider writes into `iss`.
 *
 * @param value - The value offered as an issuer, which no compiler need have seen.
 * @returns `true` for a text that is kept as given.
 *
 * @example Accepting a bare origin and the same with a slash
 * ```typescript
 * isIssuer('https://accounts.google.com') // true
 * isIssuer('https://tenant.example/') // true
 * isIssuer('https://Accounts.Google.com') // false
 * isIssuer('https://issuer.example:443') // false
 * ```
 */
export function isIssuer(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > LONGEST_ISSUER || !VISIBLE.test(value) || value.includes('?')) {
    return false
  }
  const href = parseProviderUrl(value)?.href
  return href === value || href === `${value}/`
}

/**
 * Reads an issuer from one environment variable and returns the text unchanged.
 * The environment entry's `asUrl()` returns the parser's spelling, which adds a slash to a bare origin, and that text never equals the `iss` of the provider's tokens.
 *
 * @returns A frozen reader that yields the issuer as written, or `undefined` for a text that is no issuer.
 *
 * @example Declaring a provider's issuer
 * ```typescript
 * import { asUrl, defineEnvironment, required } from '@hyperfrontend/server/environment'
 * import { asIssuer } from '@hyperfrontend/server/identity'
 *
 * const environment = defineEnvironment({ oidc: { OIDC_ISSUER: required(asIssuer()), OIDC_JWKS: required(asUrl()) } })
 * const { oidc } = environment.load({ OIDC_ISSUER: 'https://accounts.google.com', OIDC_JWKS: 'https://www.googleapis.com/oauth2/v3/certs' })
 * oidc.OIDC_ISSUER // 'https://accounts.google.com', where asUrl() would have given 'https://accounts.google.com/'
 * ```
 */
export function asIssuer(): Reader<string> {
  return freeze({
    expected: 'an issuer: an https URL, or http on a loopback host, without credentials, query or fragment, spelled as its tokens spell it',
    secret: false,
    read: (raw: string) => (isIssuer(raw) ? raw : undefined),
  })
}
