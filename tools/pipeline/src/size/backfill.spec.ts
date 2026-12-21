import type { BackfillAnswer, BackfillDeps, BackfillVersion } from './backfill'
import type { SizeSettlement, SizeTaskEnd } from './settle'
import { ANALYSER_FORMAT } from '@hyperfrontend/badges/size-report'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { BACKFILL_RELEASES, backfillSelection, newestReleases, runBackfill } from './backfill'

/** The origins of the cases. */
const ORIGINS = { registry: 'https://registry.test', statistics: 'https://stats.test' }

/**
 * A package's document on npm listing versions.
 *
 * @param versions - The versions it lists
 * @returns The document
 */
function packument(...versions: string[]): unknown {
  return { name: '@acme/a', versions: fromEntries(versions.map((version) => [version, { version }])) }
}

/**
 * What npm or statistics answers in a case.
 *
 * @param status - The HTTP status of the answer
 * @param body - The body, written as JSON
 * @returns The status with the body's text
 */
function answer(status: number, body: unknown = {}): BackfillAnswer {
  return { status, text: stringify(body) }
}

/**
 * Asks by a table of answers.
 *
 * @param table - The answer of each address
 * @returns The stand-in for the requests
 */
function askOf(table: Readonly<Record<string, BackfillAnswer>>): (address: string) => Promise<BackfillAnswer> {
  return async (address) => table[address] ?? answer(599)
}

describe('newestReleases', () => {
  it('answers the newest releases in semver order, prereleases and what is no version left out', () => {
    expect(newestReleases(packument('0.0.0-stage', '1.9.0', '1.10.0', '1.10.1-rc.1', 'latest', '0.4.2', '1.2.0'), 3)).toEqual([
      '1.10.0',
      '1.9.0',
      '1.2.0',
    ])
  })

  it.each([
    ['a document without versions', { name: '@acme/a' }],
    ['versions that are no object', { versions: 'none' }],
    ['a document that is no object', null],
  ])('answers no release for %s', (_case, body) => {
    expect(newestReleases(body, BACKFILL_RELEASES)).toEqual([])
  })
})

describe('backfillSelection', () => {
  const libraries = [
    { project: 'lib-a', name: '@acme/a' },
    { project: 'lib-b', name: '@acme/b' },
    { project: 'lib-c', name: '@acme/c' },
  ]

  it('answers each library newest first, less the versions statistics holds as measured by this format', async () => {
    const ask = askOf({
      'https://registry.test/@acme%2fa': answer(200, packument('1.0.0', '1.1.0', '1.2.0', '1.3.0')),
      'https://stats.test/v1/sizes/@acme/a': answer(200, {
        schema: 1,
        versions: [
          { version: '1.3.0', format: ANALYSER_FORMAT, state: 'verified' },
          { version: '1.2.0', format: ANALYSER_FORMAT - 1, state: 'verified' },
          { version: '1.1.0', format: ANALYSER_FORMAT, state: 'failed' },
        ],
      }),
      'https://registry.test/@acme%2fb': answer(200, packument('0.1.0', '0.2.0')),
      'https://stats.test/v1/sizes/@acme/b': answer(404, { error: 'not-found' }),
      'https://registry.test/@acme%2fc': answer(404, { error: 'Not found' }),
      'https://stats.test/v1/sizes/@acme/c': answer(404, { error: 'not-found' }),
    })
    expect(await backfillSelection(libraries, ORIGINS, 3, ask)).toEqual([
      { project: 'lib-a', name: '@acme/a', version: '1.2.0' },
      { project: 'lib-b', name: '@acme/b', version: '0.2.0' },
      { project: 'lib-b', name: '@acme/b', version: '0.1.0' },
    ])
  })

  it('answers null where npm fails a library', async () => {
    const ask = askOf({ 'https://stats.test/v1/sizes/@acme/a': answer(404) })
    expect(await backfillSelection(libraries.slice(0, 1), ORIGINS, 3, ask)).toBeNull()
  })

  it('answers null where statistics fails a library', async () => {
    const ask = askOf({
      'https://registry.test/@acme%2fa': answer(200, packument('1.0.0')),
      'https://stats.test/v1/sizes/@acme/a': answer(503),
    })
    expect(await backfillSelection(libraries.slice(0, 1), ORIGINS, 3, ask)).toBeNull()
  })

  it('answers null where nothing answers', async () => {
    expect(
      await backfillSelection(libraries, ORIGINS, 3, async () => {
        throw new TypeError('fetch failed')
      })
    ).toBeNull()
  })
})

describe('runBackfill', () => {
  /** Three versions of one library and one of another. */
  const selection: BackfillVersion[] = [
    { project: 'lib-a', name: '@acme/a', version: '1.2.0' },
    { project: 'lib-a', name: '@acme/a', version: '1.1.0' },
    { project: 'lib-a', name: '@acme/a', version: '1.0.0' },
    { project: 'lib-b', name: '@acme/b', version: '0.2.0' },
  ]

  /**
   * Stand-ins that measure each version over a turn of the event loop and settle 1.1.0 with a warning, the rest as stored.
   *
   * @param log - Receives each line the backfill writes and each measurement's start and end
   * @returns The stand-ins
   */
  function depsOf(log: string[]): BackfillDeps {
    return {
      measure: async (version): Promise<SizeTaskEnd> => {
        log.push(`start ${version.name}@${version.version}`)
        await createPromise((resolve) => setImmediate(resolve))
        log.push(`end ${version.name}@${version.version}`)
        return { name: version.name, version: version.version, exitCode: 0, log: 'size-held' }
      },
      settle: async (_version, end): Promise<SizeSettlement> =>
        end.version === '1.1.0'
          ? { notices: [], warnings: [`${end.name}@${end.version}: late`], summary: [] }
          : { notices: [`${end.name}@${end.version}: stored`], warnings: [], summary: [] },
      notice: (line) => log.push(`notice ${line}`),
      warn: (line) => log.push(`warning ${line}`),
    }
  }

  it('measures the libraries side by side and the versions of one library one after another', async () => {
    const log: string[] = []
    await runBackfill(selection, 2, depsOf(log))
    const open: string[] = []
    const most = { atOnce: 0, ofOneLibrary: 0 }
    for (const line of log.filter((entry) => entry.startsWith('start') || entry.startsWith('end'))) {
      const [step, subject] = line.split(' ') as [string, string]
      if (step === 'start') open.push(subject)
      else open.splice(open.indexOf(subject), 1)
      most.atOnce = max(most.atOnce, open.length)
      most.ofOneLibrary = max(most.ofOneLibrary, open.filter((entry) => entry.startsWith('@acme/a@')).length)
    }
    expect(most).toEqual({ atOnce: 2, ofOneLibrary: 1 })
  })

  it('writes each notice and warning of a settlement to the log', async () => {
    const log: string[] = []
    await runBackfill(selection, 1, depsOf(log))
    expect(log.filter((line) => line.startsWith('notice') || line.startsWith('warning'))).toEqual([
      'notice @acme/a@1.2.0: stored',
      'warning @acme/a@1.1.0: late',
      'notice @acme/a@1.0.0: stored',
      'notice @acme/b@0.2.0: stored',
    ])
  })

  it('answers how many versions were measured, and every warning', async () => {
    expect(await runBackfill(selection, 1, depsOf([]))).toEqual({ measured: 4, warnings: ['@acme/a@1.1.0: late'] })
  })
})
