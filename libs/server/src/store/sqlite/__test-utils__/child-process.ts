import { spawn } from 'node:child_process'
import { after, afterEach, beforeEach } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createPromise, promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** A second process on the database file, which runs a script of plain JavaScript on `node:sqlite` itself and talks in lines. */
export interface Child {
  /**
   * Waits for the next line the child prints.
   *
   * @returns The line without its line ending; a promise that rejects when the child ends before printing one.
   */
  line(): Promise<string>
  /**
   * Writes one line to the child's standard input.
   *
   * @param text - The line, without its line ending.
   */
  send(text: string): void
  /** Resolves with the exit code once the child has ended by its own script, and with `null` for one a hook had to end. */
  readonly ended: Promise<number | null>
}

/** A child that has not ended, as the hooks that end what a test leaves know it. */
interface Alive {
  /** Ends the process at once, whatever its script is doing. */
  kill(): void
  /** Resolves once the process has ended; it never rejects. */
  readonly gone: Promise<void>
}

// why: the stores open a file waiting five seconds for another process whatever busy timeout they were given, a floor their module keeps to itself; a child that waited less would lose to a migration that a loaded host takes longer over
const OPEN_WAIT_MS = 5000

// note: The children that have not ended, and those among them that were alive when a test began: a hook started those, so they are the file's to end.
const alive = createSet<Alive>()
const held = createSet<Alive>()

/**
 * Ends the children still alive that a filter picks, and waits until each has ended.
 *
 * @param pick - Tells whether a child is ended now.
 * @returns A promise that settles once every picked child has ended.
 */
async function endLeft(pick: (child: Alive) => boolean): Promise<void> {
  const left = [...alive].filter(pick)
  for (const child of left) child.kill()
  await promiseAll(left.map((child) => child.gone))
}

// why: a test that throws or times out before its child has ended leaves a process that holds the database file open, and one not yet released spins until a file appears; the open file keeps Windows from removing the test's directory, and the child's pipes keep the spec file's process from ever exiting
beforeEach(() => {
  for (const child of alive) held.add(child)
})
afterEach(() => endLeft((child) => !held.has(child)))
// why: a child a hook started is the file's own to end, and a test's leftover is still here when a hook of its suite threw first
after(() => endLeft(() => true))

// note: What every script starts with: the engine, the file to open and a way to tell the parent it is ready that does not wait for the event loop.
const PREAMBLE = `
import { existsSync, readFileSync, writeSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
const [file, go, ...rest] = process.argv.slice(1)
const say = (value) => writeSync(1, JSON.stringify(value) + '\\n')
const released = () => { say('ready'); while (!existsSync(go)) {} }
`

/** Opens the file, takes the write lock with a row of its own, says `held`, and commits when it is sent a line. */
export const HOLD_WRITE_LOCK = `${PREAMBLE}
const db = new DatabaseSync(file)
db.exec('BEGIN IMMEDIATE')
db.exec(rest[0])
say('held')
process.stdin.once('data', () => { db.exec('COMMIT'); db.close(); say('committed'); process.stdin.destroy() })
`

/** Waits for the release, then takes the entry `code` of the tenant `acme` in one statement and says whether it got it. It flushes as the stores do, so the process it races never waits for a flush of the disk the stores would not make. */
export const TAKE_ENTRY = `${PREAMBLE}
const db = new DatabaseSync(file)
db.exec('PRAGMA busy_timeout = 5000')
db.exec('PRAGMA synchronous = NORMAL')
released()
say(db.prepare("DELETE FROM kv WHERE tenant = 'acme' AND key = 'code' RETURNING value").get() !== undefined)
db.close()
`

/** Waits for the release, then writes the entry `claim` of the tenant `acme` from absent in one statement and says whether it did. It flushes as the stores do, so the process it races never waits for a flush of the disk the stores would not make. */
export const CLAIM_ENTRY = `${PREAMBLE}
const db = new DatabaseSync(file)
db.exec('PRAGMA busy_timeout = 5000')
db.exec('PRAGMA synchronous = NORMAL')
released()
say(db.prepare("INSERT INTO kv (tenant, key, value, created_at, expires_at) VALUES ('acme', 'claim', x'02', ?1, NULL) ON CONFLICT (tenant, key) DO UPDATE SET value = excluded.value, created_at = excluded.created_at, expires_at = excluded.expires_at WHERE kv.expires_at IS NOT NULL AND kv.expires_at <= ?1").run(Number(rest[0])).changes === 1)
db.close()
`

/** Waits for the release, then leases one due job of the queue `webhooks` inside a write transaction and says how many it got. It flushes as the stores do, so the process it races never waits for a flush of the disk the stores would not make. */
export const LEASE_JOB = `${PREAMBLE}
const db = new DatabaseSync(file)
db.exec('PRAGMA busy_timeout = 5000')
db.exec('PRAGMA synchronous = NORMAL')
released()
db.exec('BEGIN IMMEDIATE')
const leased = db.prepare("UPDATE jobs SET state = 'leased', lease_until = ?1 + 30000, attempts = attempts + 1, deliveries = deliveries + 1 WHERE seq IN (SELECT seq FROM jobs WHERE queue = 'webhooks' AND state = 'ready' AND run_at <= ?1 ORDER BY run_at, seq LIMIT 1) RETURNING seq").all(Number(rest[0]))
db.exec('COMMIT')
say(leased.length)
db.close()
`

/** Waits for the release, then appends audit records to the tenant `acme`, each with the next value of the tenant's counter, and says how many it wrote. It flushes as the stores do: two writers do not take turns, so the other process waits for this whole loop, and at the engine's own setting every commit would flush the disk, which on a slow one outlasts the five seconds the other waits. */
export const APPEND_RECORDS = `${PREAMBLE}
const db = new DatabaseSync(file)
db.exec('PRAGMA busy_timeout = 5000')
db.exec('PRAGMA synchronous = NORMAL')
const next = db.prepare("INSERT INTO counters (tenant, name, value) VALUES ('acme', 'audit', 1) ON CONFLICT (tenant, name) DO UPDATE SET value = value + 1 RETURNING value")
const insert = db.prepare("INSERT INTO audit (tenant, seq, created_at, action, target, detail) VALUES ('acme', ?1, ?2, 'push', 'child', '{}')")
released()
let written = 0
for (; written < Number(rest[0]); written += 1) {
  db.exec('BEGIN IMMEDIATE')
  insert.run(next.get().value, Number(rest[1]))
  db.exec('COMMIT')
}
say(written)
db.close()
`

/** Waits for the release, then opens the file as the stores do, step for step and with the wait of their open, with the schema script in the file it is handed, and says what it found and whether it ran the script. */
export const OPEN_AS_THE_STORES_DO = `${PREAMBLE}
released()
const db = new DatabaseSync(file)
db.exec('PRAGMA busy_timeout = ${OPEN_WAIT_MS}')
db.exec('BEGIN')
db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()
db.prepare('PRAGMA application_id').get()
db.exec('COMMIT')
let mode
for (let tries = 1; mode === undefined; tries += 1) {
  try { mode = db.prepare('PRAGMA journal_mode = WAL').get().journal_mode } catch (error) { if (error.errcode !== 5 || tries >= 100000) throw error }
}
db.exec('PRAGMA synchronous = NORMAL')
db.exec('BEGIN IMMEDIATE')
const ran = db.prepare('PRAGMA user_version').get().user_version === 0
if (ran) { db.exec(readFileSync(rest[0], 'utf8')); db.exec('PRAGMA user_version = 1') }
db.exec('COMMIT')
say({ mode, version: db.prepare('PRAGMA user_version').get().user_version, ran })
db.close()
`

/**
 * Starts a second process that runs a script on `node:sqlite` itself: an argument array, no shell and no loader. The child ends by its own script,
 * and is kept until it has ended so that a hook can end one a test leaves alive.
 *
 * @param script - The script, as text.
 * @param args - What the script reads after its own text: the database file, the file whose appearance releases it, then anything else.
 * @returns The child, as lines to wait for and a line to send.
 *
 * @example A process that holds the write lock until it is told to commit
 * ```typescript
 * const child = startChild(HOLD_WRITE_LOCK, [path, '', "INSERT INTO meta (name, value) VALUES ('held', 1)"])
 * await child.line() // '"held"'
 * child.send('commit')
 * await child.ended
 * ```
 */
export function startChild(script: string, args: readonly string[]): Child {
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, ...args], { stdio: ['pipe', 'pipe', 'inherit'] })
  const lines: string[] = []
  const waiting: [(line: string) => void, (error: Error) => void][] = []
  let buffered = ''
  let over = false
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    const parts = `${buffered}${chunk}`.split(/\r?\n/)
    buffered = parts.pop() as string
    for (const part of parts) {
      const next = waiting.shift()
      if (next === undefined) {
        lines.push(part)
      } else {
        next[0](part)
      }
    }
  })
  const ended = createPromise<number | null>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code) => {
      over = true
      waiting.splice(0).forEach(([, fail]) => fail(createError(`The child ended with code ${code} before it printed a line.`)))
      resolve(code)
    })
  })
  const started: Alive = {
    kill: () => void child.kill('SIGKILL'),
    // why: a child that could not be spawned has ended as well, and the hooks wait for the end, not for how it came
    gone: ended.then(
      () => undefined,
      () => undefined
    ),
  }
  alive.add(started)
  void started.gone.then(() => {
    alive.delete(started)
    held.delete(started)
  })
  return {
    line: () =>
      createPromise<string>((resolve, reject) => {
        const ready = lines.shift()
        if (ready !== undefined) {
          resolve(ready)
        } else if (over) {
          reject(createError('The child has ended.'))
        } else {
          waiting.push([resolve, reject])
        }
      }),
    send: (text) => void child.stdin.write(`${text}\n`),
    ended,
  }
}
