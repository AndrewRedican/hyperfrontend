/**
 * The key-value store, the audit log, the metadata store and the job queue as one SQLite file, with a backup and one close. Needs the engine Node.js ships from version 24.
 *
 * @module @hyperfrontend/server/store/sqlite
 */
export type { SqliteChanges, SqliteDatabase, SqliteModule, SqliteStatement, SqliteValue } from './driver'
export type { SqliteOptions } from './options'
export type { SqliteDeps, SqliteStores } from './stores'
export { openSqliteStores } from './stores'
