import { describe, expect, it } from 'vitest'
import { revealOffset } from './nav-reveal'

describe('revealOffset', () => {
  const column = { top: 100, bottom: 500 }

  it('leaves an entry that is wholly in view where it is', () => {
    expect(revealOffset(column, { top: 200, bottom: 240 })).toBe(0)
  })

  it('brings an entry below the column to its middle', () => {
    expect(revealOffset(column, { top: 1000, bottom: 1040 })).toBe(720)
  })

  it('brings an entry above the column to its middle', () => {
    expect(revealOffset(column, { top: -300, bottom: -260 })).toBe(-580)
  })

  it('moves an entry the column cuts in half', () => {
    expect(revealOffset(column, { top: 480, bottom: 520 })).toBe(200)
  })
})
