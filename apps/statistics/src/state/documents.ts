import type { JsonValue } from '@hyperfrontend/server'
import type { MetadataDocument, MetadataStore } from '@hyperfrontend/server/store'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'

/** The one tenant the service keeps its documents under: it serves one repository's packages and holds nobody else's. */
export const TENANT = 'statistics'

// note: how many documents one page of a listing reads
const PAGE = 200

/**
 * Reads every document of a collection, page by page, in ascending order of id.
 *
 * @param metadata - Where the documents are kept.
 * @param collection - Which kind of document to list, such as `history`.
 * @returns Every document it holds.
 *
 * @example Reading every package's history at boot
 * ```typescript
 * declare const metadata: MetadataStore
 *
 * const documents = await readCollection(metadata, 'history')
 * documents.map((document) => document.id) // => ['@hyperfrontend/builder', ...]
 * ```
 */
export async function readCollection(metadata: MetadataStore, collection: string): Promise<MetadataDocument[]> {
  const found: MetadataDocument[] = []
  let after: string | undefined
  do {
    const page = await metadata.list(TENANT, collection, after === undefined ? { limit: PAGE } : { limit: PAGE, after })
    found.push(...page.data)
    after = page.after
  } while (after !== undefined)
  return found
}

/**
 * Writes a document whole over whatever version the store holds of it. One turn of a schedule writes a collection at a time and every
 * route that writes is the only writer of its document, so a write lost to another is a fault of the store, never a race.
 *
 * @param metadata - Where the documents are kept.
 * @param collection - Which kind of document it is, such as `facts`.
 * @param id - The name it is kept under: a package's full name, or a package and a version.
 * @param value - What it holds, replacing whatever it held before.
 * @returns The document as stored.
 * @throws {Error} When the store kept another version than the one just read.
 *
 * @example Writing a package's facts
 * ```typescript
 * declare const metadata: MetadataStore
 *
 * await writeDocument(metadata, 'facts', '@hyperfrontend/nexus', { version: '3.0.6' })
 * ```
 */
export async function writeDocument(metadata: MetadataStore, collection: string, id: string, value: JsonValue): Promise<MetadataDocument> {
  const held = await metadata.get(TENANT, collection, id)
  const written = await metadata.put(TENANT, collection, id, value, held === null ? null : held.version)
  if (written === null) throw createError(`the document ${collection}/${id} changed while it was written`)
  return written
}
