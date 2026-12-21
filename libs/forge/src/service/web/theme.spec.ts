import type { ForgeTheme, ForgeTone } from './theme'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries, fromEntries, isFrozen } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import { DEFAULT_THEME, themeProblems, tokensOf } from './theme'

const COLOUR = 'must be a light and a dark colour, each written #rgb, #rrggbb or #rrggbbaa.'
const WHOLE = '"theme" must have every member of ForgeTheme and no other.'
const FONTS = '"theme.fonts" must be a text and a code font stack of letters, digits, spaces, commas, quotes, hyphens and underscores.'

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
  ['ink on the page', DEFAULT_THEME.ink, DEFAULT_THEME.surface],
  ['ink on a panel', DEFAULT_THEME.ink, DEFAULT_THEME.raised],
  ['ink on code', DEFAULT_THEME.ink, DEFAULT_THEME.sunk],
  ['muted on the page', DEFAULT_THEME.muted, DEFAULT_THEME.surface],
  ['muted on a panel', DEFAULT_THEME.muted, DEFAULT_THEME.raised],
  ['a link on the page', DEFAULT_THEME.accent, DEFAULT_THEME.surface],
  ['a link on a panel', DEFAULT_THEME.accent, DEFAULT_THEME.raised],
  ['text on the accent', DEFAULT_THEME.onAccent, DEFAULT_THEME.accent],
  ['a keyword in code', DEFAULT_THEME.syntax.keyword, DEFAULT_THEME.sunk],
  ['a text in code', DEFAULT_THEME.syntax.text, DEFAULT_THEME.sunk],
  ['a number in code', DEFAULT_THEME.syntax.number, DEFAULT_THEME.sunk],
  ['a comment in code', DEFAULT_THEME.syntax.comment, DEFAULT_THEME.sunk],
  ['a name in code', DEFAULT_THEME.syntax.name, DEFAULT_THEME.sunk],
]

/**
 * Lays members over Forge's own theme.
 *
 * @param over - The members that differ.
 * @returns A theme of any shape.
 */
function themeWith(over: Readonly<Record<string, unknown>>): unknown {
  return { ...DEFAULT_THEME, ...over }
}

/**
 * Copies a record under other names.
 *
 * @param record - The record copied.
 * @param rename - Answers the name a member is copied under, or `null` to leave the member out.
 * @returns The copy.
 */
function renamed(record: object, rename: (name: string) => string | null): Readonly<Record<string, unknown>> {
  return fromEntries(entries(record).flatMap(([name, value]) => (rename(name) === null ? [] : [[rename(name) as string, value]])))
}

/**
 * Reads the declarations of one of the three rules a theme is written as.
 *
 * @param theme - The theme written.
 * @param rule - Which rule: 0 for the root, 1 for the system's dark scheme, 2 for the dark scheme a reader chose.
 * @returns Each declaration as its property and its value.
 */
function declarationsOf(theme: ForgeTheme, rule: number): readonly (readonly [string, string])[] {
  const line = tokensOf(theme).split(/\r?\n/)[rule] as string
  return line
    .slice(line.lastIndexOf('{') + 1, line.indexOf('}'))
    .split(';')
    .map((declaration) => [declaration.slice(0, declaration.indexOf(':')), declaration.slice(declaration.indexOf(':') + 1)])
}

describe('DEFAULT_THEME', () => {
  it('is a theme with nothing wrong', () => {
    expect(themeProblems(DEFAULT_THEME)).toEqual([])
  })

  it('keeps every text readable on its ground in the light scheme', () => {
    expect(READ.filter(([, text, ground]) => contrast(text.light, ground.light) < 4.5).map(([name]) => name)).toEqual([])
  })

  it('keeps every text readable on its ground in the dark scheme', () => {
    expect(READ.filter(([, text, ground]) => contrast(text.dark, ground.dark) < 4.5).map(([name]) => name)).toEqual([])
  })

  it('cannot be changed by whoever reads it', () => {
    expect(
      [DEFAULT_THEME, DEFAULT_THEME.ink, DEFAULT_THEME.syntax, DEFAULT_THEME.syntax.name, DEFAULT_THEME.fonts].filter(
        (part) => !isFrozen(part)
      )
    ).toEqual([])
  })
})

describe('themeProblems', () => {
  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a text', 'dark'],
    ['a theme with a member nobody names', themeWith({ glow: DEFAULT_THEME.heat })],
    ['a theme without its fonts', renamed(DEFAULT_THEME, (name) => (name === 'fonts' ? null : name))],
    ['a theme whose ink goes by another name', renamed(DEFAULT_THEME, (name) => (name === 'ink' ? 'text' : name))],
  ])('refuses %s whole', (_name, theme) => {
    expect(themeProblems(theme)).toEqual([WHOLE])
  })

  it.each([
    ['a colour by name', { light: 'black', dark: '#fff' }],
    ['a colour of five digits', { light: '#12345', dark: '#fff' }],
    ['a colour that closes its declaration', { light: '#fff;}body{display:none', dark: '#fff' }],
    ['a colour that is no text', { light: 0xffffff, dark: '#fff' }],
    ['a tone without its dark colour', { light: '#fff' }],
    ['a tone of a member nobody names', { light: '#fff', dusk: '#000' }],
    ['a tone with a third colour', { light: '#fff', dark: '#000', dusk: '#333' }],
    ['a tone that is one colour', '#fff'],
    ['no tone', null],
  ])('refuses %s', (_name, ink) => {
    expect(themeProblems(themeWith({ ink }))).toEqual([`"theme.ink" ${COLOUR}`])
  })

  it.each([
    ['three digits', '#abc'],
    ['six digits', '#a1b2c3'],
    ['eight digits, the last two its opacity', '#a1b2c380'],
    ['capital digits', '#A1B2C3'],
  ])('takes a colour of %s', (_name, colour) => {
    expect(themeProblems(themeWith({ ink: { light: colour, dark: colour } }))).toEqual([])
  })

  it('names every tone that is wrong, in the order of the theme', () => {
    expect(themeProblems(themeWith({ notice: 'amber', surface: { light: 'white', dark: 'black' } }))).toEqual([
      `"theme.surface" ${COLOUR}`,
      `"theme.notice" ${COLOUR}`,
    ])
  })

  it.each([
    ['a syntax that is no object', 'bright'],
    ['a syntax without its comments', renamed(DEFAULT_THEME.syntax, (name) => (name === 'comment' ? null : name))],
    ['a syntax whose marks go by another name', renamed(DEFAULT_THEME.syntax, (name) => (name === 'mark' ? 'operator' : name))],
    ['a syntax with a member nobody names', { ...DEFAULT_THEME.syntax, operator: DEFAULT_THEME.syntax.mark }],
  ])('refuses %s', (_name, syntax) => {
    expect(themeProblems(themeWith({ syntax }))).toEqual(['"theme.syntax" must have every member of ForgeSyntax and no other.'])
  })

  it('names every colour of the syntax that is wrong', () => {
    expect(
      themeProblems(themeWith({ syntax: { ...DEFAULT_THEME.syntax, keyword: { light: 'purple', dark: '#fff' }, mark: null } }))
    ).toEqual([`"theme.syntax.keyword" ${COLOUR}`, `"theme.syntax.mark" ${COLOUR}`])
  })

  it.each([
    ['fonts that are no object', 'serif'],
    ['fonts without a code stack', { text: 'serif' }],
    ['fonts with a third stack', { text: 'serif', code: 'monospace', title: 'serif' }],
    ['a stack that ends its declaration', { text: 'serif;color:red', code: 'monospace' }],
    ['a stack that closes its rule', { text: 'serif', code: 'monospace}body{display:none' }],
    ['a stack that loads from an address', { text: 'url(https://fonts.example/a.woff2)', code: 'monospace' }],
    ['an empty stack', { text: '', code: 'monospace' }],
    ['a stack of more than 200 characters', { text: 'serif', code: 'a'.repeat(201) }],
    ['a stack that is no text', { text: ['serif'], code: 'monospace' }],
  ])('refuses %s', (_name, fonts) => {
    expect(themeProblems(themeWith({ fonts }))).toEqual([FONTS])
  })

  it('takes a stack of exactly 200 characters with quoted names', () => {
    expect(
      themeProblems(themeWith({ fonts: { text: `"Source Sans 3", 'Fira_Sans', ${'a'.repeat(170)}`, code: 'a'.repeat(200) } }))
    ).toEqual([])
  })

  it('lists the tones, then the syntax, then the fonts', () => {
    expect(themeProblems(themeWith({ heat: 'ember', syntax: null, fonts: null }))).toEqual([
      `"theme.heat" ${COLOUR}`,
      '"theme.syntax" must have every member of ForgeSyntax and no other.',
      FONTS,
    ])
  })
})

describe('tokensOf', () => {
  it('writes three rules: the root, the dark scheme of the system unless the reader chose light, and the dark scheme the reader chose', () => {
    expect(
      tokensOf(DEFAULT_THEME)
        .split(/\r?\n/)
        .map((rule) => rule.slice(0, rule.lastIndexOf('{') + 1))
    ).toEqual([':root{', '@media (prefers-color-scheme:dark){:root:not([data-look=light]){', ':root[data-look=dark]{'])
  })

  it('writes the light colour of every tone on the root, then the fonts, and says the scheme is light', () => {
    expect(declarationsOf(DEFAULT_THEME, 0)).toEqual([
      ['--surface', DEFAULT_THEME.surface.light],
      ['--raised', DEFAULT_THEME.raised.light],
      ['--sunk', DEFAULT_THEME.sunk.light],
      ['--ink', DEFAULT_THEME.ink.light],
      ['--muted', DEFAULT_THEME.muted.light],
      ['--line', DEFAULT_THEME.line.light],
      ['--accent', DEFAULT_THEME.accent.light],
      ['--on-accent', DEFAULT_THEME.onAccent.light],
      ['--heat', DEFAULT_THEME.heat.light],
      ['--added', DEFAULT_THEME.added.light],
      ['--removed', DEFAULT_THEME.removed.light],
      ['--notice', DEFAULT_THEME.notice.light],
      ['--syn-keyword', DEFAULT_THEME.syntax.keyword.light],
      ['--syn-text', DEFAULT_THEME.syntax.text.light],
      ['--syn-number', DEFAULT_THEME.syntax.number.light],
      ['--syn-comment', DEFAULT_THEME.syntax.comment.light],
      ['--syn-name', DEFAULT_THEME.syntax.name.light],
      ['--syn-mark', DEFAULT_THEME.syntax.mark.light],
      ['--font-text', DEFAULT_THEME.fonts.text],
      ['--font-code', DEFAULT_THEME.fonts.code],
      ['color-scheme', 'light'],
    ])
  })

  it.each([
    ['where the system asks for dark', 1],
    ['where the reader chose dark', 2],
  ])('writes the dark colour of every tone %s, and says the scheme is dark', (_name, rule) => {
    expect(declarationsOf(DEFAULT_THEME, rule)).toEqual([
      ['--surface', DEFAULT_THEME.surface.dark],
      ['--raised', DEFAULT_THEME.raised.dark],
      ['--sunk', DEFAULT_THEME.sunk.dark],
      ['--ink', DEFAULT_THEME.ink.dark],
      ['--muted', DEFAULT_THEME.muted.dark],
      ['--line', DEFAULT_THEME.line.dark],
      ['--accent', DEFAULT_THEME.accent.dark],
      ['--on-accent', DEFAULT_THEME.onAccent.dark],
      ['--heat', DEFAULT_THEME.heat.dark],
      ['--added', DEFAULT_THEME.added.dark],
      ['--removed', DEFAULT_THEME.removed.dark],
      ['--notice', DEFAULT_THEME.notice.dark],
      ['--syn-keyword', DEFAULT_THEME.syntax.keyword.dark],
      ['--syn-text', DEFAULT_THEME.syntax.text.dark],
      ['--syn-number', DEFAULT_THEME.syntax.number.dark],
      ['--syn-comment', DEFAULT_THEME.syntax.comment.dark],
      ['--syn-name', DEFAULT_THEME.syntax.name.dark],
      ['--syn-mark', DEFAULT_THEME.syntax.mark.dark],
      ['color-scheme', 'dark'],
    ])
  })

  it('closes the rule and the media query of the dark scheme of the system', () => {
    expect((tokensOf(DEFAULT_THEME).split(/\r?\n/)[1] as string).endsWith(';color-scheme:dark}}')).toBe(true)
  })

  it('writes the colours of the theme it is given', () => {
    expect(tokensOf({ ...DEFAULT_THEME, accent: { light: '#2563eb', dark: '#60a5fa' } }).split('--accent:')).toEqual([
      expect.any(String),
      expect.stringMatching(/^#2563eb;/),
      expect.stringMatching(/^#60a5fa;/),
      expect.stringMatching(/^#60a5fa;/),
    ])
  })
})
