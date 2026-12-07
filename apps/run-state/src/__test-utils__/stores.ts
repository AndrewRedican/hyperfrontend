import type { MetadataStore } from '@hyperfrontend/server/store'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { promiseReject, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** What goes wrong with a write to a collection: it fails, or another write always came first. */
export type PutFault = 'fail' | 'lose'

/** The faults a stand-in store adds to the one it wraps, by collection. */
export interface Faults {
  /** What goes wrong with a write to the collection, or `undefined` for a write that goes through. */
  readonly put?: (collection: string) => PutFault | undefined
  /** Whether a listing of the collection fails. */
  readonly list?: (collection: string) => boolean
}

/**
 * Wraps a metadata store so that writes to some collections fail or are lost, and listings of some fail.
 *
 * @param base - The store that holds the documents.
 * @param faults - What goes wrong, by collection.
 * @returns The store with the faults.
 *
 * @example A store on which every write of the graph fails
 * ```typescript
 * import { memoryMetadataStore } from '@hyperfrontend/server/store'
 *
 * const metadata = faultyMetadata(memoryMetadataStore(), { put: (collection) => (collection === 'graph' ? 'fail' : undefined) })
 * ```
 */
export function faultyMetadata(base: MetadataStore, faults: Faults): MetadataStore {
  return {
    get: (tenant, collection, id) => base.get(tenant, collection, id),
    put: (tenant, collection, id, value, expected) => {
      const fault = faults.put?.(collection)
      if (fault === 'lose') {
        return promiseResolve(null)
      }
      return fault === 'fail'
        ? promiseReject(createError(`a write to ${collection} failed`))
        : base.put(tenant, collection, id, value, expected)
    },
    delete: (tenant, collection, id, expected) => base.delete(tenant, collection, id, expected),
    list: (tenant, collection, query) =>
      faults.list?.(collection) === true
        ? promiseReject(createError(`a listing of ${collection} failed`))
        : base.list(tenant, collection, query),
  }
}
