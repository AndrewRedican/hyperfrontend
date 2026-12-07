import type { Range } from '@hyperfrontend/versioning/semver/models'
import { describe, expect, it } from '@hyperfrontend/testing'
import { readRange, selectHighest } from './select'

// note: The releases of one name that the selections are asked of.
const RELEASES = ['0.2.0', '0.3.0', '0.3.1', '1.0.0', '1.2.3-alpha', '2.0.0']

/**
 * Selects from the releases with a range the host reads.
 *
 * @param range - The range, which the host must read.
 * @returns The version selected, or null.
 */
function select(range: string): string | null {
  return selectHighest(readRange([range]) as Range, RELEASES)
}

describe('readRange', () => {
  it.each([
    ['^0.3.0'],
    ['0.x'],
    ['>=1'],
    ['1.2.3 - 2.0.0'],
    ['~1 || >=2.0.0 <3'],
    ['*'],
    ['900719925474099'],
    ['^999999999999999.0.0'],
    ['0.0.0'],
  ])('reads %j', (range) => {
    expect(readRange([range])).not.toBeNull()
  })

  it.each([
    ['no value', []],
    ['a value given twice', ['^0.3.0', '^0.3.0']],
    ['an empty value', ['']],
    ['a value of 257 characters (rule 1)', [`>=1.0.0${' '.repeat(250)}`]],
    ['build metadata (rule 2)', ['1.2.3+build']],
    ['a character outside the alphabet (rule 2)', ['!=1.2.3']],
    ['an uppercase V (rule 3)', ['V1.2.3']],
    ['a prerelease (rule 4)', ['1.2.3-alpha']],
    ['a hyphen without a space after it (rule 4)', ['1 -2']],
    ['a hyphen without a space before it (rule 4)', ['1- 2']],
    ['a refused prerelease beside an alternative that admits anything (rule 4)', ['* || 1.2.3-01']],
    ['a number after an x (rule 5)', ['1.x.3']],
    ['a number after a star (rule 5)', ['*.0']],
    ['a number after an uppercase X (rule 5)', ['X.0.2']],
    ['16 digits (rule 6)', ['9007199254740991']],
    ['a leading zero in a number (rule 7)', ['01.2.3']],
    ['a leading zero after an operator (rule 7)', ['>=1.02']],
    ['text the parser refuses (rule 8)', ['>=a']],
    ['a comparator that names the lowest prerelease (rule 9)', ['<*']],
    ['a comparator that admits nothing (rule 9)', ['>x']],
  ])('refuses %s', (_case, values) => {
    expect(readRange(values)).toBeNull()
  })

  it('reads a value of 256 characters', () => {
    expect(readRange([`>=1.0.0${' '.repeat(249)}`])).not.toBeNull()
  })
})

describe('selectHighest', () => {
  it.each([
    ['^0.3.0', '0.3.1'],
    ['0.x', '0.3.1'],
    ['~0.2', '0.2.0'],
    ['>=1', '2.0.0'],
    ['1.x', '1.0.0'],
    ['*', '2.0.0'],
    ['>=3', null],
  ])('selects for %j the version %j', (range, version) => {
    expect(select(range)).toBe(version)
  })

  it('answers the version as it was given', () => {
    const range = readRange(['1']) as Range
    const given = ['1.0.0', '1.10.0', '1.9.0']
    expect(selectHighest(range, given)).toBe(given[1])
  })
})
