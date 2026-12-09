import type { JsonValue } from '@hyperfrontend/server'
import type { Exclusion, ExclusionCause } from '@hyperfrontend/server/shield'
import type { MetadataDocument, MetadataStore } from '@hyperfrontend/server/store'
import { createHash } from 'node:crypto'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { parseRange, rangeHolds, readSnapshot } from '@hyperfrontend/server/shield'

/** A range the operator allowed: no offence from it ever excludes it. */
export interface Allowance {
  /** The range, canonical. */
  readonly range: string
  /** Why it is allowed: `allow.*` codes, with the operator's notes. */
  readonly reasons: readonly ExclusionCause[]
  /** When it was allowed, in milliseconds since the epoch. */
  readonly since: number
}

/** The list as the shield serves it, with its validator. */
export interface ServedList {
  /** The snapshot's JSON. */
  readonly body: string
  /** Its strong ETag, quoted. */
  readonly etag: string
}

/** The exclusions and allowances, held in memory and written through to the store. */
export interface Ledger {
  /** How many exclusions are held, in force or not yet purged. */
  readonly size: number
  /**
   * The exclusion of a range, in force or not.
   *
   * @param range - The canonical range.
   * @returns The exclusion, or `null`.
   */
  exclusion(range: string): Exclusion | null
  /**
   * Every exclusion, in force or not yet purged, newest first.
   *
   * @returns The exclusions.
   */
  exclusions(): readonly Exclusion[]
  /**
   * The allowance whose range holds an address.
   *
   * @param address - The client's address.
   * @returns The allowance, or `null`.
   */
  allowanceOf(address: string): Allowance | null
  /**
   * The allowance of a range.
   *
   * @param range - The canonical range.
   * @returns The allowance, or `null`.
   */
  allowance(range: string): Allowance | null
  /**
   * Every allowance.
   *
   * @returns The allowances.
   */
  allowances(): readonly Allowance[]
  /**
   * The exclusions in force, as the shield serves them.
   *
   * @param now - The time, in milliseconds since the epoch.
   * @returns The body and its ETag.
   */
  served(now: number): ServedList
  /**
   * Writes an exclusion, whole, in place of the one of its range.
   *
   * @param exclusion - The exclusion as it now stands.
   */
  putExclusion(exclusion: Exclusion): Promise<void>
  /**
   * Removes the exclusion of a range the ledger holds.
   *
   * @param range - The canonical range of a held exclusion.
   */
  removeExclusion(range: string): Promise<void>
  /**
   * Writes an allowance, whole, in place of the one of its range.
   *
   * @param allowance - The allowance as it now stands.
   */
  putAllowance(allowance: Allowance): Promise<void>
  /**
   * Removes the allowance of a range the ledger holds.
   *
   * @param range - The canonical range of a held allowance.
   */
  removeAllowance(range: string): Promise<void>
}

// note: The collections the ledger keeps.
const EXCLUSIONS = 'exclusions'
const ALLOWANCES = 'allowances'

// note: A page of a listing at load.
const PAGE = 200

/** One document as the ledger holds it: its value and the version a write must name. */
interface Held<Value> {
  /** The value, as read. */
  readonly value: Value
  /** The document's version in the store. */
  readonly version: number
}

/** The served list as it was last built, and what it stands for. */
interface CachedList {
  /** The list. */
  readonly list: ServedList
  /** The count of changes it was built at. */
  readonly changes: number
  /** When the first of its exclusions ends, in milliseconds since the epoch, or `Infinity`. */
  readonly validUntil: number
}

/**
 * Reads every document of a collection.
 *
 * @param store - The metadata store the ledger writes through to.
 * @param tenant - The tenant the documents are kept under.
 * @param collection - `exclusions` or `allowances`.
 * @returns Every document, in order of id.
 */
async function readAll(store: MetadataStore, tenant: string, collection: string): Promise<MetadataDocument[]> {
  const read: MetadataDocument[] = []
  let after: string | undefined
  do {
    const page = await store.list(tenant, collection, { limit: PAGE, ...(after === undefined ? {} : { after }) })
    read.push(...page.data)
    after = page.after
  } while (after !== undefined)
  return read
}

/**
 * Reads one document as an exclusion, by the reader of the served list. An allowance has the shape of an exclusion that never ends.
 *
 * @param document - The document as the store holds it.
 * @param ends - Whether the document's own end is read, `false` for an allowance, which has none.
 * @returns The exclusion, or `undefined` when the value is none or names another range than its id.
 */
function readDocument(document: MetadataDocument, ends: boolean): Exclusion | undefined {
  const value = typeof document.value === 'object' && document.value !== null ? document.value : {}
  const [read] = readSnapshot({ schema: 1, exclusions: [ends ? value : { ...value, until: null }] }) as readonly Exclusion[]
  return read?.range === document.id ? read : undefined
}

/**
 * Opens the ledger: reads every exclusion and allowance the store holds into memory. A document that does not read as one is left in the
 * store and out of the ledger, and reported through `skipped`.
 *
 * @param store - The metadata store the ledger writes through to.
 * @param tenant - The tenant the documents are kept under.
 * @param skipped - Told the id of each document that did not read.
 * @returns The ledger, holding everything the store held that reads.
 *
 * @example Opening the ledger on a memory store
 * ```typescript
 * const ledger = await openLedger(memoryMetadataStore(), 'hyperfrontend', (id) => console.warn(`unreadable: ${id}`))
 * ledger.served(Date.now()).body // => '{"schema":1,"exclusions":[]}'
 * ```
 */
export async function openLedger(store: MetadataStore, tenant: string, skipped: (id: string) => void): Promise<Ledger> {
  const exclusions = createMap<string, Held<Exclusion>>()
  const allowances = createMap<string, Held<Allowance>>()
  for (const document of await readAll(store, tenant, EXCLUSIONS)) {
    const exclusion = readDocument(document, true)
    if (exclusion === undefined) {
      skipped(document.id)
    } else {
      exclusions.set(exclusion.range, { value: exclusion, version: document.version })
    }
  }
  for (const document of await readAll(store, tenant, ALLOWANCES)) {
    const read = readDocument(document, false)
    if (read === undefined) {
      skipped(document.id)
    } else {
      allowances.set(read.range, {
        value: freeze({ range: read.range, reasons: read.reasons, since: read.since }),
        version: document.version,
      })
    }
  }
  let cached: CachedList | null = null
  let changes = 0
  const write = async <Value>(collection: string, held: Map<string, Held<Value>>, id: string, value: Value): Promise<void> => {
    const document = await store.put(tenant, collection, id, value as unknown as JsonValue, held.get(id)?.version ?? null)
    if (document === null) {
      throw createError(`the ${collection} document ${id} changed under the shield`)
    }
    held.set(id, { value, version: document.version })
    changes += 1
  }
  const remove = async <Value>(collection: string, held: Map<string, Held<Value>>, id: string): Promise<void> => {
    await store.delete(tenant, collection, id, (held.get(id) as Held<Value>).version)
    held.delete(id)
    changes += 1
  }
  return freeze({
    get size() {
      return exclusions.size
    },
    exclusion: (range: string) => exclusions.get(range)?.value ?? null,
    exclusions: () => [...exclusions.values()].map((held) => held.value).sort((left, right) => right.since - left.since),
    allowanceOf: (address: string) =>
      [...allowances.values()].find((held) =>
        rangeHolds(parseRange(held.value.range) as NonNullable<ReturnType<typeof parseRange>>, address)
      )?.value ?? null,
    allowance: (range: string) => allowances.get(range)?.value ?? null,
    allowances: () => [...allowances.values()].map((held) => held.value),
    served: (now: number): ServedList => {
      // why: the list stands until something changes or one of its exclusions ends
      if (cached !== null && cached.changes === changes && now < cached.validUntil) {
        return cached.list
      }
      const inForce = [...exclusions.values()]
        .map((held) => held.value)
        .filter((exclusion) => exclusion.until === null || exclusion.until > now)
      const body = stringify({ schema: 1, exclusions: inForce.sort((left, right) => (left.range < right.range ? -1 : 1)) })
      const list = freeze({ body, etag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 32)}"` })
      cached = { list, changes, validUntil: min(Infinity, ...inForce.map((exclusion) => exclusion.until ?? Infinity)) }
      return list
    },
    putExclusion: (exclusion: Exclusion) => write(EXCLUSIONS, exclusions, exclusion.range, exclusion),
    removeExclusion: (range: string) => remove(EXCLUSIONS, exclusions, range),
    putAllowance: (allowance: Allowance) => write(ALLOWANCES, allowances, allowance.range, allowance),
    removeAllowance: (range: string) => remove(ALLOWANCES, allowances, range),
  })
}
