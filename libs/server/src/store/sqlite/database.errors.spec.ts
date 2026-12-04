import type { SqliteDeps } from './stores'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { codeOf } from '../__test-utils__/harness'
import { isStoreError, storeError } from '../store-error'
import { engineError, standInEngine } from './__test-utils__/stand-in-engine'
import { engine, openTempStores, withHandle } from './__test-utils__/temp-stores'
import { engineFailure, storedJson } from './database'

const directory = useTempDir({ prefix: 'hf-sqlite-errors-' })

const VALUE = new Uint8Array([1])

/**
 * Builds the boundaries of stores whose engine fails one kind of statement.
 *
 * @param failing - Tells whether a call of the engine fails.
 * @param error - What the engine throws for it.
 * @returns The boundaries, for `openTempStores`.
 */
const failingAt = (failing: (sql: string, phase: string) => boolean, error: unknown): SqliteDeps => ({
  load: () =>
    standInEngine((sql, phase) => {
      if (failing(sql, phase)) {
        throw error
      }
    }),
})

/**
 * Reads the code and the message a rejection carries.
 *
 * @param operation - The call under test.
 * @returns The code and the message of the store's failure, or `null` when the call resolved or rejected with anything else.
 */
const failureOf = async (operation: Promise<unknown>): Promise<{ code: string; message: string } | null> => {
  try {
    await operation
  } catch (error) {
    return isStoreError(error) ? { code: error.code, message: error.message } : null
  }
  return null
}

describe('engineFailure', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it.each([
    ['SQ-11 result 5', engineError(5), 'store-busy'],
    ['SQ-11 result 6', engineError(6), 'store-busy'],
    ['SQ-11 result 5 with what the engine adds above its low byte', engineError(261), 'store-busy'],
    ['SQ-12 result 13', engineError(13), 'store-full'],
    ['SQ-13 result 11', engineError(11), 'store-corrupt'],
    ['SQ-14 result 26', engineError(26), 'store-corrupt'],
    ['SQ-15 any other result', engineError(1), 'store-failed'],
    ['SQ-15 a constraint the schema refuses', engineError(3091), 'store-failed'],
    ['SQ-15 an error without a result', new TypeError('not the engine'), 'store-failed'],
    ['SQ-15 a value that is no error', 'thrown text', 'store-failed'],
    ['SQ-15 nothing at all', undefined, 'store-failed'],
    ['a handle that was closed', Object.assign(new Error('database is not open'), { code: 'ERR_INVALID_STATE' }), 'store-closed'],
  ])('maps %s', (_name, error, code) => {
    expect(engineFailure(error).code).toBe(code)
  })

  it("passes on a failure that is a store's own", () => {
    const own = storeError('store-corrupt')
    expect(engineFailure(own)).toBe(own)
  })

  it('never lets the message of the engine out', () => {
    expect(engineFailure(engineError(5)).message).toBe('store-busy')
  })
})

describe('the stores over an engine that fails', () => {
  it.each([
    ['SQ-11 result 5', 5, 'store-busy'],
    ['SQ-11 result 6', 6, 'store-busy'],
    ['SQ-12 result 13', 13, 'store-full'],
    ['SQ-13 result 11', 11, 'store-corrupt'],
    ['SQ-14 result 26', 26, 'store-corrupt'],
    ['SQ-15 any other result', 14, 'store-failed'],
  ])('rejects a write with the code of %s and nothing of the message of the engine', async (_name, result, code) => {
    const { stores } = openTempStores(
      directory.path,
      {},
      failingAt((sql, phase) => phase === 'run' && sql.startsWith('INSERT INTO kv'), engineError(result))
    )
    const failure = await failureOf(stores.keyValue.set('acme', 'key', VALUE))
    await stores.close()
    expect(failure).toEqual({ code, message: code })
  })

  it('rejects a read with the code of the failure of the engine', async () => {
    const { stores } = openTempStores(
      directory.path,
      {},
      failingAt((sql, phase) => phase === 'run' && sql.startsWith('SELECT value, created_at'), engineError(11))
    )
    const code = await codeOf(stores.keyValue.get('acme', 'key'))
    await stores.close()
    expect(code).toBe('store-corrupt')
  })

  it('rejects with store-busy when the write lock of a transaction did not come free', async () => {
    let busy = false
    const { stores } = openTempStores(
      directory.path,
      {},
      failingAt((sql, phase) => busy && phase === 'exec' && sql === 'BEGIN IMMEDIATE', engineError(5))
    )
    busy = true
    const code = await codeOf(stores.audit.append('acme', { action: 'push', actor: null }))
    busy = false
    await stores.close()
    expect(code).toBe('store-busy')
  })

  it('rejects with the failure that ended a transaction when its roll back throws as well', async () => {
    let failing = false
    const { stores } = openTempStores(
      directory.path,
      {},
      failingAt(
        (sql, phase) => failing && ((phase === 'run' && sql.startsWith('INSERT INTO audit')) || (phase === 'exec' && sql === 'ROLLBACK')),
        engineError(13)
      )
    )
    failing = true
    const code = await codeOf(stores.audit.append('acme', { action: 'push', actor: null }))
    failing = false
    await stores.close()
    expect(code).toBe('store-full')
  })

  it('rolls back and rejects when the commit of a transaction fails', async () => {
    let failing = false
    const { stores, path } = openTempStores(
      directory.path,
      {},
      failingAt((sql, phase) => failing && phase === 'exec' && sql === 'COMMIT', engineError(13))
    )
    failing = true
    const code = await codeOf(stores.audit.append('acme', { action: 'push', actor: null }))
    failing = false
    await stores.close()
    expect({ code, records: withHandle(path, (handle) => handle.prepare('SELECT count(*) AS records FROM audit').get()) }).toEqual({
      code: 'store-full',
      records: { records: 0 },
    })
  })
})

describe('storedJson', () => {
  it('parses text a store wrote', () => {
    expect(storedJson('{"hook":"deploy","tries":[1,2]}')).toEqual({ hook: 'deploy', tries: [1, 2] })
  })

  it.each(['', '{"hook":', 'undefined', "{'hook': 1}"])('refuses the text %j as store-corrupt', (text) => {
    let code = 'returned'
    try {
      storedJson(text)
    } catch (error) {
      code = isStoreError(error) ? error.code : 'not a store error'
    }
    expect(code).toBe('store-corrupt')
  })
})
