import type { Intercept } from './__test-utils__/stand-in-engine'
import type { SqliteDatabase, SqliteModule } from './driver'
import type { OpenSettings } from './open'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { engineError, standInEngine, thrownBy } from './__test-utils__/stand-in-engine'
import { engine, withHandle } from './__test-utils__/temp-stores'
import { foreignFile, isForeignFile, openFailure, openFile, resultCode } from './open'
import { openSqliteStores } from './stores'

const directory = useTempDir({ prefix: 'hf-sqlite-open-' })

const REAL = (): SqliteModule => engine() as unknown as SqliteModule

/**
 * Names the database file of the running test.
 *
 * @returns The path below the test's directory.
 */
const file = (): string => join(directory.path, 'store.db')

/**
 * Builds the settings of an open.
 *
 * @param busyTimeoutMs - How long a statement waits for another process, in milliseconds.
 * @param synchronous - The flush setting.
 * @returns The settings, for the file of the running test.
 */
const settings = (busyTimeoutMs = 500, synchronous: 'normal' | 'full' = 'normal'): OpenSettings => ({
  path: file(),
  busyTimeoutMs,
  synchronous,
})

/**
 * Opens the file of the running test through a stand-in engine, with a migration that does nothing.
 *
 * @param intercept - What the stand-in does with each call.
 * @param now - The clock of the open.
 * @returns The handle.
 */
const openWith = (intercept: Intercept, now: () => number = () => 0): SqliteDatabase =>
  openFile(standInEngine(intercept), settings(), now, () => undefined)

/**
 * Writes a database another application created: one table, another application id, the journal mode a new file has.
 *
 * @param applicationId - The id in the file's header.
 */
const writeForeign = (applicationId: number): void => {
  withHandle(file(), (handle) => handle.exec(`PRAGMA application_id = ${applicationId}; CREATE TABLE notes (body TEXT)`))
}

describe('openFile, the order of the open', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it('runs the steps in their fixed order: the busy timeout, the check of the file in one read transaction, the journal, the flush setting, the migration', () => {
    const seen: string[] = []
    const handle = openFile(
      standInEngine((sql, phase) => void (phase === 'prepare' ? undefined : seen.push(sql))),
      settings(250, 'full'),
      () => 0,
      () => void seen.push('migrate')
    )
    handle.close()
    expect(seen).toEqual([
      'PRAGMA busy_timeout = 250',
      'BEGIN',
      'SELECT 1 AS present FROM sqlite_schema LIMIT 1',
      'PRAGMA application_id',
      'COMMIT',
      'PRAGMA journal_mode = WAL',
      'PRAGMA synchronous = FULL',
      'migrate',
      'PRAGMA busy_timeout = 250',
      'close',
    ])
  })

  it('puts a new file in write-ahead logging', () => {
    const handle = openFile(REAL(), settings(), Date.now, () => undefined)
    const mode = handle.prepare('PRAGMA journal_mode').get()
    handle.close()
    expect(mode).toEqual({ journal_mode: 'wal' })
  })

  it.each([
    ['normal', 1],
    ['full', 2],
  ] as const)('sets the flush setting %s', (synchronous, level) => {
    const handle = openFile(REAL(), settings(500, synchronous), Date.now, () => undefined)
    const read = handle.prepare('PRAGMA synchronous').get()
    handle.close()
    expect(read).toEqual({ synchronous: level })
  })

  it('opens an empty file that exists already', () => {
    writeFileSync(file(), '')
    const handle = openFile(REAL(), settings(), Date.now, () => undefined)
    handle.close()
    expect(withHandle(file(), (plain) => plain.prepare('PRAGMA journal_mode').get())).toEqual({ journal_mode: 'wal' })
  })

  it('N8 waits for another process for a tenth of a second while it opens with a busy timeout of 0, and not at all afterwards', () => {
    const seen: string[] = []
    const handle = openFile(
      standInEngine((sql, phase) => void (phase === 'exec' && sql.includes('busy_timeout') ? seen.push(sql) : undefined)),
      settings(0),
      () => 0,
      () => undefined
    )
    const after = handle.prepare('PRAGMA busy_timeout').get()
    handle.close()
    expect({ seen, after }).toEqual({ seen: ['PRAGMA busy_timeout = 100', 'PRAGMA busy_timeout = 0'], after: { timeout: 0 } })
  })

  it('keeps a busy timeout above the floor as it is while it opens', () => {
    const seen: string[] = []
    openFile(
      standInEngine((sql, phase) => void (phase === 'exec' && sql.includes('busy_timeout') ? seen.push(sql) : undefined)),
      settings(2000),
      () => 0,
      () => undefined
    ).close()
    expect(seen).toEqual(['PRAGMA busy_timeout = 2000', 'PRAGMA busy_timeout = 2000'])
  })
})

describe('openFile, the journal statement', () => {
  it('SQ-36 opens when the journal statement throws result 5 twice and then answers wal', () => {
    let tries = 0
    openWith((sql, phase) => {
      if (phase === 'run' && sql === 'PRAGMA journal_mode = WAL') {
        tries += 1
        if (tries < 3) {
          throw engineError(5)
        }
      }
    }).close()
    expect(tries).toBe(3)
  })

  it('SQ-36 gives up once the busy timeout has passed on a clock that advances', () => {
    let tries = 0
    let now = 0
    const failure = thrownBy(() =>
      openWith(
        (sql, phase) => {
          if (phase === 'run' && sql === 'PRAGMA journal_mode = WAL') {
            tries += 1
            throw engineError(5)
          }
        },
        () => (now += 10) - 10
      )
    )
    expect({ tries, failure }).toEqual({
      tries: 50,
      failure: {
        code: 'ERR_STORE_SQLITE_OPEN_FAILED',
        message: `The database is held by another process: ${file()}. (SQLite result 5)`,
      },
    })
  })

  it('N8 repeats the journal statement for a tenth of a second with a busy timeout of 0', () => {
    let tries = 0
    let now = 0
    thrownBy(() =>
      openFile(
        standInEngine((sql, phase) => {
          if (phase === 'run' && sql === 'PRAGMA journal_mode = WAL') {
            tries += 1
            throw engineError(5)
          }
        }),
        settings(0),
        () => (now += 10) - 10,
        () => undefined
      )
    )
    expect(tries).toBe(10)
  })

  it('SQ-36 gives up after 100,000 tries on a clock that stands still', () => {
    const busy = engineError(5)
    let tries = 0
    thrownBy(() =>
      openWith((sql, phase) => {
        if (phase === 'run' && sql === 'PRAGMA journal_mode = WAL') {
          tries += 1
          throw busy
        }
      })
    )
    expect(tries).toBe(100000)
  })

  it('does not repeat the journal statement for a failure that is no held database', () => {
    let tries = 0
    thrownBy(() =>
      openWith((sql, phase) => {
        if (phase === 'run' && sql === 'PRAGMA journal_mode = WAL') {
          tries += 1
          throw engineError(14)
        }
      })
    )
    expect(tries).toBe(1)
  })

  it.each([
    ['another journal mode', { journal_mode: 'delete' }],
    ['no row', null],
  ])('SQ-4 refuses a volume whose journal statement answers %s', (_name, answer) => {
    const failure = thrownBy(() => openWith((sql, phase) => (phase === 'run' && sql === 'PRAGMA journal_mode = WAL' ? answer : undefined)))
    expect(failure).toEqual({
      code: 'ERR_STORE_SQLITE_WAL_UNAVAILABLE',
      message: `The database file is on a volume without write-ahead logging, such as a network share: ${file()}.`,
    })
  })
})

describe('openFile, a file that is refused', () => {
  it('SQ-3 refuses a database of another application with the written sentence', () => {
    writeForeign(42)
    expect(thrownBy(() => openSqliteStores({ path: file() }))).toEqual({
      code: 'ERR_STORE_SQLITE_FOREIGN_FILE',
      message: `The file is a database this package did not create: ${file()}.`,
    })
  })

  it('refuses a database that holds tables and no application id', () => {
    writeForeign(0)
    expect(thrownBy(() => openSqliteStores({ path: file() }))?.code).toBe('ERR_STORE_SQLITE_FOREIGN_FILE')
  })

  it('SQ-33 leaves a foreign database in its own journal mode, with no -wal or -shm file beside it', () => {
    writeForeign(42)
    thrownBy(() => openSqliteStores({ path: file() }))
    expect({
      mode: withHandle(file(), (handle) => handle.prepare('PRAGMA journal_mode').get()),
      files: readdirSync(directory.path),
    }).toEqual({ mode: { journal_mode: 'delete' }, files: ['store.db'] })
  })

  it('SQ-33 changes nothing of a foreign database', () => {
    writeForeign(42)
    const before = readFileSync(file())
    thrownBy(() => openSqliteStores({ path: file() }))
    expect(readFileSync(file()).equals(before)).toBe(true)
  })

  it('SQ-34 refuses a file that is no database with its sentence and result 26', () => {
    writeFileSync(file(), 'plain text that is long enough to be read as a page and is no database header at all '.repeat(16))
    expect(thrownBy(() => openSqliteStores({ path: file() }))).toEqual({
      code: 'ERR_STORE_SQLITE_OPEN_FAILED',
      message: `The file is not a database: ${file()}. (SQLite result 26)`,
    })
  })

  it('SQ-34 leaves a file that is no database as it was, with nothing beside it', () => {
    const text = 'plain text that is long enough to be read as a page and is no database header at all '.repeat(16)
    writeFileSync(file(), text)
    thrownBy(() => openSqliteStores({ path: file() }))
    expect({ text: readFileSync(file(), 'utf8'), files: readdirSync(directory.path) }).toEqual({ text, files: ['store.db'] })
  })

  it('SQ-6 refuses a path in a directory that is not there, with the result of the engine', () => {
    const path = join(directory.path, 'missing', 'store.db')
    expect(thrownBy(() => openSqliteStores({ path }))).toEqual({
      code: 'ERR_STORE_SQLITE_OPEN_FAILED',
      message: `The database file could not be opened: ${path}. (SQLite result 14)`,
    })
  })

  it('SQ-5 refuses a file a newer release changed in a way this one cannot read', async () => {
    await openSqliteStores({ path: file() }).close()
    withHandle(file(), (handle) => handle.exec("UPDATE meta SET value = 2 WHERE name = 'readable_from'"))
    expect(thrownBy(() => openSqliteStores({ path: file() }))).toEqual({
      code: 'ERR_STORE_SQLITE_SCHEMA_NEWER',
      message: `The database was changed by a newer release in a way this one cannot read (readable from schema 2, this release is schema 1): ${file()}.`,
    })
  })

  it('leaves no -wal or -shm file beside a file it refused for its schema', async () => {
    await openSqliteStores({ path: file() }).close()
    withHandle(file(), (handle) => handle.exec("UPDATE meta SET value = 2 WHERE name = 'readable_from'"))
    thrownBy(() => openSqliteStores({ path: file() }))
    expect(readdirSync(directory.path)).toEqual(['store.db'])
  })
})

describe('openFile, the handle is closed before any throw', () => {
  it.each([
    ['the busy timeout', 'exec', 'PRAGMA busy_timeout = 500'],
    ['the start of the check of the file', 'exec', 'BEGIN'],
    ['the read of the tables', 'run', 'SELECT 1 AS present FROM sqlite_schema LIMIT 1'],
    ['the read of the application id', 'run', 'PRAGMA application_id'],
    ['the journal statement', 'run', 'PRAGMA journal_mode = WAL'],
    ['the flush setting', 'exec', 'PRAGMA synchronous = NORMAL'],
  ])('closes the handle when %s fails', (_name, failingPhase, failingSql) => {
    const seen: string[] = []
    thrownBy(() =>
      openWith((sql, phase) => {
        seen.push(sql)
        if (phase === failingPhase && sql === failingSql) {
          throw engineError(14)
        }
      })
    )
    expect(seen[seen.length - 1]).toBe('close')
  })

  it('SQ-35 words a migration whose BEGIN IMMEDIATE meets result 5 as a held database, after closing the handle', () => {
    const seen: string[] = []
    const failure = thrownBy(() =>
      openSqliteStores(
        { path: file() },
        {
          load: () =>
            standInEngine((sql, phase) => {
              seen.push(sql)
              if (phase === 'exec' && sql === 'BEGIN IMMEDIATE') {
                throw engineError(5)
              }
            }),
        }
      )
    )
    expect({ failure, last: seen[seen.length - 1], left: existsSync(`${file()}-wal`) }).toEqual({
      failure: {
        code: 'ERR_STORE_SQLITE_OPEN_FAILED',
        message: `The database is held by another process: ${file()}. (SQLite result 5)`,
      },
      last: 'close',
      left: false,
    })
  })

  it('throws the failure of the open when the handle will not close either', () => {
    const failure = thrownBy(() =>
      openWith((sql, phase) => {
        if (phase === 'exec' && sql === 'PRAGMA synchronous = NORMAL') {
          throw engineError(13)
        }
        if (phase === 'close') {
          throw engineError(1)
        }
      })
    )
    expect(failure).toEqual({
      code: 'ERR_STORE_SQLITE_OPEN_FAILED',
      message: `The database file could not be opened: ${file()}. (SQLite result 13)`,
    })
  })

  it('passes on an error of the open that the migration threw, after closing the handle', () => {
    const refusal = foreignFile(file())
    const seen: string[] = []
    let thrown: unknown = null
    try {
      openFile(
        standInEngine((sql) => void seen.push(sql)),
        settings(),
        () => 0,
        () => {
          throw refusal
        }
      )
    } catch (error) {
      thrown = error
    }
    expect({ same: thrown === refusal, last: seen[seen.length - 1] }).toEqual({ same: true, last: 'close' })
  })
})

describe('openFailure', () => {
  it.each([
    [26, 'The file is not a database'],
    [11, 'The file is not a database'],
    [5, 'The database is held by another process'],
    [6, 'The database is held by another process'],
    [14, 'The database file could not be opened'],
    [1, 'The database file could not be opened'],
  ])('words result %i as "%s" and appends the result', (result, sentence) => {
    expect(openFailure('/data/store.db', engineError(result)).message).toBe(`${sentence}: /data/store.db. (SQLite result ${result})`)
  })

  it('reads the result off the low byte of what the engine reports', () => {
    expect(openFailure('/data/store.db', engineError(261)).message).toBe(
      'The database is held by another process: /data/store.db. (SQLite result 5)'
    )
  })

  it('appends nothing for a failure that carries no result, and never the message of what was thrown', () => {
    expect(openFailure('/data/store.db', new TypeError('a private detail')).message).toBe(
      'The database file could not be opened: /data/store.db.'
    )
  })

  it('carries the code of a failed open', () => {
    expect(openFailure('/data/store.db', engineError(14)).code).toBe('ERR_STORE_SQLITE_OPEN_FAILED')
  })
})

describe('resultCode', () => {
  it.each([
    ['an error of the engine', engineError(5), 5],
    ['an extended result', engineError(3091), 19],
    ['an error without a result', new Error('plain'), null],
    ['a result that is no number', Object.assign(new Error('odd'), { errcode: '5' }), null],
    ['null', null, null],
    ['undefined', undefined, null],
  ])('reads %s', (_name, error, result) => {
    expect(resultCode(error)).toBe(result)
  })
})

describe('isForeignFile', () => {
  /**
   * Asks about a file inside a read transaction, as the open does.
   *
   * @returns Whether the file of the running test is another application's.
   */
  const asked = (): boolean =>
    withHandle(file(), (handle) => {
      handle.exec('BEGIN')
      const foreign = isForeignFile(handle as unknown as SqliteDatabase)
      handle.exec('COMMIT')
      return foreign
    })

  it('answers false for a new file', () => {
    expect(asked()).toBe(false)
  })

  it('answers true for a file with a table and another application id', () => {
    writeForeign(7)
    expect(asked()).toBe(true)
  })

  it('answers false for a file of the stores', async () => {
    await openSqliteStores({ path: file() }).close()
    expect(asked()).toBe(false)
  })

  it('answers false for a file with another application id and no table', () => {
    withHandle(file(), (handle) => handle.exec('PRAGMA application_id = 7'))
    expect(asked()).toBe(false)
  })
})
