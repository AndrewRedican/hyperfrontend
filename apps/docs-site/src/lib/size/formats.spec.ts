import type { FormatRow } from './formats'
import type { SizeFile } from './report'
import { describe, expect, it } from 'vitest'
import { REPORT, file } from './__test-utils__/report'
import { formatRows } from './formats'

/**
 * The rows of the fixture holding these files in place of its own.
 *
 * @param files - What the tarball holds in this case
 * @returns The comparison of the formats those are in
 */
function rowsOf(files: readonly SizeFile[]): FormatRow[] {
  return formatRows({ ...REPORT, files })
}

describe('formatRows', () => {
  it('lists the rows that hold a file, in a fixed order', () => {
    expect(formatRows(REPORT).map((row) => [row.label, row.files])).toEqual([
      ['ESM', 5],
      ['CommonJS', 1],
      ['IIFE', 2],
      ['Declarations', 2],
      ['Docs and licences', 1],
      ['Executables', 1],
      ['Other files', 1],
    ])
  })

  it('puts every file in exactly one row, so the rows add up to the unpacked size', () => {
    expect(formatRows(REPORT).reduce((total, row) => total + row.published[0], 0)).toBe(REPORT.unpacked)
  })

  it('sums a row as the tarball holds it and as its code minifies', () => {
    expect(formatRows(REPORT)[0]).toEqual({
      key: 'esm',
      label: 'ESM',
      group: 'code',
      files: 5,
      published: [4700, 2350, 1175],
      minified: [470, 235, 117],
    })
  })

  it('counts a browser bundle shipped plain and minified once, by its minified file', () => {
    expect(formatRows(REPORT)[2]?.minified).toEqual([12, 6, 3])
  })

  it('counts the pair once where the minified file is listed first', () => {
    const pair = [
      file('index.iife.min.js', 'own', 120, { format: 'iife', minified: true }),
      file('index.iife.js', 'own', 300, { format: 'iife' }),
    ]
    expect(rowsOf(pair)[0]?.minified).toEqual([12, 6, 3])
  })

  it('counts a browser bundle shipped plain alone by itself', () => {
    expect(rowsOf([file('index.umd.js', 'own', 300, { format: 'umd' })])[0]).toEqual(
      expect.objectContaining({ label: 'UMD', minified: [30, 15, 7] })
    )
  })

  it('holds no minified figure for files that are no code', () => {
    expect(formatRows(REPORT).filter((row) => row.group === 'other' && row.minified !== null)).toEqual([])
  })

  it('holds no minified figure for code no consumer loads', () => {
    expect(rowsOf([file('cli.js', 'own', 300, { format: 'script', loaded: null })])[0]).toEqual(
      expect.objectContaining({ label: 'Scripts', group: 'code', minified: null })
    )
  })

  it('keeps the raw size of an executable in its compressed figures', () => {
    expect(formatRows(REPORT).find((row) => row.key === 'binary')?.published).toEqual([300, 300, 300])
  })

  it('takes licences with the docs', () => {
    expect(rowsOf([file('LICENSE.md', 'licences', 10), file('README.md', 'docs', 20)]).map((row) => [row.label, row.files])).toEqual([
      ['Docs and licences', 2],
    ])
  })
})
