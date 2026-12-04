import type { SqliteDatabase, SqliteModule } from '../driver'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { assign } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { engine } from './temp-stores'

/** Where a stand-in engine is asked about a statement: when it is executed whole, compiled, run as a compiled statement, or when the handle is closed. */
export type Phase = 'exec' | 'prepare' | 'run' | 'close'

/**
 * Decides what one call of the engine does. Returning `undefined` passes the call on to the real engine; any other value is the call's result
 * and the engine never sees it; a throw is what the engine threw. A close is told with the text `close`, after the real handle has closed,
 * and what it throws is what the close threw.
 */
export type Intercept = (sql: string, phase: Phase) => unknown

/** The two things a start function prints of what a call threw. */
export interface Thrown {
  /** The thrown error's code, or `undefined` for one without. */
  readonly code: unknown
  /** The thrown error's message. */
  readonly message: string
}

/**
 * Wraps the real engine so that a spec decides what one statement does: a stand-in that replaces what it needs and passes everything else on.
 *
 * @param intercept - Asked before every call of the engine.
 * @returns The module, for the `load` of the stores' boundaries.
 *
 * @example An engine whose key-value writes always find the database held
 * ```typescript
 * const busy = standInEngine((sql, phase) => {
 *   if (phase === 'run' && sql.startsWith('INSERT INTO kv')) throw engineError(5)
 * })
 * const stores = openSqliteStores({ path }, { load: () => busy })
 * ```
 */
export function standInEngine(intercept: Intercept): SqliteModule {
  const { DatabaseSync: Database } = engine()
  // why: a function that returns an object gives that object to `new`, so the stand-in needs no class
  const open = function (path: string): SqliteDatabase {
    const handle = new Database(path)
    return {
      exec: (sql) => {
        if (intercept(sql, 'exec') === undefined) {
          handle.exec(sql)
        }
      },
      prepare: (sql) => {
        intercept(sql, 'prepare')
        const statement = handle.prepare(sql)
        const answered = <Result>(real: () => Result): Result => {
          const answer = intercept(sql, 'run')
          return answer === undefined ? real() : (answer as Result)
        }
        return {
          run: (...parameters) => answered(() => statement.run(...parameters)),
          get: (...parameters) => answered(() => statement.get(...parameters) as unknown),
          all: (...parameters) => answered(() => statement.all(...parameters) as unknown[]),
        }
      },
      close: () => {
        // why: the real handle is closed whatever the stand-in then says, so that no spec leaves a file open behind a close it made fail
        handle.close()
        intercept('close', 'close')
      },
    }
  }
  return { DatabaseSync: open as unknown as SqliteModule['DatabaseSync'] }
}

/**
 * Builds what the engine throws for a result code.
 *
 * @param errcode - The result code, with whatever the engine adds above its low byte.
 * @returns An error shaped as the engine's, whose message a store must never pass on.
 *
 * @example A database another process holds
 * ```typescript
 * throw engineError(5)
 * ```
 */
export function engineError(errcode: number): Error {
  return assign(createError('the engine said something private'), { code: 'ERR_SQLITE_ERROR', errcode })
}

/**
 * Reads what a call threw as the two things a start function prints of it.
 *
 * @param call - The call under test.
 * @returns The thrown error's code and message, or `null` when nothing was thrown.
 *
 * @example Asserting a refusal of the open as a value
 * ```typescript
 * expect(thrownBy(() => openSqliteStores({ path }, { nodeVersion: '18.0.0' }))).toEqual({ code: 'ERR_STORE_SQLITE_UNAVAILABLE', message: expect.any(String) })
 * ```
 */
export function thrownBy(call: () => unknown): Thrown | null {
  try {
    call()
  } catch (error) {
    return { code: (error as Partial<Thrown>).code, message: (error as Error).message }
  }
  return null
}
