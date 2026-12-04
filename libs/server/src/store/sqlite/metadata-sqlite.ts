import type { JsonValue } from '../../service/run'
import type { MetadataDocument, MetadataListQuery, MetadataPage, MetadataStore } from '../contract'
import type { Database } from './database'
import { MAX_SAFE_INTEGER } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { refuse } from '../built-in-support'
import {
  cursorProblem,
  DEFAULT_LIMIT,
  isIntegerBetween,
  jsonText,
  keyPrefixProblem,
  keyProblem,
  limitProblem,
  nameProblem,
  tenantProblem,
} from '../rules'
import { kept, nextOfCounter, storedJson, undone } from './database'

/** What a statement reads of one document. */
interface DocumentRow {
  /** The document's id; present in the rows of a list. */
  readonly id: string
  /** The value of the tenant's counter at the last write. */
  readonly version: number
  /** The clock's reading when the document was created. */
  readonly created_at: number
  /** The clock's reading at the last write. */
  readonly updated_at: number
  /** The document's JSON text. */
  readonly value: string
}

/** What the replacing statement returns of the row it changed. */
interface ReplacedRow {
  /** The clock's reading when the document was created, which a replacement keeps. */
  readonly created_at: number
}

const COLUMNS = 'id, version, created_at, updated_at, value'

const SELECT = `SELECT ${COLUMNS} FROM documents WHERE tenant = ?1 AND collection = ?2 AND id = ?3`

const INSERT = 'INSERT INTO documents (tenant, collection, id, version, created_at, updated_at, value) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)'

const REPLACE =
  'UPDATE documents SET version = ?5, updated_at = ?6, value = ?7 ' +
  'WHERE tenant = ?1 AND collection = ?2 AND id = ?3 AND version = ?4 RETURNING created_at'

const REMOVE = 'DELETE FROM documents WHERE tenant = ?1 AND collection = ?2 AND id = ?3 AND version = ?4'

// why: a range and not a pattern, since a pattern ignores the case of letters and reads two characters as wildcards; every id character is below 127
const LIST =
  `SELECT ${COLUMNS} FROM documents ` +
  'WHERE tenant = ?1 AND collection = ?2 AND id >= ?3 AND id < ?3 || char(127) AND id > ?4 ORDER BY id LIMIT ?5'

/**
 * Builds the metadata store over an open database. What it keeps of a document is its JSON text, a version is the next value of the tenant's own counter,
 * and a write runs inside one write transaction, so of two processes that write one document against one version, one succeeds.
 *
 * @param database - The open database.
 * @param maxDocumentBytes - The most bytes of a document's JSON text in UTF-8.
 * @returns The store, frozen.
 *
 * @example Creating a document, then replacing it against the version that was read
 * ```typescript
 * const store = sqliteMetadataStore(database, 262144)
 * const created = await store.put('acme', 'releases', 'clock-shell@1.4.0', { visibility: 'private' }, null)
 * const replaced = await store.put('acme', 'releases', 'clock-shell@1.4.0', { visibility: 'public' }, created?.version ?? null)
 * // a second `put` with `null` resolves `null`: the document exists
 * ```
 */
export function sqliteMetadataStore(database: Database, maxDocumentBytes: number): MetadataStore {
  const versionProblem = (version: unknown): 'store-argument-invalid' | null =>
    isIntegerBetween(version, 1, MAX_SAFE_INTEGER) ? null : 'store-argument-invalid'
  const documentOf = (tenant: string, collection: string, row: DocumentRow): MetadataDocument =>
    freeze({
      tenant,
      collection,
      id: row.id,
      version: row.version,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      value: storedJson(row.value) as JsonValue,
    })
  const create = (tenant: string, collection: string, id: string, text: string): MetadataDocument | null =>
    database.transaction<MetadataDocument | null>(() => {
      if (database.get(SELECT, tenant, collection, id) !== undefined) {
        return undone(null)
      }
      const version = nextOfCounter(database, tenant, 'metadata')
      const at = database.now()
      database.run(INSERT, tenant, collection, id, version, at, text)
      return kept(documentOf(tenant, collection, { id, version, created_at: at, updated_at: at, value: text }))
    })
  const replace = (tenant: string, collection: string, id: string, text: string, expected: number): MetadataDocument | null =>
    database.transaction<MetadataDocument | null>(() => {
      const version = nextOfCounter(database, tenant, 'metadata')
      const at = database.now()
      const replaced = database.get<ReplacedRow>(REPLACE, tenant, collection, id, expected, version, at, text)
      // why: the roll back also gives the counter its value back, so a write that did not happen moves no version
      return replaced === undefined
        ? undone(null)
        : kept(documentOf(tenant, collection, { id, version, created_at: replaced.created_at, updated_at: at, value: text }))
    })

  return freeze({
    get: async (tenant: string, collection: string, id: string) => {
      refuse(tenantProblem(tenant), nameProblem(collection), keyProblem(id))
      const row = database.get<DocumentRow>(SELECT, tenant, collection, id)
      return row === undefined ? null : documentOf(tenant, collection, row)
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
      return expectedVersion === null
        ? create(tenant, collection, id, reading.text as string)
        : replace(tenant, collection, id, reading.text as string, expectedVersion)
    },
    delete: async (tenant: string, collection: string, id: string, expectedVersion: number) => {
      refuse(tenantProblem(tenant), nameProblem(collection), keyProblem(id), versionProblem(expectedVersion))
      return database.run(REMOVE, tenant, collection, id, expectedVersion) === 1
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
      // how: one row past the limit tells whether a further document matches
      const rows = database.all<DocumentRow>(LIST, tenant, collection, prefix, after, limit + 1)
      const data = rows.slice(0, limit).map((row) => documentOf(tenant, collection, row))
      return freeze({ data: freeze(data), ...(rows.length > limit ? { after: data[limit - 1].id } : {}) })
    },
  })
}
