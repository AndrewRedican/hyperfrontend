import type { ForgeTone } from '@hyperfrontend/forge/service'
import { defineForge } from '@hyperfrontend/forge/service'
import { describe, expect, it } from '@hyperfrontend/testing'
import config from '../service.config'
import { MARKS, THEME } from './look'

/**
 * Reads how bright a colour is, as the contrast of two colours is worked out from.
 *
 * @param colour - A colour as six hexadecimal digits after a number sign.
 * @returns The relative luminance, from 0 to 1.
 */
function luminance(colour: string): number {
  const [red, green, blue] = [1, 3, 5].map((at) => {
    const channel = parseInt(colour.slice(at, at + 2), 16) / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * (red as number) + 0.7152 * (green as number) + 0.0722 * (blue as number)
}

/**
 * Works out the contrast of two colours.
 *
 * @param one - A colour.
 * @param other - The colour it stands on, or that stands on it.
 * @returns The ratio, from 1 to 21.
 */
function contrast(one: string, other: string): number {
  const [dim, bright] = [luminance(one), luminance(other)].sort((left, right) => left - right)
  return ((bright as number) + 0.05) / ((dim as number) + 0.05)
}

/** What is read on what: each text of the theme with every ground it is set on. */
const READ: readonly (readonly [string, ForgeTone, ForgeTone])[] = [
  ['ink on the page', THEME.ink, THEME.surface],
  ['ink on a panel', THEME.ink, THEME.raised],
  ['ink on code', THEME.ink, THEME.sunk],
  ['muted on the page', THEME.muted, THEME.surface],
  ['muted on a panel', THEME.muted, THEME.raised],
  ['a link on the page', THEME.accent, THEME.surface],
  ['a link on a panel', THEME.accent, THEME.raised],
  ['text on the accent', THEME.onAccent, THEME.accent],
  ['a keyword in code', THEME.syntax.keyword, THEME.sunk],
  ['a text in code', THEME.syntax.text, THEME.sunk],
  ['a number in code', THEME.syntax.number, THEME.sunk],
  ['a comment in code', THEME.syntax.comment, THEME.sunk],
  ['a name in code', THEME.syntax.name, THEME.sunk],
]

describe('the look of the pages', () => {
  it('is a theme and marks Forge takes', () => {
    expect(() => defineForge({ settings: config.immutable, theme: THEME, marks: MARKS })).not.toThrow()
  })

  it('keeps every text readable on its ground in the light scheme', () => {
    expect(READ.filter(([, text, ground]) => contrast(text.light, ground.light) < 4.5).map(([name]) => name)).toEqual([])
  })

  it('keeps every text readable on its ground in the dark scheme', () => {
    expect(READ.filter(([, text, ground]) => contrast(text.dark, ground.dark) < 4.5).map(([name]) => name)).toEqual([])
  })

  it('colours the top face of the mark in a page with the text, so one drawing serves both schemes', () => {
    expect(MARKS.mark).toContain('fill="currentColor"')
  })

  it('names every colour of the icon itself, since a tab gives it no text colour', () => {
    expect(MARKS.icon).not.toContain('currentColor')
  })
})
