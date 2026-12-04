import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { OPEN_AS_THE_STORES_DO, startChild } from './__test-utils__/child-process'
import { thrownBy } from './__test-utils__/stand-in-engine'
import { engine, withHandle } from './__test-utils__/temp-stores'
import { MIGRATIONS } from './schema'
import { openSqliteStores } from './stores'

const directory = useTempDir({ prefix: 'hf-sqlite-opens-' })

// note: How many new files each case opens: each round is a new instant on which every process is released.
const ROUNDS = 4

/** What one round of opening a new file from several processes found. */
interface Round {
  /** What each child reported: the journal mode, the schema number, and whether it ran the first script. */
  readonly children: unknown[]
  /** What the open of this process threw, or `null` when it opened or took no part. */
  readonly failure: unknown
  /** What the file holds afterwards. */
  readonly file: unknown
}

/**
 * Opens one new file from several processes released on one instant: children that run the steps of the open on the engine itself,
 * and, when asked, this process through the stores.
 *
 * @param round - The round, which names the file.
 * @param children - How many child processes take part.
 * @param busyTimeoutMs - The busy timeout this process opens the stores with, or `null` to leave the open to the children.
 * @returns What every process found.
 */
const openTogether = async (round: number, children: number, busyTimeoutMs: number | null): Promise<Round> => {
  const path = join(directory.path, `new-${round}.db`)
  const go = join(directory.path, `go-${round}`)
  const schema = join(directory.path, 'schema.sql')
  writeFileSync(schema, MIGRATIONS[0])
  const started = Array.from({ length: children }, () => startChild(OPEN_AS_THE_STORES_DO, [path, go, schema]))
  for (const child of started) {
    await child.line()
  }
  writeFileSync(go, '')
  let closing: Promise<void> | null = null
  const failure =
    busyTimeoutMs === null
      ? null
      : thrownBy(() => {
          closing = openSqliteStores({ path, busyTimeoutMs }).close()
        })
  const reported: unknown[] = []
  for (const child of started) {
    reported.push(JSON.parse(await child.line()))
    await child.ended
  }
  await closing
  return {
    children: reported,
    failure,
    file: withHandle(path, (handle) => ({
      ...handle.prepare('PRAGMA journal_mode').get(),
      ...handle.prepare('PRAGMA user_version').get(),
      ...handle.prepare('SELECT count(*) AS meta_rows FROM meta').get(),
    })),
  }
}

/**
 * Sums up the rounds of a case so that one comparison says what went wrong.
 *
 * @param rounds - What each round found.
 * @returns The failures of this process, the reports of children that differ from an open file at schema 1, the count of scripts run per round, and the files that differ from a migrated one.
 */
const summary = (rounds: readonly Round[]): Record<string, unknown> => ({
  failures: rounds.map((round) => round.failure).filter((failure) => failure !== null),
  oddChildren: rounds
    .flatMap((round) => round.children as { mode: string; version: number }[])
    .filter((child) => child.mode !== 'wal' || child.version !== 1),
  scriptsRunByChildren: rounds.map((round) => (round.children as { ran: boolean }[]).filter((child) => child.ran).length),
  oddFiles: rounds
    .map((round) => round.file as Record<string, unknown>)
    .filter((file) => file['journal_mode'] !== 'wal' || file['user_version'] !== 1 || file['meta_rows'] !== 1),
})

describe('several processes that open one new SQLite file on one instant', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it('SQ-32 three child processes all report write-ahead logging and schema 1, and the first script ran once', async () => {
    const rounds: Round[] = []
    for (let round = 0; round < ROUNDS; round += 1) {
      rounds.push(await openTogether(round, 3, null))
    }
    expect(summary(rounds)).toEqual({ failures: [], oddChildren: [], scriptsRunByChildren: [1, 1, 1, 1], oddFiles: [] })
  })

  it('opens a new file through the stores while a second process opens it, without a failure', async () => {
    const rounds: Round[] = []
    for (let round = 0; round < ROUNDS; round += 1) {
      rounds.push(await openTogether(round, 1, 500))
    }
    expect({ ...summary(rounds), scriptsRunByChildren: undefined }).toEqual({
      failures: [],
      oddChildren: [],
      scriptsRunByChildren: undefined,
      oddFiles: [],
    })
  })

  it('N8 opens a new file through the stores with a busy timeout of 0 while a second process opens it', async () => {
    const rounds: Round[] = []
    for (let round = 0; round < ROUNDS; round += 1) {
      rounds.push(await openTogether(round, 1, 0))
    }
    expect({ ...summary(rounds), scriptsRunByChildren: undefined }).toEqual({
      failures: [],
      oddChildren: [],
      scriptsRunByChildren: undefined,
      oddFiles: [],
    })
  })

  it('N8 opens a new file through the stores with a busy timeout of 0 while three more processes open it', async () => {
    const rounds: Round[] = []
    for (let round = 0; round < ROUNDS; round += 1) {
      rounds.push(await openTogether(round, 3, 0))
    }
    expect({ ...summary(rounds), scriptsRunByChildren: undefined }).toEqual({
      failures: [],
      oddChildren: [],
      scriptsRunByChildren: undefined,
      oddFiles: [],
    })
  })

  it('runs the first script at most once among the children when this process takes part', async () => {
    const rounds: Round[] = []
    for (let round = 0; round < ROUNDS; round += 1) {
      rounds.push(await openTogether(round, 2, 500))
    }
    expect((summary(rounds)['scriptsRunByChildren'] as number[]).filter((scripts) => scripts > 1)).toEqual([])
  })
})
