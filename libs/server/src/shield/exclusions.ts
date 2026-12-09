import type { AddressRange } from './address'
import type { ReasonCatalog } from './reasons'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { parseRange, rangeHolds, subjectRange } from './address'

/** What a service saw of an offence: enough for a person to judge it, never a header or a body. */
export interface OffenceEvidence {
  /** The request method. */
  readonly method: string
  /** The path asked for, printable ASCII only and at most 200 characters. */
  readonly path: string
  /** The service that saw it. */
  readonly service: string
}

/** One reason an exclusion holds, with when and where it was found. */
export interface ExclusionCause {
  /** The reason code. */
  readonly code: string
  /** When the reason was last found, in milliseconds since the epoch. */
  readonly at: number
  /** What was seen, or `null` for a reason an operator gave. */
  readonly evidence: OffenceEvidence | null
  /** The operator's note, or `null`. At most 200 characters. */
  readonly note: string | null
}

/** One excluded range, as the shield serves it. */
export interface Exclusion {
  /** The range, canonical: `203.0.113.7/32`, `2001:db8:1:2::/64`. */
  readonly range: string
  /** Every reason it holds, at most one per code: the one found last. */
  readonly reasons: readonly ExclusionCause[]
  /** When it began, in milliseconds since the epoch. */
  readonly since: number
  /** When it ends, in milliseconds since the epoch, or `null` for never. */
  readonly until: number | null
}

/** The exclusions as one document: what `GET /v1/exclusions` answers. */
export interface ExclusionSnapshot {
  /** The document's schema: 1. */
  readonly schema: 1
  /** Every exclusion in force. */
  readonly exclusions: readonly Exclusion[]
}

/** The exclusions compiled for lookup. */
export interface ExclusionIndex {
  /** How many exclusions it holds. */
  readonly size: number
  /**
   * Finds the exclusion that holds an address and is in force.
   *
   * @param address - The client's address.
   * @param now - The time, in milliseconds since the epoch.
   * @returns The exclusion, or `null`.
   */
  find(address: string, now: number): Exclusion | null
}

// note: What evidence may hold: printable ASCII.
const UNPRINTABLE = /[^ -~]/g

/**
 * Cuts text a client wrote down to what may be kept and shown: printable ASCII, every other character a `?`, at most some characters.
 *
 * @param text - The text as sent.
 * @param most - The most characters kept.
 * @returns The text as it is kept.
 *
 * @example Keeping a hostile path
 * ```typescript
 * keepableText('/@id/\u001b[31mx', 200) // => '/@id/?[31mx'
 * ```
 */
export function keepableText(text: string, most: number): string {
  return text.slice(0, most).replace(UNPRINTABLE, '?')
}

/** An exclusion of more or less than one subject, with its range read once. */
interface WideExclusion {
  /** The range, parsed. */
  readonly range: AddressRange
  /** The exclusion. */
  readonly exclusion: Exclusion
}

/**
 * Compiles exclusions for lookup: an exclusion of one subject (an IPv4 address, an IPv6 /64) by a map, any wider or narrower one by a scan.
 * An exclusion whose range does not parse is left out.
 *
 * @param exclusions - The exclusions in force, as the shield serves them or a process holds them.
 * @returns The index.
 *
 * @example Finding an excluded address
 * ```typescript
 * const index = compileExclusions([{ range: '203.0.113.7/32', reasons: [], since: 0, until: null }])
 * index.find('203.0.113.7', Date.now())?.range // => '203.0.113.7/32'
 * index.find('203.0.113.8', Date.now()) // => null
 * ```
 */
export function compileExclusions(exclusions: readonly Exclusion[]): ExclusionIndex {
  const exact = createMap<string, Exclusion>()
  const wide: WideExclusion[] = []
  for (const exclusion of exclusions) {
    const range = parseRange(exclusion.range)
    if (range === null) {
      continue
    }
    if (range.prefix === (range.family === 4 ? 32 : 64)) {
      exact.set(range.text, exclusion)
    } else {
      wide.push({ range, exclusion })
    }
  }
  const inForce = (exclusion: Exclusion | undefined, now: number): Exclusion | null =>
    exclusion !== undefined && (exclusion.until === null || exclusion.until > now) ? exclusion : null
  return freeze({
    size: exact.size + wide.length,
    find: (address: string, now: number): Exclusion | null => {
      const subject = subjectRange(address)
      if (subject === null) {
        return null
      }
      return (
        inForce(exact.get(subject.text), now) ??
        wide.map(({ range, exclusion }) => (rangeHolds(range, address) ? inForce(exclusion, now) : null)).find((found) => found !== null) ??
        null
      )
    },
  })
}

/**
 * Tells whether a value is a time in milliseconds since the epoch.
 *
 * @param value - A member of a parsed answer.
 * @returns `true` for a non-negative safe integer.
 */
function isTime(value: unknown): value is number {
  return isSafeInteger(value) && (value as number) >= 0
}

/**
 * Reads one cause of a snapshot.
 *
 * @param value - The value as parsed.
 * @returns The cause, or `null` when it is malformed.
 */
function readCause(value: unknown): ExclusionCause | null {
  const cause = value as Partial<Record<keyof ExclusionCause, unknown>> | null
  if (typeof cause !== 'object' || cause === null || typeof cause.code !== 'string' || !isTime(cause.at)) {
    return null
  }
  const evidence = cause.evidence as Partial<Record<keyof OffenceEvidence, unknown>> | null | undefined
  const readEvidence =
    typeof evidence === 'object' &&
    evidence !== null &&
    typeof evidence.method === 'string' &&
    typeof evidence.path === 'string' &&
    typeof evidence.service === 'string'
      ? freeze({
          method: keepableText(evidence.method, 16),
          path: keepableText(evidence.path, 200),
          service: keepableText(evidence.service, 64),
        })
      : null
  return freeze({
    code: keepableText(cause.code, 64),
    at: cause.at,
    evidence: readEvidence,
    note: typeof cause.note === 'string' ? keepableText(cause.note, 200) : null,
  })
}

/**
 * Reads a snapshot as the shield answers it, keeping every exclusion that is whole and dropping the rest, so one malformed entry never
 * costs a service the others.
 *
 * @param value - The parsed body.
 * @returns The exclusions, or `null` when the value is no snapshot at all.
 *
 * @example Reading an answer
 * ```typescript
 * readSnapshot({ schema: 1, exclusions: [{ range: '203.0.113.7/32', reasons: [], since: 0, until: null }, { range: 'nonsense' }] })
 * // => one exclusion: the second is dropped
 * readSnapshot({ schema: 2 }) // => null
 * ```
 */
export function readSnapshot(value: unknown): readonly Exclusion[] | null {
  const snapshot = value as Partial<Record<keyof ExclusionSnapshot, unknown>> | null
  if (typeof snapshot !== 'object' || snapshot === null || snapshot.schema !== 1 || !isArray(snapshot.exclusions)) {
    return null
  }
  return freeze(
    snapshot.exclusions.flatMap((item: unknown) => {
      const entry = item as Partial<Record<keyof Exclusion, unknown>> | null
      const range = typeof entry === 'object' && entry !== null && typeof entry.range === 'string' ? parseRange(entry.range) : null
      if (
        range === null ||
        entry === null ||
        !isTime(entry.since) ||
        !(entry.until === null || isTime(entry.until)) ||
        !isArray(entry.reasons)
      ) {
        return []
      }
      const reasons = (entry.reasons as unknown[]).map(readCause).filter((cause): cause is ExclusionCause => cause !== null)
      return [freeze({ range: range.text, reasons: freeze(reasons), since: entry.since, until: entry.until as number | null })]
    })
  )
}

/**
 * Writes a time as a person reads it: the UTC date and minute.
 *
 * @param at - Milliseconds since the epoch.
 * @returns `2026-12-09 03:53 UTC`.
 */
function minuteText(at: number): string {
  return `${createDate(at).toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

/**
 * Describes an exclusion in one sentence a person reads: the range, how long it holds, and each reason by its title with what was seen.
 * A code the catalog does not hold is shown as the code itself, so a service that knows fewer codes still says something true.
 *
 * @param exclusion - The exclusion to explain, as the shield serves it.
 * @param catalog - The reasons, for their titles.
 * @returns The sentence.
 *
 * @example Explaining an exclusion
 * ```typescript
 * describeExclusion(
 *   { range: '203.0.113.7/32', since: 1765252380000, until: null, reasons: [{ code: 'scan.wordpress', at: 1765252380000, note: null, evidence: { method: 'GET', path: '/wp-login.php', service: 'statistics' } }] },
 *   defineReasons()
 * )
 * // => '203.0.113.7/32 is excluded indefinitely, since 2025-12-09 03:53 UTC. Asked for a WordPress path (scan.wordpress): GET /wp-login.php on statistics, 2025-12-09 03:53 UTC.'
 * ```
 */
export function describeExclusion(exclusion: Exclusion, catalog: ReasonCatalog): string {
  const holds = exclusion.until === null ? 'indefinitely' : `until ${minuteText(exclusion.until)}`
  const reasons = exclusion.reasons.map((cause) => {
    const title = catalog.find(cause.code)?.title ?? 'For a reason this service does not know'
    const seen = cause.evidence === null ? '' : `: ${cause.evidence.method} ${cause.evidence.path} on ${cause.evidence.service}`
    const note = cause.note === null ? '' : ` Note: ${cause.note}`
    return `${title} (${cause.code})${seen}, ${minuteText(cause.at)}.${note}`
  })
  return [`${exclusion.range} is excluded ${holds}, since ${minuteText(exclusion.since)}.`, ...reasons].join(' ')
}
