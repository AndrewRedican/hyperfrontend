import type { JsonValue } from '../service/run'
import type { MetadataDocument, MetadataListQuery, MetadataMemoryOptions, MetadataPage, MetadataStore, StoreDeps } from './contract'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { MAX_SAFE_INTEGER } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { refuse } from './built-in-support'
import {
  cursorProblem,
  DEFAULT_LIMIT,
  integerOptionProblem,
  isIntegerBetween,
  jsonText,
  keyPrefixProblem,
  keyProblem,
  limitProblem,
  nameProblem,
  refuseOptions,
  tenantProblem,
} from './rules'

/** One document as the store keeps it. */
interface Held {
  /** The value of the tenant's counter at the last write. */
  readonly version: number
  /** The clock's reading when the document was created. */
  readonly createdAt: number
  /** The clock's reading at the last write. */
  readonly updatedAt: number
  /** The document's JSON text, which every read parses afresh. */
  readonly text: string
}

/** What the store keeps of one tenant. */
interface TenantDocuments {
  /** The last version handed out, which grows with every write and never restarts, whatever is deleted. */
  counter: number
  /** The documents, by collection and then by id. */
  readonly collections: Map<string, Map<string, Held>>
}

/**
 * Builds a metadata store in the memory of this process. It holds no timer and nothing to close.
 * What it keeps of a document is its JSON text, so what is read is the value as that text gives it,
 * and a creating `put` while the store holds `maxDocuments` rejects with `store-full`.
 *
 * @param options - The bounds of the store; each one left out takes its default.
 * @param deps - The clock, which is `Date.now` when left out.
 * @returns The store, frozen.
 * @throws {TypeError} `Invalid memoryMetadataStore options:` and one line per option outside its range.
 *
 * @example Creating a document, then replacing it against the version that was read
 * ```typescript
 * import { memoryMetadataStore } from '@hyperfrontend/server/store'
 *
 * const store = memoryMetadataStore()
 * const created = await store.put('acme', 'releases', 'clock-shell@1.4.0', { visibility: 'private' }, null)
 * const replaced = await store.put('acme', 'releases', 'clock-shell@1.4.0', { visibility: 'public' }, created?.version ?? null)
 * // a second `put` with `null` resolves `null`: the document exists
 * ```
 */
export function memoryMetadataStore(options: MetadataMemoryOptions = {}, deps: StoreDeps = {}): MetadataStore {
  const { maxDocumentBytes = 262144, maxDocuments = 100000 } = options
  refuseOptions('memoryMetadataStore', [
    integerOptionProblem('maxDocumentBytes', maxDocumentBytes, 1, 16777216),
    integerOptionProblem('maxDocuments', maxDocuments, 1, 10000000),
  ])
  const now = deps.now ?? dateNow
  const tenants = createMap<string, TenantDocuments>()
  let total = 0
  const versionProblem = (version: unknown): 'store-argument-invalid' | null =>
    isIntegerBetween(version, 1, MAX_SAFE_INTEGER) ? null : 'store-argument-invalid'
  const documentOf = (tenant: string, collection: string, id: string, held: Held): MetadataDocument =>
    freeze({
      tenant,
      collection,
      id,
      version: held.version,
      createdAt: held.createdAt,
      updatedAt: held.updatedAt,
      value: parse(held.text) as JsonValue,
    })
  return freeze({
    get: async (tenant: string, collection: string, id: string) => {
      refuse(tenantProblem(tenant), nameProblem(collection), keyProblem(id))
      const held = tenants.get(tenant)?.collections.get(collection)?.get(id)
      return held === undefined ? null : documentOf(tenant, collection, id, held)
    },
    put: async (tenant: string, collection: string, id: string, value: JsonValue, expectedVersion: number | null) => {
      const reading = jsonText(value, maxDocumentBytes)
      refuse(
        tenantProblem(tenant),
        nameProblem(collection),
        keyProblem(id),
        reading.problem,
        expectedVersion === null ? null : versionProblem(expectedVersion)
      )
      const known = tenants.get(tenant) ?? { counter: 0, collections: createMap<string, Map<string, Held>>() }
      const documents = known.collections.get(collection) ?? createMap<string, Held>()
      const before = documents.get(id)
      // why: a version never repeats within a tenant, so no expectation holds for a document that was deleted and created again
      if (before?.version !== (expectedVersion ?? undefined)) {
        return null
      }
      if (before === undefined) {
        refuse(total >= maxDocuments ? 'store-full' : null)
        total += 1
      }
      known.counter += 1
      const updatedAt = now()
      const held = { version: known.counter, createdAt: before?.createdAt ?? updatedAt, updatedAt, text: reading.text as string }
      documents.set(id, held)
      known.collections.set(collection, documents)
      tenants.set(tenant, known)
      return documentOf(tenant, collection, id, held)
    },
    delete: async (tenant: string, collection: string, id: string, expectedVersion: number) => {
      refuse(tenantProblem(tenant), nameProblem(collection), keyProblem(id), versionProblem(expectedVersion))
      const documents = tenants.get(tenant)?.collections.get(collection)
      if (documents?.get(id)?.version !== expectedVersion) {
        return false
      }
      documents.delete(id)
      total -= 1
      return true
    },
    list: async (tenant: string, collection: string, query: MetadataListQuery = {}): Promise<MetadataPage> => {
      const { prefix = '', after = '', limit = DEFAULT_LIMIT } = query
      refuse(
        tenantProblem(tenant),
        nameProblem(collection),
        keyPrefixProblem(query.prefix),
        cursorProblem(query.after, keyProblem, query.prefix),
        limitProblem(query.limit)
      )
      const documents = tenants.get(tenant)?.collections.get(collection) ?? createMap<string, Held>()
      // how: the default sort of strings compares by code unit, which is the order a page promises
      const ids = [...documents.keys()].filter((id) => id.startsWith(prefix) && id > after).sort()
      const data = ids.slice(0, limit).map((id) => documentOf(tenant, collection, id, documents.get(id) as Held))
      return freeze({ data: freeze(data), ...(ids.length > limit ? { after: data[limit - 1].id } : {}) })
    },
  })
}
