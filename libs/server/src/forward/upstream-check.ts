import type { Secret } from '../environment/readers'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isSafeInteger, POSITIVE_INFINITY } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { parseServiceUrl } from '../environment/readers'
import { isToken } from '../identity/principal'
import { LONGEST_TIMER_MS } from '../service/clock'
import { isIntegerBetween, unknownOptionProblems } from '../service/option-checks'

/** One origin a forward step sends requests to, and the bounds of the requests it sends. A member that is none of these is refused. */
export interface Upstream {
  /** Where every request goes: an `http:` or `https:` origin and nothing else. Plain `http` only to a loopback host or a host `plainHttpHosts` admits. */
  readonly origin: string
  /** The upstream's name in the request event: 1 to 32 characters of `a-z`, `0-9` and `-`, starting with a letter. */
  readonly name: string
  /** The hosts plain `http` may reach besides loopback: lower-case DNS names, each admitting itself, or with one leading `.` admitting every name below it. At most 16; none when omitted. */
  readonly plainHttpHosts?: readonly string[]
  /** A key sent to the upstream on every request, under `keyHeader`: 32 to 512 visible ASCII characters, revealed once, when the step is built. */
  readonly key?: Secret
  /** The lower-case header the key is sent under; required with `key` and refused without it. It cannot name a header the forwarder writes or the caller's own credential. */
  readonly keyHeader?: string
  /** The bound on every wait on the upstream that is not a wait on the client, in milliseconds; past it the client gets 504. 60000 when omitted. */
  readonly answerTimeoutMs?: number
  /** The ceiling on receiving the client's whole request, sent to the listener as a route's is; the service's when omitted. */
  readonly requestTimeoutMs?: number
  /** The bound on a silence of the client while its body is read, sent to the listener as a route's is; the service's when omitted. */
  readonly readIdleTimeoutMs?: number
  /** The bound on a silence of the upstream's answer body, sent to the listener as a route's is; the service's when omitted. */
  readonly streamIdleTimeoutMs?: number
  /** The cap on the request body forwarded, in bytes, or `Infinity`; past it the client gets 413. 1048576 when omitted. */
  readonly maxBodyBytes?: number
  /** How long a connection to the upstream may wait in the pool for the next request, in milliseconds, from 0 to 60000; 0, which pools nothing, when omitted. */
  readonly idleCloseMs?: number
}

/** What is wrong with one member of an upstream: a fixed code and the member it is about. */
export interface UpstreamIssue {
  /** The code, one of fifteen. */
  readonly code: string
  /** The member, as `plainHttpHosts[2]` for one entry of a list; `upstream` for a value that is no object. */
  readonly path: string
  /** The sentence a construction error carries for it; it holds nothing that was given. */
  readonly line: string
}

// note: Every member an upstream may have, in the order its issues are reported.
const MEMBERS: readonly string[] = /*#__PURE__*/ freeze([
  'origin',
  'name',
  'plainHttpHosts',
  'key',
  'keyHeader',
  'answerTimeoutMs',
  'requestTimeoutMs',
  'readIdleTimeoutMs',
  'streamIdleTimeoutMs',
  'maxBodyBytes',
  'idleCloseMs',
])

// note: The bounds of an upstream's members.
const NAME = /^[a-z][a-z0-9-]{0,31}$/
const MOST_PLAIN_HTTP_HOSTS = 16
const SHORTEST_KEY = 32
const LONGEST_KEY = 512
const LONGEST_IDLE_CLOSE_MS = 60000

// note: A field name as RFC 9110 writes a token, in lower case, of at most 64 characters.
const KEY_HEADER = /^[a-z0-9!#$%&'*+.^_`|~-]{1,64}$/

// note: The headers a key may not be sent under: what the forwarder writes or removes itself, the client's word about forwarding, and the caller's own credentials.
const REFUSED_KEY_HEADERS: readonly string[] = /*#__PURE__*/ freeze([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'upgrade',
  'expect',
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-port',
  'x-real-ip',
  'proxy-authorization',
  'authorization',
  'cookie',
])

// note: The characters of one label of a DNS name, 1 to 63 of them: letters, digits and hyphens.
const LABEL = /^[a-z0-9-]{1,63}$/

// note: A label of digits alone, which a last label may not be, so that an IPv4 address is never a name.
const DIGITS = /^[0-9]+$/

// note: The longest DNS name, in characters.
const LONGEST_NAME = 253

/**
 * Reports whether a text is a lower-case DNS name: labels of `a-z`, `0-9` and `-`, 1 to 63 characters each, none starting or ending with `-`,
 * 253 characters in all, the last label not all digits, and no trailing dot. No port, no `*`, no IP literal can pass.
 *
 * @param value - The text to judge.
 * @returns `true` for such a name.
 *
 * @example Telling a host name from an address and a pattern
 * ```typescript
 * isHostName('run-state.railway.internal') // true
 * isHostName('10.0.0.1') // false
 * isHostName('*.example') // false
 * ```
 */
export function isHostName(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > LONGEST_NAME) {
    return false
  }
  const labels = value.split('.')
  return (
    labels.every((label) => LABEL.test(label) && !label.startsWith('-') && !label.endsWith('-')) &&
    !DIGITS.test(labels[labels.length - 1] as string)
  )
}

/**
 * Reports whether a list of plain-http hosts admits a host: an entry with a leading dot admits every host that ends with it and has at least
 * one label before it, and an entry without one admits that host alone.
 *
 * @param entries - The upstream's `plainHttpHosts`, already judged.
 * @param host - The host of the origin as the URL parser writes it, without the port.
 * @returns `true` when an entry admits the host.
 *
 * @example Admitting the names under a private domain
 * ```typescript
 * admitsPlainHttp(['.railway.internal'], 'run-state.railway.internal') // true
 * admitsPlainHttp(['.railway.internal'], 'railway.internal') // false
 * ```
 */
export function admitsPlainHttp(entries: readonly string[], host: string): boolean {
  return entries.some((entry) => (entry.startsWith('.') ? host.endsWith(entry) && host.length > entry.length : host === entry))
}

/**
 * Builds one issue.
 *
 * @param code - The code a consumer matches on.
 * @param path - The member it is about.
 * @param line - The sentence a construction error carries.
 * @returns The issue, frozen.
 */
function issue(code: string, path: string, line: string): UpstreamIssue {
  return freeze({ code, path, line })
}

/**
 * Judges `origin`, its scheme rule judged only when nothing else is wrong with it or with the list of plain-http hosts.
 *
 * @param origin - The member as given.
 * @param plainHosts - The plain-http hosts when they are sound, else `null`.
 * @returns The issue of the origin, or none.
 */
function originIssues(origin: unknown, plainHosts: readonly string[] | null): UpstreamIssue[] {
  const url = typeof origin === 'string' ? parseServiceUrl(origin, true) : undefined
  if (url === undefined || url.href !== `${url.origin}/` || url.origin.includes('*')) {
    return [issue('origin-invalid', 'origin', '"origin" must be an http or https origin with no credentials, path, query or fragment.')]
  }
  // how: without the switch the scheme rule admits https and loopback http alone
  if (plainHosts === null || parseServiceUrl(origin as string, false) !== undefined || admitsPlainHttp(plainHosts, url.hostname)) {
    return []
  }
  return [issue('origin-plain-http', 'origin', '"origin" may use http only on a loopback host or a host "plainHttpHosts" admits.')]
}

/**
 * Judges `plainHttpHosts`: the list, then each entry by its position.
 *
 * @param hosts - The member as given.
 * @returns The issues of the list, in order.
 */
function plainHostIssues(hosts: unknown): UpstreamIssue[] {
  if (hosts === undefined) {
    return []
  }
  if (!isArray(hosts) || hosts.length > MOST_PLAIN_HTTP_HOSTS) {
    return [
      issue('plain-http-hosts-invalid', 'plainHttpHosts', `"plainHttpHosts" must be an array of at most ${MOST_PLAIN_HTTP_HOSTS} hosts.`),
    ]
  }
  return hosts.flatMap((entry: unknown, index) =>
    isHostName(typeof entry === 'string' && entry.startsWith('.') ? entry.slice(1) : entry)
      ? []
      : [
          issue(
            'plain-http-host-invalid',
            `plainHttpHosts[${index}]`,
            `"plainHttpHosts[${index}]" must be a lower-case host name, or one with a leading dot, with no port.`
          ),
        ]
  )
}

/**
 * Reveals a key once and judges it.
 *
 * @param key - The member as given.
 * @returns `true` when it reveals 32 to 512 visible ASCII characters.
 */
function isKey(key: unknown): boolean {
  try {
    const text: unknown = (key as Secret).reveal()
    return isToken(text, LONGEST_KEY) && text.length >= SHORTEST_KEY
  } catch {
    // why: a value that is no secret reveals nothing, and what it threw is not the caller's to read
    return false
  }
}

/**
 * Judges `key` and `keyHeader` together: each is required with the other.
 *
 * @param key - The key as given.
 * @param keyHeader - The header as given.
 * @returns The issues of the pair, in order.
 */
function keyIssues(key: unknown, keyHeader: unknown): UpstreamIssue[] {
  const keyProblem =
    key !== undefined && !isKey(key)
      ? [issue('key-invalid', 'key', `"key" must be a secret of ${SHORTEST_KEY} to ${LONGEST_KEY} visible ASCII characters.`)]
      : []
  const headerSound =
    keyHeader === undefined
      ? key === undefined
      : key !== undefined && typeof keyHeader === 'string' && KEY_HEADER.test(keyHeader) && !REFUSED_KEY_HEADERS.includes(keyHeader)
  return [
    ...keyProblem,
    ...(headerSound
      ? []
      : [
          issue(
            'key-header-invalid',
            'keyHeader',
            '"keyHeader" must be given with "key" and only with it: a lower-case header name the forwarder does not write, and no credential of the caller.'
          ),
        ]),
  ]
}

/**
 * Judges one member that is a whole number of milliseconds inside a range, when it is given.
 *
 * @param value - The member as given.
 * @param member - Its name.
 * @param code - The code of its issue.
 * @param lowest - The smallest value accepted.
 * @param highest - The largest value accepted.
 * @returns The issue, or none.
 */
function rangeIssues(value: unknown, member: string, code: string, lowest: number, highest: number): UpstreamIssue[] {
  return value === undefined || isIntegerBetween(value, lowest, highest)
    ? []
    : [issue(code, member, `"${member}" must be an integer between ${lowest} and ${highest}.`)]
}

/**
 * Lists what is wrong with an upstream, in the order of its members and with the members it does not have last. A value that is no object
 * has the one issue `upstream-not-object`. No line holds a value that was given: neither the key, nor a host entry, nor the key header, nor
 * an unknown member's value.
 *
 * @param value - The upstream as given, which no compiler need have seen.
 * @returns The issues, frozen; none for a sound upstream.
 *
 * @example Judging an upstream on the private network
 * ```typescript
 * upstreamIssues({ origin: 'http://run-state.railway.internal:8080', name: 'runs', plainHttpHosts: ['.railway.internal'] }) // []
 * upstreamIssues({ origin: 'http://run-state.example', name: 'runs' }).map((found) => found.code) // ['origin-plain-http']
 * ```
 */
export function upstreamIssues(value: unknown): readonly UpstreamIssue[] {
  if (typeof value !== 'object' || value === null || isArray(value)) {
    return freeze([issue('upstream-not-object', 'upstream', '"upstream" must be an object.')])
  }
  const given = value as Record<string, unknown>
  const hostIssues = plainHostIssues(given['plainHttpHosts'])
  const plainHosts = hostIssues.length === 0 ? ((given['plainHttpHosts'] ?? []) as readonly string[]) : null
  const maxBodyBytes = given['maxBodyBytes']
  return freeze([
    ...originIssues(given['origin'], plainHosts),
    ...(typeof given['name'] === 'string' && NAME.test(given['name'])
      ? []
      : [issue('name-invalid', 'name', '"name" must be 1 to 32 characters of a-z, 0-9 and "-", starting with a letter.')]),
    ...hostIssues,
    ...keyIssues(given['key'], given['keyHeader']),
    ...rangeIssues(given['answerTimeoutMs'], 'answerTimeoutMs', 'answer-timeout-invalid', 1, LONGEST_TIMER_MS),
    ...rangeIssues(given['requestTimeoutMs'], 'requestTimeoutMs', 'request-timeout-invalid', 1, LONGEST_TIMER_MS),
    ...rangeIssues(given['readIdleTimeoutMs'], 'readIdleTimeoutMs', 'read-idle-timeout-invalid', 1, LONGEST_TIMER_MS),
    ...rangeIssues(given['streamIdleTimeoutMs'], 'streamIdleTimeoutMs', 'stream-idle-timeout-invalid', 1, LONGEST_TIMER_MS),
    ...(maxBodyBytes === undefined || maxBodyBytes === POSITIVE_INFINITY || (isSafeInteger(maxBodyBytes) && (maxBodyBytes as number) >= 0)
      ? []
      : [issue('max-body-bytes-invalid', 'maxBodyBytes', '"maxBodyBytes" must be a non-negative safe integer or Infinity.')]),
    ...rangeIssues(given['idleCloseMs'], 'idleCloseMs', 'idle-close-invalid', 0, LONGEST_IDLE_CLOSE_MS),
    ...unknownOptionProblems(given, MEMBERS).map((line) => issue('unknown-field', 'upstream', line)),
  ])
}
