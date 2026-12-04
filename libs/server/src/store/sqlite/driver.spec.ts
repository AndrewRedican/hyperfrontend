import type { SqliteModule } from './driver'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { thrownBy } from './__test-utils__/stand-in-engine'
import { engine } from './__test-utils__/temp-stores'
import { defaultLoad, isSqliteOpenError, requireEngine, sqliteOpenError } from './driver'

/**
 * Words the sentence the entry fails with on a runtime without the engine.
 *
 * @param version - The version the sentence names.
 * @returns The whole sentence.
 */
const unavailable = (version: string): string =>
  `@hyperfrontend/server/store/sqlite needs node:sqlite, which Node.js ${version} does not provide. It runs on Node.js 24 or later; on earlier versions use the memory and file built-ins of @hyperfrontend/server/store.`

describe('requireEngine', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it.each(['18.0.0', '20.19.0', '22.12.0', '23.11.1'])('SQ-1 refuses Node.js %s with the written sentence', (version) => {
    expect(thrownBy(() => requireEngine(() => engine() as unknown as SqliteModule, version))).toEqual({
      code: 'ERR_STORE_SQLITE_UNAVAILABLE',
      message: unavailable(version),
    })
  })

  it('SQ-1 refuses a version that is no number as one below the floor', () => {
    expect(thrownBy(() => requireEngine(() => engine() as unknown as SqliteModule, 'abc'))).toEqual({
      code: 'ERR_STORE_SQLITE_UNAVAILABLE',
      message: unavailable('abc'),
    })
  })

  it('never looks the engine up below the floor', () => {
    const load = jest.fn(() => undefined)
    thrownBy(() => requireEngine(load, '22.12.0'))
    expect(load).not.toHaveBeenCalled()
  })

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['an object without the database constructor', {}],
  ])('SQ-1 refuses a lookup that returns %s', (_name, found) => {
    expect(thrownBy(() => requireEngine(() => found as unknown as SqliteModule, '24.18.0'))).toEqual({
      code: 'ERR_STORE_SQLITE_UNAVAILABLE',
      message: unavailable('24.18.0'),
    })
  })

  it('returns what the lookup found from the floor on', () => {
    const found = engine() as unknown as SqliteModule
    expect(requireEngine(() => found, '24.0.0')).toBe(found)
  })

  it('reads the version and the engine off the running process when neither is given', () => {
    expect(requireEngine(undefined, undefined)).toBe(engine())
  })

  it('names the running version when the lookup of the running process is replaced by one that finds nothing', () => {
    expect(thrownBy(() => requireEngine(() => undefined, undefined))?.message).toBe(unavailable(process.versions.node))
  })
})

describe('defaultLoad', () => {
  it('finds the engine on the running process', () => {
    expect(defaultLoad(process)).toBe(engine())
  })

  it('finds nothing on a process that predates the lookup of built-in modules', () => {
    expect(defaultLoad({})).toBeUndefined()
  })

  it('asks the lookup for node:sqlite and returns its answer, a missing module included', () => {
    const getBuiltinModule = jest.fn(() => undefined)
    expect([defaultLoad({ getBuiltinModule }), getBuiltinModule.mock.calls]).toEqual([undefined, [['node:sqlite']]])
  })
})

describe('sqliteOpenError', () => {
  it('builds an Error that carries its code and its sentence', () => {
    const error = sqliteOpenError('ERR_STORE_SQLITE_OPEN_FAILED', 'The database file could not be opened: /data/store.db.')
    expect({ isError: error instanceof Error, code: error.code, message: error.message, name: error.name }).toEqual({
      isError: true,
      code: 'ERR_STORE_SQLITE_OPEN_FAILED',
      message: 'The database file could not be opened: /data/store.db.',
      name: 'Error',
    })
  })

  it('is recognised as an error of the open', () => {
    expect(isSqliteOpenError(sqliteOpenError('ERR_STORE_SQLITE_FOREIGN_FILE', 'refused'))).toBe(true)
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'ERR_STORE_SQLITE_OPEN_FAILED'],
    ['an error without a code', new Error('plain')],
    ['an error of the engine', Object.assign(new Error('engine'), { code: 'ERR_SQLITE_ERROR', errcode: 5 })],
    ['an error whose code is a number', Object.assign(new Error('system'), { code: 5 })],
  ])('does not take %s for an error of the open', (_name, value) => {
    expect(isSqliteOpenError(value)).toBe(false)
  })
})
