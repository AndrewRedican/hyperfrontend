import { describe, expect, it } from 'vitest'
import { foldList } from './short-list'

/** Seven rows, ranked. */
const ROWS = ['Alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta']

/** A fold after three rows, filtered by the row itself. */
const OPTIONS = { limit: 3, textOf: (row: string): string => row }

describe('foldList', () => {
  it('shows the first rows of a long list and counts the rest', () => {
    expect(foldList(ROWS, OPTIONS, { query: '', open: false })).toEqual({ shown: ['Alpha', 'beta', 'gamma'], hidden: 4, folds: true })
  })

  it('shows a list whole where a fold would hide two rows or fewer', () => {
    expect(foldList(ROWS.slice(0, 5), OPTIONS, { query: '', open: false })).toEqual({ shown: ROWS.slice(0, 5), hidden: 0, folds: false })
  })

  it('shows every row once the reader asks for them', () => {
    expect(foldList(ROWS, OPTIONS, { query: '', open: true })).toEqual({ shown: ROWS, hidden: 0, folds: true })
  })

  it('keeps a row past the fold that must stay in view', () => {
    expect(foldList(ROWS, { ...OPTIONS, keep: (row) => row === 'zeta' }, { query: '', open: false }).shown).toEqual([
      'Alpha',
      'beta',
      'gamma',
      'zeta',
    ])
  })

  it('filters every row, folded or not, without regard to case or the space around what was typed', () => {
    expect(foldList(ROWS, OPTIONS, { query: ' ETA ', open: false })).toEqual({ shown: ['beta', 'zeta', 'eta'], hidden: 0, folds: true })
  })

  it('shows nothing where no row matches', () => {
    expect(foldList(ROWS, OPTIONS, { query: 'omega', open: false }).shown).toEqual([])
  })
})
