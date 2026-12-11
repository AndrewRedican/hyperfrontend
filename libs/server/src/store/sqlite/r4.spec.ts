import type { DatabaseSync } from 'node:sqlite'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { HOLD_WRITE_LOCK, startChild } from './__test-utils__/child-process'
import { engine, plainHandle, withHandle } from './__test-utils__/temp-stores'
import { MIGRATIONS } from './schema'

const directory = useTempDir({ prefix: 'hf-sqlite-r4-' })

const TABLE = 'CREATE TABLE entries (key TEXT PRIMARY KEY, value BLOB NOT NULL, version INTEGER NOT NULL, expires_at INTEGER) STRICT'

const AUDIT_COLUMNS = 'seq, created_at, action, actor_issuer, actor_subject, actor_tenant, actor_kind, actor_id, actor_via, target, detail'

/**
 * Names a file of the running test.
 *
 * @param name - What the file is called inside the directory.
 * @returns The path below the test's directory.
 */
const file = (name = 'store.db'): string => join(directory.path, name)

/**
 * Opens the file of the running test in write-ahead logging with the table of the probe.
 *
 * @returns The handle, which the test closes.
 */
const opened = (): DatabaseSync => {
  const handle = plainHandle(file())
  handle.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; ${TABLE}`)
  return handle
}

/**
 * Reads what a call of the engine threw.
 *
 * @param call - The call under test.
 * @returns The code and the result of the thrown error, or `null` when nothing was thrown.
 */
const engineThrew = (call: () => unknown): { code: unknown; errcode: unknown } | null => {
  try {
    call()
  } catch (error) {
    const { code, errcode } = error as { code?: unknown; errcode?: unknown }
    return { code, errcode }
  }
  return null
}

/**
 * Runs a script on the engine in a second process, to its end.
 *
 * @param script - The script, which reads the database file as its first argument.
 * @returns The exit code and what the process printed, trimmed.
 */
const inSecondProcess = (script: string): { status: number | null; stdout: string; stderr: string } => {
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', script, file()], { encoding: 'utf8' })
  return { status, stdout: stdout.trim(), stderr: stderr.trim() }
}

describe('node:sqlite on this platform, as the stores rely on it', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it('R4-1 writes nothing to standard error when a process imports it', () => {
    expect(inSecondProcess("import 'node:sqlite'")).toEqual({ status: 0, stdout: '', stderr: '' })
  })

  it('R4-2 answers wal to the journal statement', () => {
    expect(withHandle(file(), (handle) => handle.prepare('PRAGMA journal_mode = WAL').get())).toEqual({ journal_mode: 'wal' })
  })

  it('R4-3 refuses a value of the wrong type in a STRICT table with ERR_SQLITE_ERROR and result 3091', () => {
    const handle = opened()
    const refusal = engineThrew(() => handle.exec("INSERT INTO entries (key, value, version) VALUES ('a', x'00', 'text')"))
    handle.close()
    expect(refusal).toEqual({ code: 'ERR_SQLITE_ERROR', errcode: 3091 })
  })

  it('R4-4 gives a blob back as a Uint8Array of the same bytes', () => {
    const handle = opened()
    handle.prepare('INSERT INTO entries (key, value, version) VALUES (?1, ?2, 1)').run('a', new Uint8Array([0, 1, 254, 255]))
    const value = handle.prepare('SELECT value FROM entries WHERE key = ?1').get('a')?.['value']
    handle.close()
    expect({ isBytes: value instanceof Uint8Array, bytes: [...(value as Uint8Array)] }).toEqual({ isBytes: true, bytes: [0, 1, 254, 255] })
  })

  it('R4-4 gives a blob of zero bytes back as zero bytes, not as NULL', () => {
    const handle = opened()
    handle.prepare('INSERT INTO entries (key, value, version) VALUES (?1, ?2, 1)').run('empty', new Uint8Array(0))
    const row = handle.prepare('SELECT typeof(value) AS type, length(value) AS bytes FROM entries').get()
    handle.close()
    expect(row).toEqual({ type: 'blob', bytes: 0 })
  })

  it('R4-5 gives an integer back as a number, NULL as null, and no row as undefined', () => {
    const handle = opened()
    handle
      .prepare('INSERT INTO entries (key, value, version, expires_at) VALUES (?1, ?2, ?3, ?4)')
      .run('a', new Uint8Array(1), 1700000000000, null)
    const row = handle.prepare('SELECT version, expires_at FROM entries WHERE key = ?1').get('a')
    const none = handle.prepare('SELECT version FROM entries WHERE key = ?1').get('missing')
    handle.close()
    expect({ row, none }).toEqual({ row: { version: 1700000000000, expires_at: null }, none: undefined })
  })

  it('R4-6 reports the rows a statement changed, which is how a compare-and-set is read', () => {
    const handle = opened()
    handle.prepare('INSERT INTO entries (key, value, version) VALUES (?1, ?2, 1)').run('a', new Uint8Array(1))
    const swap = handle.prepare('UPDATE entries SET version = version + 1 WHERE key = ?1 AND version = ?2')
    const changes = [swap.run('a', 1).changes, swap.run('a', 1).changes]
    handle.close()
    expect(changes).toEqual([1, 0])
  })

  it('R4-7 throws ERR_OUT_OF_RANGE for an integer past 2^53 unless the statement reads big integers', () => {
    const handle = plainHandle(file())
    const statement = handle.prepare('SELECT 9007199254740993 AS past')
    const refusal = engineThrew(() => statement.get())
    statement.setReadBigInts(true)
    const read = statement.get()?.['past']
    handle.close()
    expect({ refusal, read }).toEqual({ refusal: { code: 'ERR_OUT_OF_RANGE', errcode: undefined }, read: 9007199254740993n })
  })

  it('R4-8 undoes a BEGIN IMMEDIATE with ROLLBACK, and is in no transaction after it', () => {
    const handle = opened()
    handle.exec('BEGIN IMMEDIATE')
    handle.prepare('INSERT INTO entries (key, value, version) VALUES (?1, ?2, 1)').run('a', new Uint8Array(1))
    const during = handle.isTransaction
    handle.exec('ROLLBACK')
    const after = { isTransaction: handle.isTransaction, ...handle.prepare('SELECT count(*) AS rows FROM entries').get() }
    handle.close()
    expect({ during, after }).toEqual({ during: true, after: { isTransaction: false, rows: 0 } })
  })

  it('R4-9 reads 0 for a user_version that was set inside a transaction that rolled back', () => {
    const handle = opened()
    handle.exec('BEGIN IMMEDIATE; PRAGMA user_version = 7; ROLLBACK')
    const version = handle.prepare('PRAGMA user_version').get()
    handle.close()
    expect(version).toEqual({ user_version: 0 })
  })

  it('R4-10 returns the rows of an UPDATE and of a DELETE that say RETURNING', () => {
    const handle = opened()
    const insert = handle.prepare('INSERT INTO entries (key, value, version) VALUES (?1, ?2, 1)')
    insert.run('a', new Uint8Array(1))
    insert.run('b', new Uint8Array(1))
    const updated = handle.prepare('UPDATE entries SET version = 2 RETURNING key, version').all()
    const deleted = handle.prepare('DELETE FROM entries WHERE key = ?1 RETURNING key, version').get('a')
    handle.close()
    expect({ updated: updated.map((row) => row['key']).sort(), deleted }).toEqual({
      updated: ['a', 'b'],
      deleted: { key: 'a', version: 2 },
    })
  })

  it('R4-11 matches A/2 with LIKE a/%, and not with the range the stores list by', () => {
    const handle = opened()
    const insert = handle.prepare('INSERT INTO entries (key, value, version) VALUES (?1, ?2, 1)')
    for (const key of ['a/1', 'A/2', 'a_3']) {
      insert.run(key, new Uint8Array(1))
    }
    const like = handle.prepare("SELECT key FROM entries WHERE key LIKE 'a/%' ORDER BY key").all()
    const range = handle.prepare('SELECT key FROM entries WHERE key >= ?1 AND key < ?1 || char(127) ORDER BY key').all('a/')
    handle.close()
    expect({ like: like.map((row) => row['key']), range: range.map((row) => row['key']) }).toEqual({ like: ['A/2', 'a/1'], range: ['a/1'] })
  })

  it('R4-12 writes a complete copy with VACUUM INTO, the target bound as a parameter', () => {
    const handle = opened()
    const insert = handle.prepare('INSERT INTO entries (key, value, version) VALUES (?1, ?2, 1)')
    handle.exec('BEGIN')
    for (let index = 0; index < 2000; index += 1) {
      insert.run(`key-${index}`, new Uint8Array(64))
    }
    handle.exec('COMMIT')
    handle.prepare('VACUUM INTO ?1').run(file('copy.db'))
    handle.close()
    expect(
      withHandle(file('copy.db'), (copy) => copy.prepare('SELECT count(*) AS rows, sum(length(value)) AS bytes FROM entries').get())
    ).toEqual({
      rows: 2000,
      bytes: 128000,
    })
  })

  it('R4-12 refuses a target of VACUUM INTO that exists', () => {
    const handle = opened()
    handle.prepare('VACUUM INTO ?1').run(file('copy.db'))
    const refusal = engineThrew(() => handle.prepare('VACUUM INTO ?1').run(file('copy.db')))
    handle.close()
    expect(refusal).toEqual({ code: 'ERR_SQLITE_ERROR', errcode: 1 })
  })

  it('R4-13 refuses a write through a handle opened read-only with result 8', () => {
    opened().close()
    const { DatabaseSync: Database } = engine()
    const readOnly = new Database(file(), { readOnly: true })
    const refusal = engineThrew(() => readOnly.exec('DELETE FROM entries'))
    readOnly.close()
    expect(refusal).toEqual({ code: 'ERR_SQLITE_ERROR', errcode: 8 })
  })

  it('R4-17 throws ERR_INVALID_STATE for a statement used after close(), and for a second close()', () => {
    const handle = opened()
    handle.close()
    expect([
      engineThrew(() => handle.prepare('SELECT 1')),
      engineThrew(() => handle.exec('SELECT 1')),
      engineThrew(() => handle.close()),
    ]).toEqual([
      { code: 'ERR_INVALID_STATE', errcode: undefined },
      { code: 'ERR_INVALID_STATE', errcode: undefined },
      { code: 'ERR_INVALID_STATE', errcode: undefined },
    ])
  })

  it('R4-18 leaves no -wal and no -shm file after close(), with prepared statements still referenced', () => {
    const handle = opened()
    const insert = handle.prepare('INSERT INTO entries (key, value, version) VALUES (?1, ?2, 1)')
    insert.run('a', new Uint8Array(1))
    const whileOpen = readdirSync(directory.path).sort()
    handle.close()
    expect({ whileOpen, after: readdirSync(directory.path), stillHeld: typeof insert.run }).toEqual({
      whileOpen: ['store.db', 'store.db-shm', 'store.db-wal'],
      after: ['store.db'],
      stillHeld: 'function',
    })
  })

  it('R4-19 lets the directory be removed by one rmSync right after close()', () => {
    const root = join(directory.path, 'data')
    mkdirSync(root)
    const handle = plainHandle(join(root, 'store.db'))
    handle.exec(`PRAGMA journal_mode = WAL; ${TABLE}; INSERT INTO entries (key, value, version) VALUES ('a', x'00', 1)`)
    handle.close()
    rmSync(root, { recursive: true })
    expect(existsSync(root)).toBe(false)
  })

  it('R4-21 walks the primary key for a filtered audit read with the full column list, and the index once the query names it', () => {
    const handle = plainHandle(file())
    handle.exec(MIGRATIONS[0])
    const filtered = "WHERE tenant = 'acme' AND target = 'clock' ORDER BY seq DESC LIMIT 51"
    const plans = [
      handle.prepare(`EXPLAIN QUERY PLAN SELECT ${AUDIT_COLUMNS} FROM audit ${filtered}`).all(),
      handle.prepare(`EXPLAIN QUERY PLAN SELECT ${AUDIT_COLUMNS} FROM audit INDEXED BY audit_target ${filtered}`).all(),
    ]
    handle.close()
    expect(plans.map((plan) => plan.map((step) => step['detail']))).toEqual([
      ['SEARCH audit USING PRIMARY KEY (tenant=?)'],
      ['SEARCH audit USING INDEX audit_target (tenant=? AND target=?)'],
    ])
  })
})

describe('node:sqlite with two processes on one file', () => {
  it('R4-14 lets a second process read the committed rows while the first holds a write transaction', () => {
    const handle = opened()
    const insert = handle.prepare('INSERT INTO entries (key, value, version) VALUES (?1, ?2, 1)')
    insert.run('committed', new Uint8Array(1))
    handle.exec('BEGIN IMMEDIATE')
    insert.run('held', new Uint8Array(1))
    const reader = inSecondProcess(
      "import { DatabaseSync } from 'node:sqlite'; const d = new DatabaseSync(process.argv[1]); console.log(d.prepare('SELECT key FROM entries').all().map((row) => row.key).join(','))"
    )
    handle.exec('COMMIT')
    handle.close()
    expect(reader).toEqual({ status: 0, stdout: 'committed', stderr: '' })
  })

  it('R4-15 refuses a second process the write lock with result 5, after its busy timeout and not before', () => {
    const handle = opened()
    handle.exec('BEGIN IMMEDIATE')
    handle.prepare('INSERT INTO entries (key, value, version) VALUES (?1, ?2, 1)').run('held', new Uint8Array(1))
    const writer = inSecondProcess(
      "import { DatabaseSync } from 'node:sqlite'; const d = new DatabaseSync(process.argv[1]); d.exec('PRAGMA busy_timeout = 300'); const started = performance.now(); try { d.exec('BEGIN IMMEDIATE'); console.log('acquired') } catch (error) { console.log(JSON.stringify({ code: error.code, errcode: error.errcode, waited: performance.now() - started >= 290 })) }"
    )
    handle.exec('COMMIT')
    handle.close()
    expect({ ...writer, stdout: JSON.parse(writer.stdout) as unknown }).toEqual({
      status: 0,
      stdout: { code: 'ERR_SQLITE_ERROR', errcode: 5, waited: true },
      stderr: '',
    })
  })

  it('R4-16 lets the second process write once the first has committed, and shows the first its row', () => {
    const handle = opened()
    handle.exec('BEGIN IMMEDIATE')
    handle.prepare('INSERT INTO entries (key, value, version) VALUES (?1, ?2, 1)').run('held', new Uint8Array(1))
    handle.exec('COMMIT')
    const writer = inSecondProcess(
      "import { DatabaseSync } from 'node:sqlite'; const d = new DatabaseSync(process.argv[1]); d.exec('PRAGMA busy_timeout = 300'); d.exec(\"BEGIN IMMEDIATE; INSERT INTO entries (key, value, version) VALUES ('child', x'01', 1); COMMIT\"); console.log('wrote')"
    )
    const seen = handle.prepare('SELECT key FROM entries ORDER BY key').all()
    handle.close()
    expect({ writer, seen: seen.map((row) => row['key']) }).toEqual({
      writer: { status: 0, stdout: 'wrote', stderr: '' },
      seen: ['child', 'held'],
    })
  })

  it('R4-20 throws result 5 for the journal statement without waiting while a second process writes to the new file, and answers wal when repeated', async () => {
    const busyTimeoutMs = 5000
    const child = startChild(HOLD_WRITE_LOCK, [file(), '', 'CREATE TABLE first (note TEXT)'])
    await child.line()
    const handle = plainHandle(file())
    handle.exec(`PRAGMA busy_timeout = ${busyTimeoutMs}`)
    const started = performance.now()
    const refusal = engineThrew(() => handle.prepare('PRAGMA journal_mode = WAL').get())
    const waitedMs = performance.now() - started
    child.send('commit')
    await child.line()
    await child.ended
    const repeated = handle.prepare('PRAGMA journal_mode = WAL').get()
    handle.close()
    // how: the child holds its lock until it is told to commit, after the statement returned, so a statement that waited would have waited out the whole busy timeout
    expect({ refusal, withoutWaiting: waitedMs < busyTimeoutMs, repeated }).toEqual({
      refusal: { code: 'ERR_SQLITE_ERROR', errcode: 5 },
      withoutWaiting: true,
      repeated: { journal_mode: 'wal' },
    })
  })
})
