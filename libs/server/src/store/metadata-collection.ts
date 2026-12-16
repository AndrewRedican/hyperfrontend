import type { JsonValue } from '../service/run-contract'
import type { Collection, MetadataDocument, MetadataListQuery, MetadataPage, MetadataStore } from './contract'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { refuseOptions } from '../service/option-checks'
import { refuse } from './built-in-support'
import { nameProblem } from './rules'

/**
 * Binds a collection's name and a guard to a metadata store, so that a service reads and writes documents of one type.
 * A stored document the guard refuses rejects the read that met it with `store-value-invalid`; a value the guard refuses is never written
 * and rejects with `store-argument-invalid`. A rejection of the store is passed on as it is.
 *
 * The guard is what makes the collection typed: a type parameter alone would be an unchecked cast of whatever an older release wrote.
 *
 * @param store - The store that holds the collection.
 * @param collection - The collection's name: a lower-case letter, then up to 62 of `a-z`, `0-9` and `-`.
 * @param accepts - Tells whether a value is a document of this collection.
 * @returns The collection, frozen.
 * @throws {TypeError} `Invalid typedCollection options:` and one line per problem: a name outside its rule, a guard that is no function.
 *
 * @example A collection of releases
 * ```typescript
 * import type { JsonValue } from '@hyperfrontend/server'
 * import { memoryMetadataStore, typedCollection } from '@hyperfrontend/server/store'
 *
 * type Release = { name: string; manifest: string }
 * const isRelease = (value: JsonValue): value is Release =>
 *   typeof value === 'object' && value !== null && !Array.isArray(value) && typeof value.name === 'string' && typeof value.manifest === 'string'
 *
 * const releases = typedCollection(memoryMetadataStore(), 'releases', isRelease)
 * const written = await releases.put('acme', 'clock-shell@1.4.0', { name: 'clock-shell', manifest: 'ab12' }, null)
 * // written is null when the release exists already
 * ```
 */
export function typedCollection<Value extends JsonValue>(
  store: MetadataStore,
  collection: string,
  accepts: (value: JsonValue) => value is Value
): Collection<Value> {
  refuseOptions('typedCollection', [
    nameProblem(collection) === null ? null : '"collection" must be a lower-case letter followed by up to 62 of a-z, 0-9 and "-".',
    typeof accepts === 'function' ? null : '"accepts" must be a function.',
  ])
  const checked = (document: MetadataDocument): MetadataDocument<Value> => {
    refuse(accepts(document.value) ? null : 'store-value-invalid')
    return document as MetadataDocument<Value>
  }
  return freeze({
    get: async (tenant: string, id: string) => {
      const document = await store.get(tenant, collection, id)
      return document === null ? null : checked(document)
    },
    put: async (tenant: string, id: string, value: Value, expectedVersion: number | null) => {
      refuse(accepts(value) ? null : 'store-argument-invalid')
      // why: what the store resolves is the value as its JSON text gives it, which the next read checks
      return (await store.put(tenant, collection, id, value, expectedVersion)) as MetadataDocument<Value> | null
    },
    delete: async (tenant: string, id: string, expectedVersion: number) => store.delete(tenant, collection, id, expectedVersion),
    list: async (tenant: string, query?: MetadataListQuery): Promise<MetadataPage<Value>> => {
      const page = await store.list(tenant, collection, query)
      return freeze({ ...page, data: freeze(page.data.map(checked)) })
    },
  })
}
