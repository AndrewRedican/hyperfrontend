import { describe, expect, it } from '@hyperfrontend/testing'
import { advanceOf, textWidth } from './widths'

// note: every character of the table, U+0020 to U+007E in order
const PRINTABLE = ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~'

describe('advanceOf', () => {
  it('holds the recorded advances of characters across the table', () => {
    expect([' ', '%', '0', '@', 'M', 'W', 'i', 'm', '~'].map(advanceOf)).toEqual([720, 2204, 1302, 2048, 1726, 2025, 562, 1992, 1676])
  })

  it('holds 95 advances that sum to the recorded total', () => {
    expect([...PRINTABLE].reduce((sum, character) => sum + advanceOf(character), 0)).toBe(119696)
  })

  it("draws the en dash of a range at its own advance, a digit's", () => {
    expect([advanceOf('–'), advanceOf('0')]).toEqual([1302, 1302])
  })

  it('draws a character outside the table at the advance of M', () => {
    expect(['✓', 'é', '\u001f', '\u007f'].map(advanceOf)).toEqual([1726, 1726, 1726, 1726])
  })

  it('draws an empty text at the advance of M', () => {
    expect(advanceOf('')).toBe(1726)
  })
})

describe('textWidth', () => {
  it('measures a text at 11 units from the advances, to hundredths', () => {
    expect(['build', 'passing', 'minified size', ''].map(textWidth)).toEqual([26.71, 41.75, 68.94, 0])
  })
})
