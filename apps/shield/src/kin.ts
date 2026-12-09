import type { JsonValue } from '@hyperfrontend/server'
import type { AddressRange } from '@hyperfrontend/server/shield'
import type { MetadataStore } from '@hyperfrontend/server/store'
import type { KinRange } from './settings'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { parseRange, rangeHolds } from '@hyperfrontend/server/shield'

/** The ranges an offence from which only ever gets a window. */
export interface Kin {
  /** How many ranges are held: the listed ones and the published ones. */
  readonly size: number
  /**
   * Tells whether a kin range holds an address.
   *
   * @param address - The client's address.
   * @returns `true` when one does.
   */
  holds(address: string): boolean
  /**
   * Reads the published ranges again and keeps them, in memory and in the store.
   *
   * @param signal - Aborts the read.
   * @returns How many ranges were read; 0 when there is no source of published ranges.
   */
  refresh(signal: AbortSignal): Promise<number>
}

/** What the kin ranges are built from. */
export interface KinOptions {
  /** The ranges the settings list. */
  readonly listed: readonly KinRange[]
  /** Reads the published ranges, or `null` when none are read. */
  readonly published: ((signal: AbortSignal) => Promise<AddressRange[]>) | null
  /** Where the published ranges are kept between runs. */
  readonly store: MetadataStore
  /** The tenant they are kept under. */
  readonly tenant: string
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
}

// note: Where the published ranges are kept: one document.
const COLLECTION = 'kin'
const PUBLISHED = 'published'

/** The published ranges as the store keeps them. */
interface KeptRanges {
  /** When they were read, in milliseconds since the epoch. */
  readonly at: number
  /** The ranges, canonical. */
  readonly ranges: readonly string[]
}

/**
 * Parses ranges, leaving out any that does not read.
 *
 * @param texts - The ranges as the settings or the store write them.
 * @returns The ranges that read, canonical.
 */
function parsedRanges(texts: readonly unknown[]): AddressRange[] {
  return texts.map((text) => (typeof text === 'string' ? parseRange(text) : null)).filter((range): range is AddressRange => range !== null)
}

/**
 * Opens the kin ranges: the listed ones, and the published ones as the store last kept them, until the first refresh.
 *
 * @param options - The listed ranges, the source of the published ones, the store and the clock.
 * @returns The kin ranges.
 *
 * @example Kin ranges from the settings alone
 * ```typescript
 * const kin = await openKin({ listed: [{ range: '203.0.113.0/24', why: 'the office' }], published: null, store, tenant: 'hyperfrontend', now: Date.now })
 * kin.holds('203.0.113.7') // => true
 * ```
 */
export async function openKin(options: KinOptions): Promise<Kin> {
  const listed = parsedRanges(options.listed.map((kin) => kin.range))
  const kept = (await options.store.get(options.tenant, COLLECTION, PUBLISHED))?.value as
    | Partial<Record<keyof KeptRanges, unknown>>
    | undefined
  let published = parsedRanges(isArray(kept?.ranges) ? kept.ranges : [])
  return freeze({
    get size() {
      return listed.length + published.length
    },
    holds: (address: string) => [...listed, ...published].some((range) => rangeHolds(range, address)),
    refresh: async (signal: AbortSignal): Promise<number> => {
      if (options.published === null) {
        return 0
      }
      const ranges = await options.published(signal)
      const standing = await options.store.get(options.tenant, COLLECTION, PUBLISHED)
      const value: KeptRanges = { at: options.now(), ranges: ranges.map((range) => range.text) }
      await options.store.put(options.tenant, COLLECTION, PUBLISHED, value as unknown as JsonValue, standing?.version ?? null)
      published = ranges
      return ranges.length
    },
  })
}
