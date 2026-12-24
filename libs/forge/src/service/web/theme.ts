import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** A colour as each scheme shows it, each written `#rgb`, `#rrggbb` or `#rrggbbaa`. */
export type ForgeTone = {
  /** The colour on the light scheme. */
  readonly light: string
  /** The colour on the dark scheme. */
  readonly dark: string
}

/** The colours of a file's text by what each piece is. */
export type ForgeSyntax = {
  /** A word the language reserves. */
  readonly keyword: ForgeTone
  /** A text between quotes. */
  readonly text: ForgeTone
  /** A number, a boolean, a null. */
  readonly number: ForgeTone
  /** A comment. */
  readonly comment: ForgeTone
  /** A name that is declared, a key, a heading. */
  readonly name: ForgeTone
  /** Punctuation. */
  readonly mark: ForgeTone
}

/** The two font stacks, each a CSS `font-family` value of letters, digits, spaces, commas, quotes, hyphens and underscores. */
export type ForgeFonts = {
  /** Everything that is not code. */
  readonly text: string
  /** Code, ids and addresses. */
  readonly code: string
}

/** The values of the tokens every rule of the pages reads. The rules name no colour and no font of their own. */
export type ForgeTheme = {
  /** The page. */
  readonly surface: ForgeTone
  /** What stands on the page: a panel, a preview. */
  readonly raised: ForgeTone
  /** What is set into the page: code, a field. */
  readonly sunk: ForgeTone
  /** Text. */
  readonly ink: ForgeTone
  /** Text that is beside the point. */
  readonly muted: ForgeTone
  /** A rule between two things. */
  readonly line: ForgeTone
  /** A link, and what is chosen. */
  readonly accent: ForgeTone
  /** Text on the accent. */
  readonly onAccent: ForgeTone
  /** What changed lately. */
  readonly heat: ForgeTone
  /** What a change added. */
  readonly added: ForgeTone
  /** What a change removed, and what failed. */
  readonly removed: ForgeTone
  /** What is restricted or wants attention. */
  readonly notice: ForgeTone
  /** A file's text. */
  readonly syntax: ForgeSyntax
  /** The fonts. */
  readonly fonts: ForgeFonts
}

/**
 * Makes a tone.
 *
 * @param light - The colour on the light scheme.
 * @param dark - The colour on the dark scheme.
 * @returns The pair, frozen.
 */
function tone(light: string, dark: string): ForgeTone {
  return freeze({ light, dark })
}

/** Forge's own theme: paper, ink and one steel blue, with ember kept for what changed. */
export const DEFAULT_THEME: ForgeTheme = /*#__PURE__*/ freeze({
  surface: /*#__PURE__*/ tone('#f7f4ee', '#171614'),
  raised: /*#__PURE__*/ tone('#fffdf9', '#201e1b'),
  sunk: /*#__PURE__*/ tone('#efeae0', '#100f0e'),
  ink: /*#__PURE__*/ tone('#1d1b18', '#e9e4da'),
  muted: /*#__PURE__*/ tone('#655f56', '#a59e91'),
  line: /*#__PURE__*/ tone('#d6cfc1', '#39352f'),
  accent: /*#__PURE__*/ tone('#2a5a86', '#8fb7dc'),
  onAccent: /*#__PURE__*/ tone('#ffffff', '#10202e'),
  heat: /*#__PURE__*/ tone('#b94a14', '#f08a4b'),
  added: /*#__PURE__*/ tone('#2b7445', '#6fc08a'),
  removed: /*#__PURE__*/ tone('#ae4028', '#ee8a72'),
  notice: /*#__PURE__*/ tone('#7d5f0c', '#d9b44a'),
  syntax: /*#__PURE__*/ freeze({
    keyword: /*#__PURE__*/ tone('#7a3e9d', '#c79bdf'),
    text: /*#__PURE__*/ tone('#2c6a40', '#8fcf9f'),
    number: /*#__PURE__*/ tone('#9a4f14', '#e3a568'),
    comment: /*#__PURE__*/ tone('#6f695e', '#8f887b'),
    name: /*#__PURE__*/ tone('#2a5a86', '#8fb7dc'),
    mark: /*#__PURE__*/ tone('#655f56', '#a59e91'),
  }),
  fonts: /*#__PURE__*/ freeze({
    text: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif',
    code: 'ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace',
  }),
})

// note: The custom property each tone of a theme is written as, in the order the sheet lists them.
const TONES: readonly (readonly [string, (theme: ForgeTheme) => ForgeTone])[] = /*#__PURE__*/ freeze([
  ['surface', (theme: ForgeTheme) => theme.surface],
  ['raised', (theme: ForgeTheme) => theme.raised],
  ['sunk', (theme: ForgeTheme) => theme.sunk],
  ['ink', (theme: ForgeTheme) => theme.ink],
  ['muted', (theme: ForgeTheme) => theme.muted],
  ['line', (theme: ForgeTheme) => theme.line],
  ['accent', (theme: ForgeTheme) => theme.accent],
  ['on-accent', (theme: ForgeTheme) => theme.onAccent],
  ['heat', (theme: ForgeTheme) => theme.heat],
  ['added', (theme: ForgeTheme) => theme.added],
  ['removed', (theme: ForgeTheme) => theme.removed],
  ['notice', (theme: ForgeTheme) => theme.notice],
  ['syn-keyword', (theme: ForgeTheme) => theme.syntax.keyword],
  ['syn-text', (theme: ForgeTheme) => theme.syntax.text],
  ['syn-number', (theme: ForgeTheme) => theme.syntax.number],
  ['syn-comment', (theme: ForgeTheme) => theme.syntax.comment],
  ['syn-name', (theme: ForgeTheme) => theme.syntax.name],
  ['syn-mark', (theme: ForgeTheme) => theme.syntax.mark],
])

const COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

const FONT = /^[A-Za-z0-9 ,'"_-]+$/

/**
 * Tells whether a value is a record with exactly the members named.
 *
 * @param value - Anything.
 * @param names - The members it must have, and no other.
 * @returns `true` for such a record.
 */
function hasExactly(value: unknown, names: readonly string[]): value is Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null) return false
  const own = keys(value)
  return own.length === names.length && names.every((name) => own.includes(name))
}

/**
 * Tells whether a value is a tone: a colour for each scheme and nothing else.
 *
 * @param value - Anything.
 * @returns `true` for a tone.
 */
function isTone(value: unknown): boolean {
  return (
    hasExactly(value, ['light', 'dark']) &&
    [value['light'], value['dark']].every((colour) => typeof colour === 'string' && COLOUR.test(colour))
  )
}

/**
 * Tells whether a value is a font stack that can be written into a rule as it is.
 *
 * @param value - Anything.
 * @returns `true` for such a stack.
 */
function isFont(value: unknown): boolean {
  return typeof value === 'string' && value.length <= 200 && FONT.test(value)
}

const TONE_NAMES = /*#__PURE__*/ freeze([
  'surface',
  'raised',
  'sunk',
  'ink',
  'muted',
  'line',
  'accent',
  'onAccent',
  'heat',
  'added',
  'removed',
  'notice',
])

const SYNTAX_NAMES = /*#__PURE__*/ freeze(['keyword', 'text', 'number', 'comment', 'name', 'mark'])

/**
 * Checks a theme as a consumer gave it: every token present, no other member, every colour a hexadecimal colour and every font a plain
 * stack, so that what is written into the stylesheet is always a declaration and never more.
 *
 * @param theme - The option as given.
 * @returns The lines of what is wrong; none for a theme.
 *
 * @example A theme with a colour by name
 * ```typescript
 * themeProblems({ ...DEFAULT_THEME, ink: { light: 'black', dark: '#fff' } })
 * // => ['"theme.ink" must be a light and a dark colour, each written #rgb, #rrggbb or #rrggbbaa.']
 * ```
 */
export function themeProblems(theme: unknown): string[] {
  if (!hasExactly(theme, [...TONE_NAMES, 'syntax', 'fonts'])) return ['"theme" must have every member of ForgeTheme and no other.']
  const { syntax, fonts } = theme
  const colour = 'must be a light and a dark colour, each written #rgb, #rrggbb or #rrggbbaa.'
  return [
    ...TONE_NAMES.filter((name) => !isTone(theme[name])).map((name) => `"theme.${name}" ${colour}`),
    ...(hasExactly(syntax, SYNTAX_NAMES)
      ? SYNTAX_NAMES.filter((name) => !isTone(syntax[name])).map((name) => `"theme.syntax.${name}" ${colour}`)
      : ['"theme.syntax" must have every member of ForgeSyntax and no other.']),
    ...(hasExactly(fonts, ['text', 'code']) && isFont(fonts['text']) && isFont(fonts['code'])
      ? []
      : ['"theme.fonts" must be a text and a code font stack of letters, digits, spaces, commas, quotes, hyphens and underscores.']),
  ]
}

/**
 * Writes a theme as the custom properties the rules read: the light values on the root, and the dark ones where the reader's system asks
 * for dark and the reader has not chosen light, or where the reader chose dark.
 *
 * @param theme - A theme that passed `themeProblems`.
 * @returns The three rules.
 *
 * @example The head of an instance's stylesheet
 * ```typescript
 * tokensOf(DEFAULT_THEME)
 * // => ':root{--surface:#f7f4ee;…;color-scheme:light}\n@media (prefers-color-scheme:dark){:root:not([data-look=light]){--surface:#171614;…}}\n:root[data-look=dark]{…}'
 * ```
 */
export function tokensOf(theme: ForgeTheme): string {
  const light = TONES.map(([name, read]) => `--${name}:${read(theme).light}`).join(';')
  const dark = `${TONES.map(([name, read]) => `--${name}:${read(theme).dark}`).join(';')};color-scheme:dark`
  return [
    `:root{${light};--font-text:${theme.fonts.text};--font-code:${theme.fonts.code};color-scheme:light}`,
    `@media (prefers-color-scheme:dark){:root:not([data-look=light]){${dark}}}`,
    `:root[data-look=dark]{${dark}}`,
  ].join('\n')
}
