import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** Tells whether an origin a browser sent is one an entry of a cors step's origins grants. */
export type OriginGrant = (origin: string) => boolean

// note: The scheme of a pattern and the part of its first label written before the `*`.
const PATTERN_HEAD = /^https?:\/\/[a-z0-9-]*$/

// note: The part of a pattern's first label written after the `*`, then the end of that label: a dot, the port's colon or the end of the text.
const PATTERN_TAIL = /^[a-z0-9-]*(?:[.:]|$)/

// note: What the `*` of a pattern stands for in an origin: one or more characters of a label, never a dot.
const WILDCARD = /^[a-z0-9-]+$/

// note: A label the `*` is replaced with to ask the URL parser whether the rest of a pattern is written as a browser serialises an origin.
const PROBE = 'a'

/**
 * Reports whether a value is an origin as a browser serialises it in the `Origin` header: a scheme, a host and a port that is not the scheme's own.
 *
 * @param entry - The value offered as an origin.
 * @returns `true` for a string that parses as a URL whose origin is the string itself.
 *
 * @example Telling an origin from a URL and from the opaque origin
 * ```typescript
 * isSerialisedOrigin('https://site.example') // true
 * isSerialisedOrigin('https://site.example/') // false
 * isSerialisedOrigin('null') // false
 * ```
 */
export function isSerialisedOrigin(entry: unknown): boolean {
  try {
    return createURL(entry as string).origin === entry
  } catch {
    // why: the parser's error quotes its input, and all that matters here is that the entry is no origin
    return false
  }
}

/**
 * Reads an origin pattern: an `http` or `https` origin, written as a browser serialises one, whose host holds exactly one `*` inside its
 * first label. The `*` stands for one or more letters, digits or hyphens, never a dot, so it never reaches past that label; the scheme, the
 * rest of the host and the port are compared exactly. This is the one statement of the grammar: a cors step's origins and the environment
 * entry's reader of them both run it.
 *
 * @param entry - The value offered as a pattern.
 * @returns A test of an origin against the pattern, or `undefined` for a value that is no pattern: no `*`, more than one, one outside the first label of the host, or a text that is no origin with its `*` filled in.
 *
 * @example Granting every preview of a site, and only those
 * ```typescript
 * const preview = parseOriginPattern('https://docs-*-team.host.example')
 * preview?.('https://docs-4f2a9-team.host.example') // => true
 * preview?.('https://docs-4f2a9-team.host.example.attacker.example') // => false
 * preview?.('https://docs-a.b-team.host.example') // => false
 * parseOriginPattern('https://docs.*.host.example') // => undefined
 * ```
 */
export function parseOriginPattern(entry: unknown): OriginGrant | undefined {
  if (typeof entry !== 'string') return undefined
  const [head, tail, ...more] = entry.split('*')
  if (tail === undefined || more.length > 0 || !PATTERN_HEAD.test(head as string) || !PATTERN_TAIL.test(tail)) return undefined
  if (!isSerialisedOrigin(`${head}${PROBE}${tail}`)) return undefined
  const prefix = head as string
  return (origin) =>
    origin.length > prefix.length + tail.length &&
    origin.startsWith(prefix) &&
    origin.endsWith(tail) &&
    WILDCARD.test(origin.slice(prefix.length, origin.length - tail.length))
}
