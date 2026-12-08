import { ANALYSER_FORMAT } from '@hyperfrontend/badges/size-report'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { isMeasured, unmeasuredLibraries } from './held'

/** The libraries of the cases. */
const LIBRARIES = [
  { project: 'lib-a', name: '@acme/a', version: '1.0.0' },
  { project: 'lib-b', name: '@acme/b', version: '2.0.0' },
]

/**
 * The list statistics answers, with one entry.
 *
 * @param version - The entry's version
 * @param state - Its state
 * @param format - The analyser's format it is of
 * @returns The answer's body
 */
function listed(version: string, state: string, format = ANALYSER_FORMAT): unknown {
  return { schema: 1, versions: [{ version, state, format }] }
}

describe('isMeasured', () => {
  it.each([
    ['a verified report of the format', listed('1.0.0', 'verified'), true],
    ['a failure of the format', listed('1.0.0', 'failed'), true],
    ['a verified report of an older format', listed('1.0.0', 'verified', ANALYSER_FORMAT - 1), false],
    ['a failure of an older format', listed('1.0.0', 'failed', ANALYSER_FORMAT - 1), false],
    ['an unverified report', listed('1.0.0', 'unverified'), false],
    ['a refused report', listed('1.0.0', 'refused'), false],
    ['another version', listed('0.9.0', 'verified'), false],
    ['an entry with no format', { versions: [{ version: '1.0.0', state: 'verified' }] }, false],
    ['an answer without versions', { schema: 1 }, false],
    ['an answer that is no object', null, false],
  ])('reads %s as measured: %s', (_case, body, measured) => {
    expect(isMeasured(body, '1.0.0')).toBe(measured)
  })
})

describe('unmeasuredLibraries', () => {
  it('answers the libraries statistics holds no measurement of, and those it does not track', async () => {
    const answers: Record<string, { status: number; text: string }> = {
      'https://stats.test/v1/sizes/@acme/a': { status: 200, text: stringify(listed('1.0.0', 'verified')) },
      'https://stats.test/v1/sizes/@acme/b': { status: 404, text: '' },
    }
    expect(
      await unmeasuredLibraries(LIBRARIES, 'https://stats.test', async (address) => answers[address] as { status: number; text: string })
    ).toEqual(['lib-b'])
  })

  it('answers null where statistics fails one of them', async () => {
    expect(await unmeasuredLibraries(LIBRARIES, 'https://stats.test', async () => ({ status: 503, text: '' }))).toBeNull()
  })

  it('answers null where statistics does not answer', async () => {
    expect(
      await unmeasuredLibraries(LIBRARIES, 'https://stats.test', async () => {
        throw new TypeError('fetch failed')
      })
    ).toBeNull()
  })
})
