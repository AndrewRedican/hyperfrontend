import type { GeneratedRow, WrittenRow } from './__test-utils__/select-oracle'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ADVERSARIAL_ROWS, CLEAN_ROWS, ORACLE_POOL, WRITTEN_ROWS } from './__test-utils__/select-oracle'
import { readRange, selectHighest } from './select'

/** A row of the table, read: the range, its versions, and node-semver's answers. */
interface Row {
  /** The range. */
  readonly range: string
  /** The versions it is asked of. */
  readonly versions: readonly string[]
  /** node-semver's normalised range, or null where it refuses the range. */
  readonly valid: string | null
  /** node-semver's selection, or null where it selects nothing. */
  readonly selected: string | null
}

/**
 * Reads a generated row: four fields joined by tabs, the versions a mask over the pool and the last two empty for null.
 *
 * @param row - The row as recorded.
 * @returns The row, read.
 */
function generated(row: GeneratedRow): Row {
  const [range = '', mask = '', valid = '', selected = ''] = row.split('\t')
  const versions = ORACLE_POOL.filter((_version, index) => {
    const nibble = parseInt(mask.charAt(mask.length - 1 - (index >> 2)), 16)
    return ((nibble >> (index & 3)) & 1) === 1
  })
  return { range, versions, valid: valid === '' ? null : valid, selected: selected === '' ? null : selected }
}

/**
 * Reads a written row.
 *
 * @param row - The row as recorded.
 * @returns The row, read.
 */
function written(row: WrittenRow): Row {
  const [range, versions, valid, selected] = row
  return { range, versions, valid, selected }
}

/**
 * Finds where the host parts from node-semver on a row: it accepts a range node-semver refuses, or selects another version.
 *
 * @param row - A row of any of the three tables, read.
 * @returns What the host did, or null where it agrees.
 */
function disagreement(row: Row): string | null {
  const range = readRange([row.range])
  if (range === null) {
    return null
  }
  if (row.valid === null) {
    return `${row.range}: accepted by the host alone`
  }
  const selected = selectHighest(range, row.versions)
  return selected === row.selected ? null : `${row.range}: the host selects ${selected}, npm ${row.selected}`
}

const clean = CLEAN_ROWS.map(generated)
const adversarial = ADVERSARIAL_ROWS.map(generated)
const hand = WRITTEN_ROWS.map(written)

describe('the selection against node-semver', () => {
  it('agrees on every clean row it accepts', () => {
    expect(clean.map(disagreement).filter((found) => found !== null)).toEqual([])
  })

  it('agrees on every adversarial row it accepts', () => {
    expect(adversarial.map(disagreement).filter((found) => found !== null)).toEqual([])
  })

  it('agrees on every written row it accepts', () => {
    expect(hand.map(disagreement).filter((found) => found !== null)).toEqual([])
  })

  it('accepts most clean rows, so a reader that refuses everything cannot pass', () => {
    expect(clean.filter((row) => readRange([row.range]) !== null).length).toBeGreaterThan(clean.length / 2)
  })

  it('selects among the shells the versions the built service expects', () => {
    const select = (range: string, versions: readonly string[]): string | null => {
      const parsed = readRange([range])
      return parsed === null ? null : selectHighest(parsed, versions)
    }
    expect({
      clock: select('^0.3.0', ['0.3.0']),
      heartbeat: select('0.x', ['0.2.0']),
      above: select('>=1', ['0.2.0']),
      prerelease: readRange(['^0.3.0-0']),
    }).toEqual({ clock: '0.3.0', heartbeat: '0.2.0', above: null, prerelease: null })
  })
})
