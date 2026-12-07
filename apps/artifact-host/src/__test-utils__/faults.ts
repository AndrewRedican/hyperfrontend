import type { AuditLog, BlobStore, KeyValueStore, MetadataStore } from '@hyperfrontend/server/store'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { promiseReject } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** The stores a publish writes, as the faults wrap them. */
export interface WritableStores {
  /** The documents. */
  readonly metadata: MetadataStore
  /** The blobs. */
  readonly blobs: BlobStore
  /** The audit log. */
  readonly audit: AuditLog
  /** The key-value store. */
  readonly keyValue: KeyValueStore
}

/**
 * Wraps the stores so that a write a spec names fails: a document put names its collection (`metadata:releases`), and the others name their
 * store and method (`blobs:put`, `audit:append`, `keyValue:compareAndSet`), the spent record of a token `keyValue:spent`. Reads always go through.
 *
 * @param base - The stores that hold everything.
 * @param fails - Asked before each write with its name; `true` makes it fail.
 * @returns The stores with the faults.
 */
export function faultyStores(base: WritableStores, fails: (write: string) => boolean): WritableStores {
  const broken = (write: string): Promise<never> => promiseReject(createError(`${write} failed`))
  return {
    metadata: {
      get: (tenant, collection, id) => base.metadata.get(tenant, collection, id),
      put: (tenant, collection, id, value, expected) =>
        fails(`metadata:${collection}`) ? broken(`metadata:${collection}`) : base.metadata.put(tenant, collection, id, value, expected),
      delete: (tenant, collection, id, expected) => base.metadata.delete(tenant, collection, id, expected),
      list: (tenant, collection, query) => base.metadata.list(tenant, collection, query),
    },
    blobs: {
      put: (tenant, digest, body) => (fails('blobs:put') ? broken('blobs:put') : base.blobs.put(tenant, digest, body)),
      get: (tenant, digest) => base.blobs.get(tenant, digest),
      exists: (tenant, digest) => base.blobs.exists(tenant, digest),
      list: (tenant, query) => base.blobs.list(tenant, query),
    },
    audit: {
      append: (tenant, entry) => (fails('audit:append') ? broken('audit:append') : base.audit.append(tenant, entry)),
      read: (tenant, query) => base.audit.read(tenant, query),
    },
    keyValue: {
      get: (tenant, key) => base.keyValue.get(tenant, key),
      set: (tenant, key, value, options) => base.keyValue.set(tenant, key, value, options),
      delete: (tenant, key) => base.keyValue.delete(tenant, key),
      compareAndSet: (tenant, key, expected, next, options) =>
        fails(key.startsWith('spent/') ? 'keyValue:spent' : 'keyValue:compareAndSet')
          ? broken('keyValue:compareAndSet')
          : base.keyValue.compareAndSet(tenant, key, expected, next, options),
      take: (tenant, key) => base.keyValue.take(tenant, key),
    },
  }
}
