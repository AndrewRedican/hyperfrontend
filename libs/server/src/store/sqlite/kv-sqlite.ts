import type { KeyValueEntry, KeyValueStore, KeyValueWriteOptions } from '../contract'
import type { Database } from './database'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { refuse } from '../built-in-support'
import { keyProblem, tenantProblem, valueProblem, writeOptionsProblem } from '../rules'

/** What a statement reads of one entry. */
interface EntryRow {
  /** The bytes, which the engine hands over as a copy of its own. */
  readonly value: Uint8Array
  /** The clock's reading at the write. */
  readonly created_at: number
  /** The clock's reading from which the entry reads as absent, or `null` for none. */
  readonly expires_at: number | null
}

// note: A row that has expired is absent to every statement, whether or not the sweep has removed it.
const SELECT = 'SELECT value, created_at, expires_at FROM kv WHERE tenant = ?1 AND key = ?2 AND (expires_at IS NULL OR expires_at > ?3)'

const UPSERT =
  'INSERT INTO kv (tenant, key, value, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5) ' +
  'ON CONFLICT (tenant, key) DO UPDATE SET value = excluded.value, created_at = excluded.created_at, expires_at = excluded.expires_at'

// why: an expired row is still there until a sweep, so a write from absent inserts, or overwrites on conflict only where the row has expired
const CREATE = `${UPSERT} WHERE kv.expires_at IS NOT NULL AND kv.expires_at <= ?4`

const REMOVE = 'DELETE FROM kv WHERE tenant = ?1 AND key = ?2 RETURNING value, created_at, expires_at'

const REPLACE =
  'UPDATE kv SET value = ?4, created_at = ?5, expires_at = ?6 ' +
  'WHERE tenant = ?1 AND key = ?2 AND value = ?3 AND (expires_at IS NULL OR expires_at > ?5)'

const REMOVE_IF = 'DELETE FROM kv WHERE tenant = ?1 AND key = ?2 AND value = ?3 AND (expires_at IS NULL OR expires_at > ?4)'

/**
 * Builds the key-value store over an open database. Each operation is one statement, so the engine's write lock orders two processes:
 * of two that take one entry, or write one key from absent, one succeeds.
 *
 * @param database - The open database.
 * @param maxValueBytes - The most bytes a value may hold.
 * @returns The store, frozen.
 *
 * @example A claim that only one process wins
 * ```typescript
 * const store = sqliteKeyValueStore(database, 262144)
 * const holder = new TextEncoder().encode('worker-a')
 * await store.compareAndSet('acme', 'lease/backup', null, holder, { ttlMs: 30000 }) // true
 * await store.compareAndSet('acme', 'lease/backup', null, holder, { ttlMs: 30000 }) // false
 * ```
 */
export function sqliteKeyValueStore(database: Database, maxValueBytes: number): KeyValueStore {
  const expiry = (at: number, ttlMs: number | undefined): number | null => (ttlMs === undefined ? null : at + ttlMs)
  const entryOf = (tenant: string, key: string, row: EntryRow): KeyValueEntry =>
    freeze({ tenant, key, value: row.value, createdAt: row.created_at, expiresAt: row.expires_at })
  // why: the statement removes the row whatever its expiry, and a row that had expired was absent already
  const removeLive = (tenant: string, key: string): EntryRow | null => {
    const at = database.now()
    const row = database.get<EntryRow>(REMOVE, tenant, key)
    return row !== undefined && (row.expires_at === null || row.expires_at > at) ? row : null
  }

  return freeze({
    get: async (tenant: string, key: string) => {
      refuse(tenantProblem(tenant), keyProblem(key))
      const row = database.get<EntryRow>(SELECT, tenant, key, database.now())
      return row === undefined ? null : entryOf(tenant, key, row)
    },
    set: async (tenant: string, key: string, value: Uint8Array, writeOptions?: KeyValueWriteOptions) => {
      refuse(tenantProblem(tenant), keyProblem(key), valueProblem(value, maxValueBytes), writeOptionsProblem(writeOptions))
      const at = database.now()
      database.run(UPSERT, tenant, key, value, at, expiry(at, writeOptions?.ttlMs))
    },
    delete: async (tenant: string, key: string) => {
      refuse(tenantProblem(tenant), keyProblem(key))
      return removeLive(tenant, key) !== null
    },
    compareAndSet: async (
      tenant: string,
      key: string,
      expected: Uint8Array | null,
      next: Uint8Array | null,
      writeOptions?: KeyValueWriteOptions
    ) => {
      refuse(
        tenantProblem(tenant),
        keyProblem(key),
        expected === null ? null : valueProblem(expected, Infinity),
        next === null ? null : valueProblem(next, maxValueBytes),
        writeOptionsProblem(writeOptions),
        // why: a removal has no lifetime, so a lifetime beside one is a caller's mistake and not something to ignore
        next === null && writeOptions?.ttlMs !== undefined ? 'store-argument-invalid' : null
      )
      const at = database.now()
      const expiresAt = expiry(at, writeOptions?.ttlMs)
      if (expected === null) {
        return next === null
          ? database.get<EntryRow>(SELECT, tenant, key, at) === undefined
          : database.run(CREATE, tenant, key, next, at, expiresAt) === 1
      }
      return next === null
        ? database.run(REMOVE_IF, tenant, key, expected, at) === 1
        : database.run(REPLACE, tenant, key, expected, next, at, expiresAt) === 1
    },
    take: async (tenant: string, key: string) => {
      refuse(tenantProblem(tenant), keyProblem(key))
      const row = removeLive(tenant, key)
      return row === null ? null : entryOf(tenant, key, row)
    },
  })
}
