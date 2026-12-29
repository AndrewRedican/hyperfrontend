import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** An address range in canonical form: its family, its bytes with every bit past the prefix cleared, and the prefix length. */
export interface AddressRange {
  /** 4 for IPv4, 6 for IPv6. */
  readonly family: 4 | 6
  /** The network's bytes: 4 for IPv4, 16 for IPv6, every bit past `prefix` zero. */
  readonly bytes: readonly number[]
  /** How many leading bits name the network: 0 to 32 for IPv4, 0 to 128 for IPv6. */
  readonly prefix: number
  /** The range as text, `203.0.113.0/24` or `2001:db8::/32`: lowercase, IPv6 zeros compressed, always with its prefix. */
  readonly text: string
}

// note: One octet of an IPv4 address: a decimal number without leading zeros, which some parsers read as octal.
const OCTET = /^(?:0|[1-9][0-9]{0,2})$/

// note: One group of an IPv6 address: one to four hexadecimal digits.
const GROUP = /^[0-9a-fA-F]{1,4}$/

// note: A prefix length: digits without a leading zero.
const PREFIX = /^(?:0|[1-9][0-9]{0,2})$/

/**
 * Reads the bytes of an IPv4 address.
 *
 * @param text - The dotted address.
 * @returns Its four bytes, or `null` when it is no IPv4 address.
 */
function ipv4Bytes(text: string): number[] | null {
  const parts = text.split('.')
  if (parts.length !== 4 || !parts.every((part) => OCTET.test(part))) {
    return null
  }
  const octets = parts.map(Number)
  return octets.every((octet) => octet <= 255) ? octets : null
}

/**
 * Reads the groups of one side of an IPv6 `::`, where the last group may be an embedded IPv4 address.
 *
 * @param side - The groups, joined by `:`; empty for none.
 * @param last - Whether this side ends the address, where an IPv4 tail is allowed.
 * @returns The side's bytes, or `null` when a group is malformed.
 */
function sideBytes(side: string, last: boolean): number[] | null {
  if (side === '') {
    return []
  }
  const groups = side.split(':')
  // how: a split always yields at least one part
  const tail = groups[groups.length - 1] as string
  const embedded = last && tail.includes('.') ? ipv4Bytes(tail) : null
  const hex = embedded === null ? groups : groups.slice(0, -1)
  if ((last && tail.includes('.') && embedded === null) || !hex.every((group) => GROUP.test(group))) {
    return null
  }
  return [...hex.flatMap((group) => [parseInt(group, 16) >> 8, parseInt(group, 16) & 255]), ...(embedded ?? [])]
}

/**
 * Reads the bytes of an IPv6 address.
 *
 * @param text - The address, with at most one `::` and optionally an IPv4 tail.
 * @returns Its sixteen bytes, or `null` when it is no IPv6 address.
 */
function ipv6Bytes(text: string): number[] | null {
  const halves = text.split('::')
  if (halves.length > 2) {
    return null
  }
  const head = sideBytes(halves[0] as string, halves.length === 1)
  const tail = halves.length === 2 ? sideBytes(halves[1] as string, true) : []
  if (head === null || tail === null) {
    return null
  }
  const missing = 16 - head.length - tail.length
  // why: a `::` stands for at least one group of zeros, and without one the address must be whole
  if ((halves.length === 2 && missing < 2) || (halves.length === 1 && missing !== 0)) {
    return null
  }
  return [...head, ...from({ length: missing }, () => 0), ...tail]
}

/**
 * Writes bytes as an address: dotted for IPv4, and for IPv6 lowercase hexadecimal groups with the longest run of two or more zero groups
 * compressed to `::`, the leftmost on a tie.
 *
 * @param bytes - Four or sixteen bytes.
 * @returns The address as text.
 */
function bytesText(bytes: readonly number[]): string {
  if (bytes.length === 4) {
    return bytes.join('.')
  }
  const groups = from({ length: 8 }, (_, index) => ((bytes[index * 2] as number) << 8) | (bytes[index * 2 + 1] as number))
  let best = { start: -1, length: 0 }
  let run = { start: -1, length: 0 }
  groups.forEach((group, index) => {
    run = group === 0 ? { start: run.start === -1 ? index : run.start, length: run.length + 1 } : { start: -1, length: 0 }
    if (run.length > best.length) {
      best = run
    }
  })
  const hex = groups.map((group) => group.toString(16))
  if (best.length < 2) {
    return hex.join(':')
  }
  return `${hex.slice(0, best.start).join(':')}::${hex.slice(best.start + best.length).join(':')}`
}

/**
 * Clears every bit past a prefix.
 *
 * @param bytes - The address's bytes.
 * @param prefix - How many leading bits to keep.
 * @returns The network's bytes.
 */
function masked(bytes: readonly number[], prefix: number): number[] {
  return bytes.map((byte, index) => {
    const kept = prefix - index * 8
    return kept >= 8 ? byte : kept <= 0 ? 0 : byte & (0xff << (8 - kept)) & 0xff
  })
}

/**
 * Builds a canonical range from bytes and a prefix.
 *
 * @param bytes - Four or sixteen bytes.
 * @param prefix - The prefix length, in range for the family.
 * @returns The frozen range.
 */
function rangeOf(bytes: readonly number[], prefix: number): AddressRange {
  const network = masked(bytes, prefix)
  return freeze({
    family: bytes.length === 4 ? 4 : 6,
    bytes: freeze(network),
    prefix,
    text: `${bytesText(network)}/${prefix}`,
  })
}

/**
 * Reads an address's bytes, taking an IPv4 address written in IPv6 form (`::ffff:203.0.113.7`) as the IPv4 address it is.
 *
 * @param text - The address as a socket or a forwarded header gives it.
 * @returns Four or sixteen bytes, or `null` when the text is no address.
 */
function addressBytes(text: string): number[] | null {
  if (text.length === 0 || text.length > 64) {
    return null
  }
  const bytes = text.includes(':') ? ipv6Bytes(text) : ipv4Bytes(text)
  // why: Node reports an IPv4 client of a dual-stack socket in this mapped form, and it must meet the same entries as the plain one
  const mapped =
    bytes !== null && bytes.length === 16 && bytes.slice(0, 10).every((byte) => byte === 0) && bytes[10] === 255 && bytes[11] === 255
  return mapped ? bytes.slice(12) : bytes
}

/**
 * Reads an address range: an address with a prefix length (`203.0.113.0/24`, `2001:db8::/32`) or a bare address, which is the one address.
 * Bits past the prefix are cleared, so `203.0.113.7/24` is `203.0.113.0/24`.
 *
 * @param text - The range as written.
 * @returns The canonical range, or `null` when the text is no range.
 *
 * @example Reading ranges
 * ```typescript
 * parseRange('203.0.113.7/24')?.text // => '203.0.113.0/24'
 * parseRange('2001:DB8:0:0:1::')?.text // => '2001:db8:0:0:1::/128'
 * parseRange('::ffff:203.0.113.7')?.text // => '203.0.113.7/32'
 * parseRange('203.0.113.7/33') // => null
 * ```
 */
export function parseRange(text: string): AddressRange | null {
  const [address = '', prefixText, ...more] = text.split('/')
  const bytes = addressBytes(address)
  if (bytes === null || more.length > 0) {
    return null
  }
  const most = bytes.length * 8
  if (prefixText === undefined) {
    return rangeOf(bytes, most)
  }
  const prefix = PREFIX.test(prefixText) ? Number(prefixText) : -1
  return prefix >= 0 && prefix <= most ? rangeOf(bytes, prefix) : null
}

/**
 * Names the range an address is excluded and counted by: an IPv4 address alone, an IPv6 address by its first 64 bits, since the rest of
 * one is free to whoever holds the prefix.
 *
 * @param address - The client's address as the listener read it.
 * @returns The range, or `null` when the text is no address.
 *
 * @example Two addresses of one IPv6 network share a range
 * ```typescript
 * subjectRange('2001:db8:1:2:aaaa::1')?.text // => '2001:db8:1:2::/64'
 * subjectRange('2001:db8:1:2::9')?.text // => '2001:db8:1:2::/64'
 * subjectRange('203.0.113.7')?.text // => '203.0.113.7/32'
 * ```
 */
export function subjectRange(address: string): AddressRange | null {
  const bytes = addressBytes(address)
  return bytes === null ? null : rangeOf(bytes, bytes.length === 4 ? 32 : 64)
}

/**
 * Names what a request is counted against by a rate limit: an IPv4 address as it is, an IPv6 address by its first 64 bits, and
 * `unknown` for text that is no address, so every malformed or missing address shares one count rather than escaping all of them.
 *
 * @param address - The client's address as the listener read it, empty where the socket reports none.
 * @returns The key of the count.
 *
 * @example Two addresses of one IPv6 network share a count
 * ```typescript
 * addressKey('2001:db8:1:2:aaaa::1') // => '2001:db8:1:2::/64'
 * addressKey('203.0.113.7') // => '203.0.113.7/32'
 * addressKey('') // => 'unknown'
 * ```
 */
export function addressKey(address: string): string {
  return subjectRange(address)?.text ?? 'unknown'
}

/**
 * Tells whether a range holds an address. A range never holds an address of the other family.
 *
 * @param range - The network an address may fall in, as `parseRange` reads it.
 * @param address - The address's text.
 * @returns `true` when the address parses and falls inside the range.
 *
 * @example Testing membership
 * ```typescript
 * const network = parseRange('203.0.113.0/24')
 * network !== null && rangeHolds(network, '203.0.113.99') // => true
 * network !== null && rangeHolds(network, '198.51.100.1') // => false
 * ```
 */
export function rangeHolds(range: AddressRange, address: string): boolean {
  const bytes = addressBytes(address)
  if (bytes === null || bytes.length !== range.bytes.length) {
    return false
  }
  return masked(bytes, range.prefix).every((byte, index) => byte === range.bytes[index])
}

/**
 * Tells whether one range lies wholly inside another.
 *
 * @param outer - The range that may hold the other.
 * @param inner - The range that may lie inside it.
 * @returns `true` when both are of one family and every address of `inner` is in `outer`.
 *
 * @example Comparing ranges
 * ```typescript
 * const wide = parseRange('203.0.113.0/24')
 * const narrow = parseRange('203.0.113.64/26')
 * wide !== null && narrow !== null && rangeCovers(wide, narrow) // => true
 * wide !== null && narrow !== null && rangeCovers(narrow, wide) // => false
 * ```
 */
export function rangeCovers(outer: AddressRange, inner: AddressRange): boolean {
  return (
    outer.family === inner.family &&
    outer.prefix <= inner.prefix &&
    masked(inner.bytes, outer.prefix).every((byte, index) => byte === outer.bytes[index])
  )
}

// note: Ranges that stand for infrastructure, never for a client on the internet: private, shared (CGNAT, where Railway's edge peers live), loopback, link-local, unspecified, benchmarking, multicast and reserved space.
// why: the documentation ranges are left out: no packet from them is routed, so excluding one cuts off nothing, and examples and specs use them as clients
const NOT_PUBLIC: readonly AddressRange[] = /*#__PURE__*/ freeze(
  /*#__PURE__*/ [
    '0.0.0.0/8',
    '10.0.0.0/8',
    '100.64.0.0/10',
    '127.0.0.0/8',
    '169.254.0.0/16',
    '172.16.0.0/12',
    '192.0.0.0/24',
    '192.168.0.0/16',
    '198.18.0.0/15',
    '224.0.0.0/3',
    '::/127',
    '64:ff9b:1::/48',
    '100::/64',
    'fc00::/7',
    'fe80::/10',
    'ff00::/8',
  ].map((text) => parseRange(text) as AddressRange)
)

/**
 * Tells whether an address could belong to a client on the internet. An address in private, shared, loopback, link-local, documentation or
 * multicast space can only be infrastructure: excluding one would cut off whatever stands in front of the service, so it never is.
 *
 * @param address - The address's text.
 * @returns `true` for a parseable address outside every non-public range.
 *
 * @example Judging addresses
 * ```typescript
 * isPublicAddress('203.0.113.7') // => true
 * isPublicAddress('100.64.0.3') // => false, the shared space a platform's edge connects from
 * isPublicAddress('not an address') // => false
 * ```
 */
export function isPublicAddress(address: string): boolean {
  return addressBytes(address) !== null && !NOT_PUBLIC.some((range) => rangeHolds(range, address))
}
