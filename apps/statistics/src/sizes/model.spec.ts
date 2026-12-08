import type { SizeEntry } from './model'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { describe, expect, it } from '@hyperfrontend/testing'
import { compareVersions, isVersion, newestFirst, newestVerified } from './model'

/**
 * An entry in a state, with a headline of the bytes given.
 *
 * @param state - Where it stands.
 * @param bytes - Its headline.
 * @returns A report's entry of format 1.
 */
function entryOf(state: SizeEntry['state'], bytes: number): SizeEntry {
  return {
    format: 1,
    state,
    blob: 'a'.repeat(64),
    integrity: null,
    headline: { kind: 'min', entry: '.', bytes },
    packed: 1,
    unpacked: 1,
    files: 1,
    npm: null,
    reason: null,
    detail: null,
    receivedAt: 'then',
  }
}

describe('isVersion', () => {
  it.each([
    ['3.0.6', true],
    ['3.0.6-next.1', true],
    ['3.0.6+build.7', true],
    ['3.0.6-rc.1+build.7', true],
    ['03.0.6', false],
    ['3.0', false],
    ['latest', false],
    ['3.0.6-', false],
  ])('reads %s as %s', (text, holds) => {
    expect(isVersion(text)).toBe(holds)
  })
})

describe('compareVersions', () => {
  it('orders versions by semver precedence', () => {
    const versions = [
      '1.0.0',
      '1.0.0-rc.1',
      '1.10.0',
      '1.2.0',
      '1.0.0-alpha',
      '1.0.0-alpha.1',
      '1.0.0-alpha.beta',
      '1.0.0-beta.11',
      '1.0.0-beta.2',
      '2.0.0',
      '1.0.0-1',
    ]
    expect([...versions].sort(compareVersions)).toEqual([
      '1.0.0-1',
      '1.0.0-alpha',
      '1.0.0-alpha.1',
      '1.0.0-alpha.beta',
      '1.0.0-beta.2',
      '1.0.0-beta.11',
      '1.0.0-rc.1',
      '1.0.0',
      '1.2.0',
      '1.10.0',
      '2.0.0',
    ])
  })

  it('finds two versions that differ only by their build equal', () => {
    expect(compareVersions('1.0.0-rc.1+a', '1.0.0-rc.1+b')).toBe(0)
  })
})

describe('newestFirst', () => {
  it('answers no versions for a package with no entries', () => {
    expect(newestFirst(undefined)).toEqual([])
  })
})

describe('newestVerified', () => {
  it('answers the newest version whose report is verified', () => {
    const entries = createMap([
      ['3.0.7', entryOf('unverified', 3)],
      ['3.0.6', entryOf('verified', 2)],
      ['3.0.5', entryOf('verified', 1)],
    ])
    expect(newestVerified(entries)).toEqual({ version: '3.0.6', format: 1, headline: { kind: 'min', entry: '.', bytes: 2 } })
  })

  it('answers null where no report is verified', () => {
    expect(newestVerified(createMap([['3.0.7', entryOf('refused', 3)]]))).toBeNull()
  })
})
