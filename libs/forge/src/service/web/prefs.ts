import type { Route, ServiceRequest } from '@hyperfrontend/server'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError, route } from '@hyperfrontend/server'

/** Which scheme a reader sees: the system's, or the one they chose. */
export type Look = 'auto' | 'light' | 'dark'

/** How a reader stands to a repository: to understand it, to find and read its code, or to follow what is happening. */
export type Stance = 'read' | 'inspect' | 'trace'

/** What a reader chose, as their browser keeps it. */
export interface Preferences {
  /** The scheme. */
  readonly look: Look
  /** The stance. */
  readonly stance: Stance
}

/** The schemes, in the order the switch goes through them. */
export const LOOKS: readonly Look[] = /*#__PURE__*/ freeze(['auto', 'light', 'dark'])

/** The stances, in the order their switch shows them. */
export const STANCES: readonly Stance[] = /*#__PURE__*/ freeze(['read', 'inspect', 'trace'])

/** The longest address a preference returns to, and the longest a page writes into one of its own links. */
export const ADDRESS_MOST_BYTES = 2048

// note: How long a browser keeps a preference: a year.
const KEPT_SECONDS = 31536000

/**
 * Reads one cookie of a request.
 *
 * @param header - The `Cookie` header, or nothing.
 * @param name - Which cookie to read.
 * @returns Its value, or the empty text when the request holds none.
 */
function cookieOf(header: string | undefined, name: string): string {
  for (const pair of (header ?? '').split(';')) {
    const equals = pair.indexOf('=')
    if (equals !== -1 && pair.slice(0, equals).trim() === name) return pair.slice(equals + 1).trim()
  }
  return ''
}

/**
 * Reads what a reader chose: the scheme from its cookie, and the stance from the address (`?as=`) or else its cookie. Anything that is
 * not one of the choices reads as the default, automatic and Read.
 *
 * @param request - A page's request.
 * @returns The scheme and the stance the page is written in.
 *
 * @example A link that carries its stance
 * ```typescript
 * preferencesOf(request) // GET /acme/widgets?as=inspect => { look: 'auto', stance: 'inspect' }
 * ```
 */
export function preferencesOf(request: ServiceRequest): Preferences {
  const look = cookieOf(request.headers.cookie, 'forge-look') as Look
  const stance = (request.query.get('as') ?? cookieOf(request.headers.cookie, 'forge-stance')) as Stance
  return freeze({ look: LOOKS.includes(look) ? look : 'auto', stance: STANCES.includes(stance) ? stance : 'read' })
}

/**
 * Tells whether an address is a path of this instance a page may send a reader back to: it starts with one slash, holds no backslash and
 * nothing but the visible characters of ASCII, as a request's own address does, and is no longer than a page writes. A header cannot
 * carry a character above them, so one that held any would fail when it is sent and never when it is judged.
 *
 * @param address - What a request gave.
 * @returns `true` for such a path.
 *
 * @example An address of another origin
 * ```typescript
 * isLocalAddress('//elsewhere.example/') // => false
 * ```
 */
export function isLocalAddress(address: string): boolean {
  if (address.length > ADDRESS_MOST_BYTES || !address.startsWith('/') || address.startsWith('//') || address.includes('\\')) return false
  for (let index = 0; index < address.length; index++) {
    const code = address.charCodeAt(index)
    if (code < 0x21 || code > 0x7e) return false
  }
  return true
}

/**
 * Writes the address that sets a preference and returns to a page, which is what the switches are for a reader without script.
 *
 * @param name - `look` or `stance`.
 * @param value - The choice.
 * @param back - The page to return to: its path and query. One too long to carry returns to the home page.
 * @returns The address, not yet escaped for an attribute.
 *
 * @example The link to the dark scheme on a repository's page
 * ```typescript
 * preferAddress('look', 'dark', '/acme/widgets') // => '/-/prefer?look=dark&back=%2Facme%2Fwidgets'
 * ```
 */
export function preferAddress(name: 'look' | 'stance', value: Look | Stance, back: string): string {
  return `/-/prefer?${name}=${value}&back=${encodeURIComponent(isLocalAddress(back) ? back : '/')}`
}

/**
 * Builds the route that keeps a preference: `GET /-/prefer?look=…` or `?stance=…`, with `back`, answers a cookie of a year for this
 * origin and a redirect to the page it came from. The cookie holds one word and no identity, so the route asks for none.
 *
 * @param secure - Whether the instance is served over `https:`, which marks the cookie `Secure`.
 * @returns The handler that sets the cookie and sends the reader back.
 *
 * @example In the instance's router
 * ```typescript
 * router({ 'web.prefer': preferRoute(origin.startsWith('https:')) })
 * ```
 */
export function preferRoute(secure: boolean): Route {
  return route('GET', '/-/prefer', (request) => {
    const look = request.query.get('look')
    const stance = request.query.get('stance')
    const back = request.query.get('back') ?? '/'
    const chosen =
      look !== null && LOOKS.includes(look as Look)
        ? `forge-look=${look}`
        : stance !== null && STANCES.includes(stance as Stance)
          ? `forge-stance=${stance}`
          : null
    if (chosen === null || !isLocalAddress(back)) throw httpError(400, 'invalid-preference')
    return {
      status: 303,
      headers: {
        Location: back,
        'Set-Cookie': `${chosen}; Path=/; Max-Age=${KEPT_SECONDS}; SameSite=Lax${secure ? '; Secure' : ''}`,
        'Cache-Control': 'no-store',
      },
      body: null,
    }
  })
}
