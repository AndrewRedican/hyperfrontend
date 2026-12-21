import type { ForgeTheme } from './theme'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { parseFloat } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { describe, expect, it } from '@hyperfrontend/testing'
import { sheetOf } from './sheet'
import { FRAME_RULES } from './sheet/frame'
import { PART_RULES } from './sheet/parts'
import { READING_RULES } from './sheet/reading'
import { DEFAULT_THEME, tokensOf } from './theme'

const SHEET = sheetOf(DEFAULT_THEME)
const TOKENS = tokensOf(DEFAULT_THEME)

// note: What the sheet holds after the theme's custom properties: Forge's own rules.
const RULES = SHEET.slice(TOKENS.length)

const OTHER: ForgeTheme = {
  ...DEFAULT_THEME,
  accent: { light: '#123456', dark: '#abcdef' },
  fonts: { text: 'Georgia, serif', code: 'Menlo, monospace' },
}

/**
 * Lists the custom properties a stylesheet reads.
 *
 * @param css - A stylesheet.
 * @returns The name of each property read through `var()`, once.
 */
function readIn(css: string): string[] {
  return from(createSet(from(css.matchAll(/var\((--[a-z-]+)/g), (match) => match[1] as string)))
}

/**
 * Lists the custom properties a stylesheet sets.
 *
 * @param css - A stylesheet.
 * @returns The name of each property a declaration gives a value, once.
 */
function setIn(css: string): string[] {
  return from(createSet(from(css.matchAll(/[{;](--[a-z-]+):/g), (match) => match[1] as string)))
}

/**
 * Reads what a stylesheet declares for a selector, in every rule that names it and whatever block the rule sits in.
 *
 * @param css - A stylesheet.
 * @param selector - One selector, written as the stylesheet writes it.
 * @returns Each declaration, as `property:value`, in the order of the stylesheet.
 */
function declared(css: string, selector: string): string[] {
  return css.split('}').flatMap((piece) => {
    const [declarations = '', selectors = ''] = piece.split('{').reverse()
    return selectors.trim().split(',').includes(selector) ? declarations.split(';') : []
  })
}

/**
 * Reads the values a stylesheet gives one property of a selector.
 *
 * @param css - A stylesheet.
 * @param selector - One selector, written as the stylesheet writes it.
 * @param property - Which declaration to read, by what it sets: `color`, or a custom property such as `--row`.
 * @returns Each value, in the order of the stylesheet, so that the one that wins among equals is last.
 */
function valuesOf(css: string, selector: string, property: string): string[] {
  return declared(css, selector)
    .filter((declaration) => declaration.startsWith(`${property}:`))
    .map((declaration) => declaration.slice(property.length + 1))
}

/**
 * Reads the rules a stylesheet holds inside a block.
 *
 * @param css - A stylesheet.
 * @param head - What opens the block: a media query.
 * @returns What stands between the braces of the first such block.
 */
function within(css: string, head: string): string {
  const start = css.indexOf(`${head}{`) + head.length + 1
  let depth = 1
  let end = start
  while (depth > 0 && end < css.length) {
    depth += css[end] === '{' ? 1 : css[end] === '}' ? -1 : 0
    end += 1
  }
  return css.slice(start, end - 1)
}

// note: The colours the rules read: every custom property they read that the theme sets, beside its two fonts.
const TONES = readIn(RULES).filter((name) => setIn(TOKENS).includes(name) && !name.startsWith('--font-'))

describe('sheetOf', () => {
  it('starts with the theme as custom properties', () => {
    expect(SHEET.slice(0, TOKENS.length)).toBe(TOKENS)
  })

  it('writes the rules of the frame, of what lists things and of what is read after them, and ends with a line end', () => {
    expect(RULES).toBe(`\n${FRAME_RULES}\n${PART_RULES}\n${READING_RULES}\n`)
  })

  it('writes the custom properties of the theme it is given', () => {
    expect(sheetOf(OTHER).slice(0, tokensOf(OTHER).length)).toBe(tokensOf(OTHER))
  })

  it('writes the same rules whatever the theme', () => {
    expect(sheetOf(OTHER).slice(tokensOf(OTHER).length)).toBe(RULES)
  })

  it.each([
    ['a reader who asks for nothing', ':root'],
    ['a reader whose system asks for the dark scheme', ':root:not([data-look=light])'],
    ['a reader who chose the dark scheme', ':root[data-look=dark]'],
  ])('sets every colour its rules read for %s', (_who, selector) => {
    const set = declared(TOKENS, selector)
    expect(TONES.filter((name) => !set.some((declaration) => declaration.startsWith(`${name}:`)))).toEqual([])
  })

  it.each([
    ['light to a reader who asks for nothing', ':root', 'light'],
    ['dark to a reader whose system asks for it', ':root:not([data-look=light])', 'dark'],
    ['dark to a reader who chose it', ':root[data-look=dark]', 'dark'],
  ])('tells the browser the scheme is %s', (_who, selector, scheme) => {
    expect(valuesOf(TOKENS, selector, 'color-scheme')).toEqual([scheme])
  })

  it('follows the system into the dark scheme only where the system asks for it, and never over a reader who chose light', () => {
    expect(within(SHEET, '@media (prefers-color-scheme:dark)')).toMatch(/^:root:not\(\[data-look=light\]\)\{[^{}]+\}$/)
  })

  it('sets the two fonts on the root alone, since no scheme changes them', () => {
    expect(
      [':root', ':root:not([data-look=light])', ':root[data-look=dark]'].map(
        (selector) => declared(TOKENS, selector).filter((declaration) => declaration.startsWith('--font-')).length
      )
    ).toEqual([2, 0, 0])
  })

  it('names its colours in the custom properties', () => {
    expect(TOKENS).toMatch(/--ink:#[0-9a-f]{6};/)
  })

  it.each([
    ['in hexadecimal digits', /#[0-9a-f]{3,8}\b/i],
    ['as red, green and blue', /rgba?\(/i],
    ['as hue, saturation and lightness', /hsla?\(/i],
    ['through another function of colour', /\b(?:hwb|lab|lch|oklab|oklch|color)\(/i],
    ['by name', /[:, (](?:white|black|red|green|blue|yellow|orange|purple|pink|brown|gr[ae]y|silver|gold|navy|teal|cyan|magenta)\b(?!-)/i],
  ])('names no colour %s in its rules', (_how, colour) => {
    expect(RULES).not.toMatch(colour)
  })

  it('names no font in its rules, which read the fonts of the theme or inherit one', () => {
    expect(
      from(RULES.matchAll(/font(?:-family)?:([^;}]*)/g), (match) => match[1] as string).filter(
        (font) => font !== 'inherit' && !/ var\(--font-(?:text|code)\)$/.test(font)
      )
    ).toEqual([])
  })

  it('reads no custom property in its rules that neither the theme nor a rule sets', () => {
    expect(readIn(RULES).filter((name) => ![...setIn(TOKENS), ...setIn(RULES)].includes(name))).toEqual([])
  })

  it('reads every custom property of the theme in its rules', () => {
    expect(setIn(TOKENS).filter((name) => !readIn(RULES).includes(name))).toEqual([])
  })

  it('closes every block its rules open', () => {
    expect(RULES.split('}')).toHaveLength(RULES.split('{').length)
  })

  it('fetches nothing: it imports no sheet and names no address', () => {
    expect(SHEET).not.toMatch(/@import|url\(|https?:/i)
  })
})

describe('a stylesheet, by the tones of its theme', () => {
  it.each([
    ['the page in the ink', 'body', 'color', 'var(--ink)'],
    ['the page on the surface', 'body', 'background', 'var(--surface)'],
    ['a link in the accent', 'a', 'color', 'var(--accent)'],
    ['a note in the muted tone', '.note', 'color', 'var(--muted)'],
    ['a chip that gives notice in the notice tone', '.chip.notice', 'color', 'var(--notice)'],
    ['a chip that tells of a break in the removed tone', '.chip.break', 'color', 'var(--removed)'],
    ['the button that goes on in the tone read on the accent', '.btn.go', 'color', 'var(--on-accent)'],
    ['the button that goes on on the accent', '.btn.go', 'background', 'var(--accent)'],
    ['a button that destroys in the removed tone', '.btn.danger', 'color', 'var(--removed)'],
    ['a panel on the raised ground', '.panel', 'background', 'var(--raised)'],
    ['the face that is shown in the tone of the surface', '.faces a[aria-current]', 'color', 'var(--surface)'],
    ['the face that is shown on the ink', '.faces a[aria-current]', 'background', 'var(--ink)'],
    ['a fact that needs attention in the notice tone', '.fact.warn', 'color', 'var(--notice)'],
    ['a fact that failed in the removed tone', '.fact.fail', 'color', 'var(--removed)'],
    ['an origin that needs attention in the notice tone', 'details.origin.warn>summary', 'color', 'var(--notice)'],
    ['an origin that failed in the removed tone', 'details.origin.fail>summary', 'color', 'var(--removed)'],
    ['the stance that is taken in the tone of the surface', '.stances a[aria-current]', 'color', 'var(--surface)'],
    ['the stance that is taken on the ink', '.stances a[aria-current]', 'background', 'var(--ink)'],
    ['the row of the file that is open on the sunk ground', '.row:has(>.name[aria-current])', 'background', 'var(--sunk)'],
    ['the mark of heat in the heat tone', '.heat', 'background', 'var(--heat)'],
    ['the lines added in the added tone', '.plus', 'color', 'var(--added)'],
    ['the lines removed in the removed tone', '.minus', 'color', 'var(--removed)'],
    ['a tool that has done its work in the added tone', '.tool.done', 'color', 'var(--added)'],
    ['a file on the sunk ground', '.blob', 'background', 'var(--sunk)'],
    ['a keyword in the keyword tone', '.k', 'color', 'var(--syn-keyword)'],
    ['a text in the text tone', '.s', 'color', 'var(--syn-text)'],
    ['a number in the number tone', '.n', 'color', 'var(--syn-number)'],
    ['a comment in the comment tone', '.c', 'color', 'var(--syn-comment)'],
    ['a name in the name tone', '.d', 'color', 'var(--syn-name)'],
    ['a mark in the mark tone', '.p', 'color', 'var(--syn-mark)'],
    ['the box of a task that is done on the accent', '.box.done', 'background', 'var(--accent)'],
  ])('writes %s', (_what, selector, property, value) => {
    expect(valuesOf(RULES, selector, property)).toEqual([value])
  })

  it.each([
    ['the page in the text font', 'body', 'font', '--font-text'],
    ['code in the code font', 'code', 'font', '--font-code'],
    ['a path in the code font', '.path', 'font', '--font-code'],
    ['the message of a commit in the code font', 'pre.message', 'font', '--font-code'],
    ['an outline in the accent around what the keyboard has reached', ':focus-visible', 'outline', '--accent'],
    ['the line an address points at in a tint of the accent', '.blob .code .l:target', 'background', '--accent'],
    ['the lines a diff adds in a tint of the added tone', '.diff .add', 'background', '--added'],
    ['the lines a diff removes in a tint of the removed tone', '.diff .del', 'background', '--removed'],
    ['the mark of a file that is not text as an outline in the heat tone', '.heat-in', 'border', '--heat'],
    ['the tick of a task that is done in the tone read on the accent', '.box.done::after', 'border', '--on-accent'],
    ['the height of a row from its stance', '.row', 'padding', '--row'],
  ])('writes %s', (_what, selector, property, name) => {
    expect(valuesOf(RULES, selector, property)).toEqual([expect.stringContaining(`var(${name}`)])
  })
})

describe('a stylesheet, for whoever reads a page', () => {
  it('hides the three icons of the look until one is chosen', () => {
    expect(valuesOf(RULES, '.look .i', 'display')).toEqual(['none'])
  })

  it.each([
    ['auto', 1],
    ['light', 2],
    ['dark', 3],
  ])('shows the icon of the look %s, the one written at place %d, when that look is chosen', (look, place) => {
    expect(valuesOf(RULES, `[data-look=${look}] .look .i:nth-child(${place})`, 'display')).toEqual(['inline'])
  })

  it('keeps what is only for a screen reader out of sight without hiding it from one', () => {
    const rule = declared(RULES, '.vh')
    expect({
      clipped: rule.includes('position:absolute') && rule.includes('overflow:hidden'),
      hidden: rule.includes('display:none') || rule.includes('visibility:hidden'),
    }).toEqual({ clipped: true, hidden: false })
  })

  it('keeps the link that skips to the content off the page until the keyboard reaches it', () => {
    expect({ away: valuesOf(RULES, '.skip', 'left'), reached: valuesOf(RULES, '.skip:focus', 'left') }).toEqual({
      away: [expect.stringMatching(/^-\d+rem$/)],
      reached: [expect.stringMatching(/^\.?\d/)],
    })
  })

  it.each(['.tool', '.btn'])(
    'gives %s more height under a coarse pointer than under a fine one, in a rule that comes later',
    (selector) => {
      const [fine, coarse] = valuesOf(FRAME_RULES, selector, 'min-height').map((height) => parseFloat(height))
      expect(coarse).toBeGreaterThan(fine as number)
    }
  )

  it.each(['.tool', '.btn'])('asks for the greater height of %s of a coarse pointer alone', (selector) => {
    expect(valuesOf(within(FRAME_RULES, '@media (pointer:coarse)'), selector, 'min-height')).toEqual([
      valuesOf(FRAME_RULES, selector, 'min-height')[1],
    ])
  })

  it('draws lines in the muted tone and muted text in the ink for a reader who asks for more contrast', () => {
    expect(declared(within(RULES, '@media (prefers-contrast:more)'), ':root')).toEqual(
      expect.arrayContaining(['--line:var(--muted)', '--muted:var(--ink)'])
    )
  })

  it('stops every transition and animation for a reader who asks for less motion', () => {
    expect(declared(within(RULES, '@media (prefers-reduced-motion:reduce)'), '*')).toEqual(
      expect.arrayContaining(['transition:none!important', 'animation:none!important'])
    )
  })

  it.each([
    ['a-l', 'left'],
    ['a-c', 'center'],
    ['a-r', 'right'],
  ])('aligns a cell of the class %s to the %s', (name, side) => {
    expect(valuesOf(RULES, `.${name}`, 'text-align')).toEqual([side])
  })

  it('gives the rows of each of the three stances a height of their own', () => {
    expect(createSet(['read', 'inspect', 'trace'].flatMap((stance) => valuesOf(RULES, `[data-stance=${stance}]`, '--row'))).size).toBe(3)
  })

  it('fades the mark of the two lower steps of heat, the lowest the most', () => {
    const steps = ['.heat-1', '.heat-2'].flatMap((step) => valuesOf(RULES, step, 'opacity')).map((opacity) => parseFloat(opacity))
    expect({ steps: steps.length, rising: steps.every((step, at) => step > (steps[at - 1] ?? 0) && step < 1) }).toEqual({
      steps: 2,
      rising: true,
    })
  })

  it('turns the chevron of a directory that is unfolded', () => {
    expect(valuesOf(RULES, '.row .unfold[aria-expanded=true] .i', 'transform')).toEqual([expect.stringMatching(/^rotate\(/)])
  })

  it('sets the tree beside what is read on a wide screen and nowhere else', () => {
    expect({
      anywhere: valuesOf(PART_RULES, '.split', 'grid-template-columns').length,
      wide: valuesOf(within(PART_RULES, '@media (min-width:62rem)'), '.split', 'grid-template-columns').length,
    }).toEqual({ anywhere: 1, wide: 1 })
  })

  it('never lets a row grow wider than its list', () => {
    expect(declared(RULES, '.row')).toContain('min-width:0')
  })

  it('keeps the line numbers in place while the code scrolls sideways, and out of what is selected', () => {
    expect(declared(RULES, '.blob .lines')).toEqual(expect.arrayContaining(['position:sticky', 'left:0', 'user-select:none']))
  })

  it.each([
    ['a wide file scroll sideways inside itself', '.blob', 'overflow-x:auto'],
    ['a wide diff scroll sideways inside its file', '.diff', 'overflow-x:auto'],
    ['the message of a commit wrap', 'pre.message', 'white-space:pre-wrap'],
    ['an item of a task list go without the bullet of a list', '.prose li.task', 'list-style:none'],
    ['a picture in prose grow no wider than the prose', '.prose img', 'max-width:100%'],
  ])('lets %s', (_what, selector, declaration) => {
    expect(declared(RULES, selector)).toContain(declaration)
  })
})
