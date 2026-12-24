import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http'
import { isIP } from 'node:net'
import { create, entries, freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** How a forwarded request's body is framed upstream. */
export type Framing = 'length' | 'chunked' | 'none'

/** The key an upstream is sent, and the header it goes under. */
export interface ForwardKey {
  /** The lower-case header name. */
  readonly header: string
  /** The key, revealed. */
  readonly value: string
}

/** What the forwarder writes into the request it sends upstream. */
export interface RequestPlan {
  /** The request method, which decides whether a bodiless request carries `Content-Length: 0`. */
  readonly method: string
  /** The `Host` of the upstream: the origin's host and port as the URL parser writes them. */
  readonly host: string
  /** The client's address as the gateway's own kernel read it, written only when it is an IP address. */
  readonly client: string
  /** The header the key goes under and the key, or `null` for an upstream without one. */
  readonly key: ForwardKey | null
  /** How the body is framed. */
  readonly framing: Framing
  /** The body's declared length, for the `length` framing. */
  readonly length: number
}

/** An upstream's answer headers, translated for the kernel's response. */
export interface TranslatedHeaders {
  /** One string per header, names in lower case. */
  readonly headers: Readonly<Record<string, string>>
  /** Each non-empty `Set-Cookie` line, in the order received. */
  readonly cookies: readonly string[]
}

// note: The request headers of one hop (RFC 9110, 7.6.1, and the older proxy pair), which never pass a proxy.
const HOP_BY_HOP_REQUEST: readonly string[] = /*#__PURE__*/ freeze([
  'connection',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'proxy-authorization',
])

// note: The answer's headers of one hop, which never pass a proxy.
const HOP_BY_HOP_RESPONSE: readonly string[] = /*#__PURE__*/ freeze([
  'connection',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'proxy-authenticate',
])

// note: The client's own word about forwarding, replaced by one statement of the gateway's.
const FORWARDING: readonly string[] = /*#__PURE__*/ freeze([
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-port',
  'x-real-ip',
])

// note: What the forwarder writes itself, whatever the client sent.
const OWN: readonly string[] = /*#__PURE__*/ freeze(['host', 'content-length', 'expect'])

// note: The methods whose bodiless request carries no `Content-Length: 0`, since no body is expected of them.
const BODILESS_METHODS: readonly string[] = /*#__PURE__*/ freeze(['GET', 'HEAD', 'OPTIONS', 'TRACE', 'DELETE'])

// note: The answer headers HTTP allows once, of which equal repeats collapse and differing ones are refused.
const ONCE_ONLY: readonly string[] = /*#__PURE__*/ freeze([
  'content-length',
  'content-type',
  'location',
  'etag',
  'last-modified',
  'content-range',
])

/**
 * Reads the names a `Connection` header lists: its value split on commas, each token trimmed and lower-cased, empty ones ignored.
 *
 * @param value - The header's value, or its lines.
 * @returns The names it lists.
 *
 * @example Reading a list with odd spacing
 * ```typescript
 * connectionTokens('X-Note , ,Keep-Alive') // ['x-note', 'keep-alive']
 * ```
 */
export function connectionTokens(value: string | readonly string[] | undefined): string[] {
  const text = typeof value === 'string' ? value : (value ?? []).join(',')
  return text
    .split(',')
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token !== '')
}

/**
 * Translates a client's request headers into those sent upstream. In this order, so nothing the client sends can remove or change what the
 * forwarder writes: the hop-by-hop headers and every name the client's `Connection` lists are removed, then the client's word about
 * forwarding, then what the forwarder writes itself; then `Host`, one `X-Forwarded-For` entry, the key and the framing are written, with
 * `Expect: 100-continue` for a request with a body. Every other header passes as received.
 *
 * @param headers - The client's headers, as the kernel handed them to the step.
 * @param plan - What the forwarder writes.
 * @returns The headers of the upstream request, names in lower case.
 *
 * @example Forwarding a chunked upload with a key
 * ```typescript
 * requestHeaders(
 *   { host: 'api.example', 'transfer-encoding': 'chunked', 'x-forwarded-for': '198.51.100.1, 203.0.113.5', 'x-api-key': 'client-key' },
 *   { method: 'POST', host: 'run-state.railway.internal:8080', client: '203.0.113.5', key: { header: 'x-gateway-key', value: secret }, framing: 'chunked', length: 0 }
 * )
 * // => { 'x-api-key': 'client-key', host: 'run-state.railway.internal:8080', 'x-forwarded-for': '203.0.113.5',
 * //      'x-gateway-key': secret, 'transfer-encoding': 'chunked', expect: '100-continue' }
 * ```
 */
export function requestHeaders(headers: IncomingHttpHeaders, plan: RequestPlan): OutgoingHttpHeaders {
  const removed = [
    ...HOP_BY_HOP_REQUEST,
    ...connectionTokens(headers.connection),
    ...FORWARDING,
    ...OWN,
    ...(plan.key === null ? [] : [plan.key.header]),
  ]
  const sent = create(null) as OutgoingHttpHeaders
  for (const [name, value] of entries(headers)) {
    if (!removed.includes(name)) {
      sent[name] = value
    }
  }
  sent['host'] = plan.host
  if (isIP(plan.client) !== 0) {
    sent['x-forwarded-for'] = plan.client
  }
  if (plan.key !== null) {
    sent[plan.key.header] = plan.key.value
  }
  if (plan.framing === 'length') {
    sent['content-length'] = `${plan.length}`
  } else if (plan.framing === 'chunked') {
    sent['transfer-encoding'] = 'chunked'
  } else if (!BODILESS_METHODS.includes(plan.method)) {
    sent['content-length'] = '0'
  }
  if (plan.framing !== 'none') {
    sent['expect'] = '100-continue'
  }
  return sent
}

/**
 * Translates an upstream's answer headers into the kernel's response: the hop-by-hop headers and every name the upstream's `Connection`
 * lists are removed; each non-empty `Set-Cookie` line becomes one cookie, in order; a header HTTP allows once collapses to one value when its
 * repeats are equal and is refused when they differ; any other repeated header is joined with `, `.
 *
 * @param distinct - The answer's headers with every line kept, as `headersDistinct` of Node's response gives them.
 * @returns The translated headers, or `null` when a header allowed once came with differing values.
 *
 * @example Collapsing an equal repeat and keeping each cookie
 * ```typescript
 * responseHeaders({ location: ['/a', '/a'], 'set-cookie': ['a=1; Path=/', '', 'a=2; Path=/v1'], connection: ['close'] })
 * // => { headers: { location: '/a' }, cookies: ['a=1; Path=/', 'a=2; Path=/v1'] }
 * ```
 */
export function responseHeaders(distinct: Readonly<Record<string, readonly string[]>>): TranslatedHeaders | null {
  const removed = [...HOP_BY_HOP_RESPONSE, ...connectionTokens(distinct['connection']), 'set-cookie']
  const headers = create(null) as Record<string, string>
  for (const [name, values] of entries(distinct)) {
    if (removed.includes(name)) {
      continue
    }
    if (!ONCE_ONLY.includes(name)) {
      headers[name] = values.join(', ')
    } else if (values.every((value) => value === values[0])) {
      headers[name] = values[0] as string
    } else {
      return null
    }
  }
  return freeze({ headers: freeze(headers), cookies: freeze((distinct['set-cookie'] ?? []).filter((cookie) => cookie !== '')) })
}
