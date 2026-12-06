import type { JsonValue } from '@hyperfrontend/server'
import type { MetadataStore } from '@hyperfrontend/server/store'
import type { CollectionName } from './documents'
import { httpError } from '@hyperfrontend/server'

/** A document as it was read: what it holds, and the version a write of it is made against. */
export interface Held<Value> {
  /** The document's id. */
  readonly id: string
  /** What the document holds. */
  readonly value: Value
  /** The version a replacement or a removal must name. */
  readonly version: number
}

/** What a change makes of a document: what to write, and what the caller learns. */
export interface Change<Value, Result> {
  /** The document to write in place of the one read, or `undefined` to write nothing. */
  readonly next?: Value
  /** What the change answers, whether or not it wrote. */
  readonly result: Result
}

/** One page of a collection's documents. */
export interface Listed<Value> {
  /** The documents, in ascending order of id. */
  readonly data: readonly Held<Value>[]
  /** Whether a further document matches. */
  readonly more: boolean
}

/** The documents of one tenant, read and written under the rule that serialises two writes that race: a write names the version it read. */
export interface StateStore {
  /** Reads a document, or null where there is none. */
  read<Value>(collection: CollectionName, id: string): Promise<Held<Value> | null>
  /** Writes a document only where there is none, and answers whether it did. */
  create(collection: CollectionName, id: string, value: unknown): Promise<boolean>
  /** Reads a document, applies a change to it and writes the result against the version read; where another write came first it reads again and applies the change to what it finds. */
  change<Value, Result>(collection: CollectionName, id: string, apply: (held: Value | null) => Change<Value, Result>): Promise<Result>
  /** Removes a document as it was read, and answers whether it did. */
  remove(collection: CollectionName, held: Held<unknown>): Promise<boolean>
  /** Lists the documents whose id starts with a prefix, after a given id, in ascending order of id. */
  list<Value>(collection: CollectionName, prefix: string, limit: number, after?: string): Promise<Listed<Value>>
}

// note: How many times one change is applied again after another write came first, before the request is told to come back.
const MOST_TRIES = 16

/**
 * Binds the metadata store to one tenant and to the service's own collections.
 *
 * @param metadata - The kernel's store of JSON documents.
 * @param tenant - The service's name for the repository, which is the tenant every document is kept under.
 * @returns The tenant's documents.
 *
 * @example Creating a document once, whoever asks first
 * ```typescript
 * import { memoryMetadataStore } from '@hyperfrontend/server/store'
 *
 * const state = stateStore(memoryMetadataStore(), 'acme-app')
 * await state.create('planned', commit, { host: 'ci', run: '8127', attempt: 1, runReceivedAt: Date.now() }) // => true
 * await state.create('planned', commit, { host: 'ci', run: '9000', attempt: 1, runReceivedAt: Date.now() }) // => false
 * ```
 */
export function stateStore(metadata: MetadataStore, tenant: string): StateStore {
  const read = async <Value>(collection: CollectionName, id: string): Promise<Held<Value> | null> => {
    const document = await metadata.get(tenant, collection, id)
    return document === null ? null : { id, value: document.value as Value, version: document.version }
  }
  return {
    read,
    create: async (collection, id, value) => (await metadata.put(tenant, collection, id, value as JsonValue, null)) !== null,
    change: async <Value, Result>(collection: CollectionName, id: string, apply: (held: Value | null) => Change<Value, Result>) => {
      for (let tries = 0; tries < MOST_TRIES; tries++) {
        const held = await read<Value>(collection, id)
        const { next, result } = apply(held === null ? null : held.value)
        if (
          next === undefined ||
          (await metadata.put(tenant, collection, id, next as JsonValue, held === null ? null : held.version)) !== null
        ) {
          return result
        }
      }
      // why: sixteen writes lost in a row is a store under more writers than the rule serialises, and the writer is told to come back
      throw httpError(503, 'state-contended', { 'Retry-After': '1' })
    },
    remove: (collection, held) => metadata.delete(tenant, collection, held.id, held.version),
    list: async <Value>(collection: CollectionName, prefix: string, limit: number, after?: string) => {
      const page = await metadata.list(tenant, collection, after === undefined ? { prefix, limit } : { prefix, limit, after })
      return {
        data: page.data.map((document) => ({ id: document.id, value: document.value as Value, version: document.version })),
        more: page.after !== undefined,
      }
    },
  }
}
