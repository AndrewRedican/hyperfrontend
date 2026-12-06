import type { SqliteOptions } from './options'
import { describe, expect, it } from '@hyperfrontend/testing'
import { engine } from './__test-utils__/temp-stores'
import { resolveSqliteOptions } from './options'

const PATH = process.platform === 'win32' ? 'C:\\data\\store.db' : '/data/store.db'

/**
 * Lists the lines of the error the check throws.
 *
 * @param options - The options under test, which need not follow their types.
 * @returns The lines of the thrown error's message, or an empty list when nothing was thrown.
 */
const refusedLines = (options: Record<string, unknown>): string[] => {
  try {
    resolveSqliteOptions(options as unknown as SqliteOptions)
  } catch (error) {
    return error instanceof TypeError ? error.message.split(/\r?\n/) : ['not a TypeError']
  }
  return []
}

describe('resolveSqliteOptions', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it('fills in every default of stores that were given a path alone', () => {
    expect(resolveSqliteOptions({ path: PATH })).toEqual({
      path: PATH,
      busyTimeoutMs: 500,
      synchronous: 'normal',
      maxValueBytes: 262144,
      maxDocumentBytes: 262144,
      maxPayloadBytes: 65536,
      retry: { attempts: 5, baseMs: 1000, factor: 2, capMs: 300000, jitter: 0.5 },
      sweepEveryMs: 60000,
      reapEveryMs: 60000,
      deadRetentionMs: 604800000,
    })
  })

  it('keeps every option that was given', () => {
    const given = {
      path: PATH,
      busyTimeoutMs: 0,
      synchronous: 'full' as const,
      maxValueBytes: 1,
      maxDocumentBytes: 2,
      maxPayloadBytes: 3,
      sweepEveryMs: 1000,
      reapEveryMs: 2000,
      deadRetentionMs: 0,
    }
    expect(resolveSqliteOptions({ ...given, retry: { attempts: 8, baseMs: 5000 } })).toEqual({
      ...given,
      retry: { attempts: 8, baseMs: 5000, factor: 2, capMs: 300000, jitter: 0.5 },
    })
  })

  it('returns frozen settings', () => {
    expect(Object.isFrozen(resolveSqliteOptions({ path: PATH }))).toBe(true)
  })

  it('SQ-2 names each bad option on one line of one TypeError, in the order the options are documented', () => {
    expect(
      refusedLines({
        path: 'store.db',
        busyTimeoutMs: -1,
        synchronous: 'off',
        maxValueBytes: 0,
        maxDocumentBytes: 16777217,
        maxPayloadBytes: 1048577,
        retry: { attempts: 0, jitter: 2 },
        sweepEveryMs: 999,
        reapEveryMs: 86400001,
        deadRetentionMs: -1,
      })
    ).toEqual([
      'Invalid openSqliteStores options:',
      '  - "path" must be an absolute path.',
      '  - "busyTimeoutMs" must be an integer between 0 and 60000.',
      '  - "synchronous" must be "normal" or "full".',
      '  - "maxValueBytes" must be an integer between 1 and 16777216.',
      '  - "maxDocumentBytes" must be an integer between 1 and 16777216.',
      '  - "maxPayloadBytes" must be an integer between 1 and 1048576.',
      '  - retry: "attempts" must be an integer between 1 and 100.',
      '  - retry: "jitter" must be a number between 0 and 1.',
      '  - "sweepEveryMs" must be an integer between 1000 and 86400000.',
      '  - "reapEveryMs" must be an integer between 1000 and 86400000.',
      '  - "deadRetentionMs" must be an integer between 0 and 315360000000.',
    ])
  })

  it.each([
    ['a database in memory', ':memory:'],
    ['a relative path', 'data/store.db'],
    ['an empty path', ''],
    ['a path that is no text', 42],
    ['no path', undefined],
  ])('refuses %s', (_name, path) => {
    expect(refusedLines({ path })).toEqual(['Invalid openSqliteStores options:', '  - "path" must be an absolute path.'])
  })

  it.each([
    ['busyTimeoutMs', 0, 60000],
    ['maxValueBytes', 1, 16777216],
    ['maxDocumentBytes', 1, 16777216],
    ['maxPayloadBytes', 1, 1048576],
    ['sweepEveryMs', 1000, 86400000],
    ['reapEveryMs', 1000, 86400000],
    ['deadRetentionMs', 0, 315360000000],
  ])('accepts %s at both edges of its range', (name, lowest, highest) => {
    expect([...refusedLines({ path: PATH, [name]: lowest }), ...refusedLines({ path: PATH, [name]: highest })]).toEqual([])
  })

  it.each([
    ['busyTimeoutMs', 0, 60000],
    ['maxValueBytes', 1, 16777216],
    ['maxDocumentBytes', 1, 16777216],
    ['maxPayloadBytes', 1, 1048576],
    ['sweepEveryMs', 1000, 86400000],
    ['reapEveryMs', 1000, 86400000],
    ['deadRetentionMs', 0, 315360000000],
  ])('refuses %s one step outside either edge, a fraction and a value that is no number', (name, lowest, highest) => {
    const line = `  - "${name}" must be an integer between ${lowest} and ${highest}.`
    expect(
      [lowest - 1, highest + 1, lowest + 0.5, `${lowest}`, null].map((value) => refusedLines({ path: PATH, [name]: value })[1])
    ).toEqual([line, line, line, line, line])
  })

  it('refuses a synchronous setting that is none of the two words', () => {
    expect([refusedLines({ path: PATH, synchronous: 'FULL' }), refusedLines({ path: PATH, synchronous: null })]).toEqual([
      ['Invalid openSqliteStores options:', '  - "synchronous" must be "normal" or "full".'],
      ['Invalid openSqliteStores options:', '  - "synchronous" must be "normal" or "full".'],
    ])
  })

  it('refuses an option it does not know by its name, after the options it knows', () => {
    expect(refusedLines({ path: PATH, deadRetentionMs: -1, busyTimeoutMS: 2000 })).toEqual([
      'Invalid openSqliteStores options:',
      '  - "deadRetentionMs" must be an integer between 0 and 315360000000.',
      '  - "busyTimeoutMS" is not an option.',
    ])
  })

  it('refuses options that are no object', () => {
    expect(refusedLines(null as unknown as Record<string, unknown>)).toEqual([
      'Invalid openSqliteStores options:',
      '  - "options" must be an object.',
    ])
  })

  it('never quotes a value it refuses', () => {
    expect(refusedLines({ path: 'secret/place.db', busyTimeoutMs: 123456789 }).join(' ')).not.toMatch(/secret|123456789/)
  })
})
