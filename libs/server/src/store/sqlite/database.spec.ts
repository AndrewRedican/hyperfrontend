import type { Database } from './database'
import type { SqliteDatabase, SqliteModule } from './driver'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { codeOf } from '../__test-utils__/harness'
import { isStoreError } from '../store-error'
import { engineError, standInEngine, thrownBy } from './__test-utils__/stand-in-engine'
import { engine, openTempStores, withHandle } from './__test-utils__/temp-stores'
import { kept, migrate, nextOfCounter, openDatabase, undone } from './database'
import { APPLICATION_ID, MIGRATIONS } from './schema'

const directory = useTempDir({ prefix: 'hf-sqlite-database-' })

const REAL = (): SqliteModule => engine() as unknown as SqliteModule

/**
 * Names the database file of the running test.
 *
 * @returns The path below the test's directory.
 */
const file = (): string => join(directory.path, 'store.db')

/**
 * Opens the database of the running test.
 *
 * @param migrations - The scripts of the release that opens it.
 * @param clock - The stores' clock.
 * @returns The database.
 */
const opened = (migrations: readonly string[] = MIGRATIONS, clock: () => number = () => 1700000000000): Database =>
  openDatabase(REAL(), { path: file(), busyTimeoutMs: 500, synchronous: 'normal' }, clock, migrations)

/**
 * Reads what identifies the schema of the file of the running test, through a plain handle.
 *
 * @returns The application id, the schema number, the `readable_from` row and the names of the tables.
 */
const schemaOf = (): Record<string, unknown> =>
  withHandle(file(), (handle) => ({
    ...handle.prepare('PRAGMA application_id').get(),
    ...handle.prepare('PRAGMA user_version').get(),
    tables: handle
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row['name']),
  }))

/**
 * Reads the code a call threw with.
 *
 * @param call - The call under test.
 * @returns The code of the store's failure, `not a store error` for anything else, or `returned`.
 */
const thrownCode = (call: () => unknown): string => {
  try {
    call()
  } catch (error) {
    return isStoreError(error) ? error.code : 'not a store error'
  }
  return 'returned'
}

describe('openDatabase, the schema', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it('SQ-7 gives a new file the application id, schema 1 and the tables of the stores', () => {
    opened().close()
    expect(schemaOf()).toEqual({
      application_id: 1751544625,
      user_version: 1,
      tables: ['audit', 'counters', 'documents', 'jobs', 'kv', 'meta'],
    })
  })

  it('SQ-7 writes readable_from 1 into a new file', () => {
    const database = opened()
    const row = database.get("SELECT value FROM meta WHERE name = 'readable_from'")
    database.close()
    expect(row).toEqual({ value: 1 })
  })

  it('names the application id after the bytes hfs1', () => {
    expect(Buffer.from(APPLICATION_ID.toString(16), 'hex').toString('latin1')).toBe('hfs1')
  })

  it('runs no script on a file that is at this release already', () => {
    opened().close()
    const seen: string[] = []
    openDatabase(
      standInEngine((sql, phase) => void (phase === 'exec' ? seen.push(sql) : undefined)),
      { path: file(), busyTimeoutMs: 500, synchronous: 'normal' },
      () => 0
    ).close()
    expect(seen.filter((sql) => sql.includes('CREATE TABLE') || sql.includes('user_version ='))).toEqual([])
  })

  it('runs each script this release has above the schema of the file, and records its number', () => {
    opened().close()
    opened([MIGRATIONS[0], 'CREATE TABLE extra (note TEXT) STRICT']).close()
    expect(schemaOf()).toEqual({
      application_id: 1751544625,
      user_version: 2,
      tables: ['audit', 'counters', 'documents', 'extra', 'jobs', 'kv', 'meta'],
    })
  })

  it('SQ-10 leaves the schema where it was when a script fails', () => {
    opened().close()
    thrownBy(() => opened([MIGRATIONS[0], 'CREATE TABLE extra (note TEXT) STRICT; THIS IS NO STATEMENT']))
    expect(schemaOf()).toEqual({
      application_id: 1751544625,
      user_version: 1,
      tables: ['audit', 'counters', 'documents', 'jobs', 'kv', 'meta'],
    })
  })

  it('SQ-10 leaves a new file empty when its first script fails', () => {
    thrownBy(() => opened(['CREATE TABLE first (note TEXT) STRICT; THIS IS NO STATEMENT']))
    expect(schemaOf()).toEqual({ application_id: 0, user_version: 0, tables: [] })
  })

  it('SQ-10 fails the open with the result of the engine, and leaves nothing beside the file', () => {
    opened().close()
    const failure = thrownBy(() => opened([MIGRATIONS[0], 'THIS IS NO STATEMENT']))
    expect({ failure, files: readdirSync(directory.path) }).toEqual({
      failure: { code: 'ERR_STORE_SQLITE_OPEN_FAILED', message: `The database file could not be opened: ${file()}. (SQLite result 1)` },
      files: ['store.db'],
    })
  })

  it('SQ-38 opens a file of a later schema that this release can still read, and runs no script on it', async () => {
    opened().close()
    withHandle(file(), (handle) => handle.exec('PRAGMA user_version = 2; CREATE TABLE later (note TEXT) STRICT'))
    const { stores } = openTempStores(directory.path)
    await stores.keyValue.set('acme', 'kept', new Uint8Array([7]))
    const read = await stores.keyValue.get('acme', 'kept')
    await stores.close()
    expect({ value: [...(read?.value ?? [])], schema: schemaOf() }).toEqual({
      value: [7],
      schema: { application_id: 1751544625, user_version: 2, tables: ['audit', 'counters', 'documents', 'jobs', 'kv', 'later', 'meta'] },
    })
  })

  it('SQ-38 refuses a file whose readable_from is above the schema of this release', () => {
    opened().close()
    withHandle(file(), (handle) => handle.exec("PRAGMA user_version = 2; UPDATE meta SET value = 2 WHERE name = 'readable_from'"))
    expect(thrownBy(() => opened())).toEqual({
      code: 'ERR_STORE_SQLITE_SCHEMA_NEWER',
      message: `The database was changed by a newer release in a way this one cannot read (readable from schema 2, this release is schema 1): ${file()}.`,
    })
  })

  it('opens a file whose readable_from is at the schema of this release', () => {
    opened().close()
    opened([MIGRATIONS[0], "UPDATE meta SET value = 2 WHERE name = 'readable_from'"]).close()
    expect(thrownBy(() => opened([MIGRATIONS[0], 'SELECT 1']).close())).toBeNull()
  })

  it('opens a file of the stores whose meta table holds no readable_from row', () => {
    opened().close()
    withHandle(file(), (handle) => handle.exec('DELETE FROM meta'))
    expect(thrownBy(() => opened().close())).toBeNull()
  })

  it('refuses, inside its own transaction, a file that another application filled after the check of the open', () => {
    withHandle(file(), (handle) => handle.exec('PRAGMA application_id = 9; CREATE TABLE notes (body TEXT)'))
    expect(thrownBy(() => withHandle(file(), (handle) => migrate(handle as unknown as SqliteDatabase, file(), MIGRATIONS)))).toEqual({
      code: 'ERR_STORE_SQLITE_FOREIGN_FILE',
      message: `The file is a database this package did not create: ${file()}.`,
    })
  })
})

describe('openDatabase, statements', () => {
  it('prepares a statement once per handle and reuses it', () => {
    const prepared: string[] = []
    const database = openDatabase(
      standInEngine((sql, phase) => void (phase === 'prepare' ? prepared.push(sql) : undefined)),
      { path: file(), busyTimeoutMs: 500, synchronous: 'normal' },
      () => 0
    )
    database.get('SELECT value FROM meta WHERE name = ?1', 'readable_from')
    database.get('SELECT value FROM meta WHERE name = ?1', 'other')
    database.all('SELECT value FROM meta WHERE name = ?1', 'readable_from')
    database.close()
    expect(prepared.filter((sql) => sql === 'SELECT value FROM meta WHERE name = ?1')).toHaveLength(1)
  })

  it('reads the first row, every row, and the count of changed rows', () => {
    const database = opened()
    const read = {
      changed: database.run("INSERT INTO meta (name, value) VALUES ('one', 1), ('two', 2)"),
      first: database.get('SELECT name FROM meta ORDER BY name LIMIT 1'),
      none: database.get("SELECT name FROM meta WHERE name = 'three'"),
      every: database.all('SELECT name FROM meta ORDER BY name'),
    }
    database.close()
    expect(read).toEqual({
      changed: 2,
      first: { name: 'one' },
      none: undefined,
      every: [{ name: 'one' }, { name: 'readable_from' }, { name: 'two' }],
    })
  })

  it('floors the clock to a whole millisecond', () => {
    const database = opened(MIGRATIONS, () => 1700000000000.9)
    const now = database.now()
    database.close()
    expect(now).toBe(1700000000000)
  })

  it('is frozen', () => {
    const database = opened()
    database.close()
    expect(Object.isFrozen(database)).toBe(true)
  })
})

describe('openDatabase, transactions', () => {
  it('keeps what a transaction wrote when its verdict commits', () => {
    const database = opened()
    const result = database.transaction(() => kept(database.run("INSERT INTO meta (name, value) VALUES ('kept', 1)")))
    const row = database.get("SELECT value FROM meta WHERE name = 'kept'")
    database.close()
    expect({ result, row }).toEqual({ result: 1, row: { value: 1 } })
  })

  it('undoes what a transaction wrote when its verdict rolls back, and still answers', () => {
    const database = opened()
    const result = database.transaction(() => undone(database.run("INSERT INTO meta (name, value) VALUES ('undone', 1)")))
    const row = database.get("SELECT value FROM meta WHERE name = 'undone'")
    database.close()
    expect({ result, row }).toEqual({ result: 1, row: undefined })
  })

  it('SQ-30 leaves no transaction open after a statement threw inside one', () => {
    const database = opened()
    const first = thrownCode(() =>
      database.transaction(() => kept(database.run("INSERT INTO meta (name, value) VALUES ('readable_from', 2)")))
    )
    const second = database.transaction(() => kept(database.run("INSERT INTO meta (name, value) VALUES ('after', 1)")))
    database.close()
    expect({ first, second }).toEqual({ first: 'store-failed', second: 1 })
  })

  it('SQ-30 undoes what a transaction wrote before its statement threw', () => {
    const database = opened()
    thrownCode(() =>
      database.transaction(() => {
        database.run("INSERT INTO meta (name, value) VALUES ('before', 1)")
        return kept(database.run("INSERT INTO meta (name, value) VALUES ('readable_from', 2)"))
      })
    )
    const row = database.get("SELECT value FROM meta WHERE name = 'before'")
    database.close()
    expect(row).toBeUndefined()
  })

  it('SQ-30 lets the next operation of the stores succeed after one failed inside its transaction', async () => {
    let failing = true
    const { stores } = openTempStores(
      directory.path,
      {},
      {
        load: () =>
          standInEngine((sql, phase) => {
            if (failing && phase === 'run' && sql.startsWith('INSERT INTO audit')) {
              throw engineError(13)
            }
          }),
      }
    )
    const first = await codeOf(stores.audit.append('acme', { action: 'push', actor: null }))
    failing = false
    const second = await stores.audit.append('acme', { action: 'push', actor: null })
    await stores.close()
    expect({ first, id: second.id }).toEqual({ first: 'store-full', id: '1' })
  })

  it('passes on what a body threw that is no failure of the engine as store-failed, after rolling back', () => {
    const database = opened()
    const code = thrownCode(() =>
      database.transaction(() => {
        database.run("INSERT INTO meta (name, value) VALUES ('before', 1)")
        throw new RangeError('a mistake of the caller')
      })
    )
    const row = database.get("SELECT value FROM meta WHERE name = 'before'")
    database.close()
    expect({ code, row }).toEqual({ code: 'store-failed', row: undefined })
  })
})

describe('nextOfCounter', () => {
  it('counts from 1 for each tenant and each name by itself', () => {
    const database = opened()
    const drawn = database.transaction(() =>
      kept([
        nextOfCounter(database, 'acme', 'audit'),
        nextOfCounter(database, 'acme', 'audit'),
        nextOfCounter(database, 'globex', 'audit'),
        nextOfCounter(database, 'acme', 'jobs'),
        nextOfCounter(database, 'acme', 'audit'),
      ])
    )
    database.close()
    expect(drawn).toEqual([1, 2, 1, 1, 3])
  })

  it('gives a value back when the transaction that drew it is rolled back', () => {
    const database = opened()
    database.transaction(() => kept(nextOfCounter(database, 'acme', 'metadata')))
    database.transaction(() => undone(nextOfCounter(database, 'acme', 'metadata')))
    const next = database.transaction(() => kept(nextOfCounter(database, 'acme', 'metadata')))
    database.close()
    expect(next).toBe(2)
  })
})

describe('openDatabase, the end', () => {
  it.each([
    ['run', (database: Database) => database.run('DELETE FROM kv')],
    ['get', (database: Database) => database.get('SELECT 1 AS one')],
    ['all', (database: Database) => database.all('SELECT 1 AS one')],
    ['transaction', (database: Database) => database.transaction(() => kept(null))],
  ])('refuses %s with store-closed once it is ended, while the handle is still open', (_name, access) => {
    const database = opened()
    database.end()
    const code = thrownCode(() => access(database))
    database.close()
    expect(code).toBe('store-closed')
  })

  it('refuses every access with store-closed once the handle is closed', () => {
    const database = opened()
    database.close()
    expect(thrownCode(() => database.get('SELECT 1 AS one'))).toBe('store-closed')
  })

  it('leaves no -wal or -shm file once the handle is closed', () => {
    const database = opened()
    database.run("INSERT INTO meta (name, value) VALUES ('written', 1)")
    database.close()
    expect(readdirSync(directory.path)).toEqual(['store.db'])
  })

  it('reports a handle that will not close as store-failed', () => {
    const database = openDatabase(
      standInEngine((_sql, phase) => {
        if (phase === 'close') {
          throw engineError(5)
        }
      }),
      { path: file(), busyTimeoutMs: 500, synchronous: 'normal' },
      () => 0
    )
    expect(thrownCode(() => database.close())).toBe('store-failed')
  })
})
