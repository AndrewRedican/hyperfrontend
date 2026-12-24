import { createHash } from 'node:crypto'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

// note: Twelve hues of one weight, each dark enough for white ink and clear of a light and a dark page.
const HUES = /*#__PURE__*/ freeze([
  '#b4472e',
  '#a8581a',
  '#8a6a12',
  '#5f7a1c',
  '#2f7d4a',
  '#1d7a70',
  '#1f7396',
  '#2f63b8',
  '#5557c4',
  '#7a4bb8',
  '#a0409a',
  '#b03d68',
])

// note: The dies, the outline a mark is struck into, on a field of 48: a round, a cut square, a hexagon, a shield and an arch.
const DIES = /*#__PURE__*/ freeze([
  'M24 3a21 21 0 1 0 0 42a21 21 0 1 0 0-42z',
  'M12 4h24l8 8v24l-8 8H12l-8-8V12z',
  'M24 2.5l18.6 10.75v21.5L24 45.5 5.4 34.75v-21.5z',
  'M5 5h38v22c0 9-8 15-19 18.5C13 42 5 36 5 27z',
  'M5 44V22a19 19 0 0 1 38 0v22z',
])

// note: The lattice a glyph is drawn on: three columns and three rows of points.
const COLUMNS = /*#__PURE__*/ freeze([15, 24, 33])
const ROWS = /*#__PURE__*/ freeze([14, 24, 34])

// note: The strokes a glyph is chosen from, as column and row of each end, given for the left half. One off the centre line is struck again mirrored.
const STROKES: readonly (readonly [number, number, number, number])[] = /*#__PURE__*/ freeze([
  [1, 0, 1, 1],
  [1, 1, 1, 2],
  [0, 0, 0, 1],
  [0, 1, 0, 2],
  [0, 0, 1, 0],
  [0, 1, 1, 1],
  [0, 2, 1, 2],
  [0, 0, 1, 1],
  [0, 2, 1, 1],
  [0, 1, 1, 0],
  [0, 1, 1, 2],
])

/**
 * Writes one stroke between two points of the lattice.
 *
 * @param stroke - The column and the row of each end.
 * @param mirrored - Whether it is struck on the right half.
 * @returns The path's two commands.
 */
function segment(stroke: readonly [number, number, number, number], mirrored: boolean): string {
  const [fromColumn, fromRow, toColumn, toRow] = stroke
  const column = (index: number): number => COLUMNS[mirrored ? 2 - index : index] as number
  return `M${column(fromColumn)} ${ROWS[fromRow]}L${column(toColumn)} ${ROWS[toRow]}`
}

/**
 * Reads a glyph from a digest: three to five of the strokes, none twice, each off the centre line also mirrored.
 *
 * @param digest - At least eight bytes.
 * @returns The glyph's path.
 */
function glyphOf(digest: Buffer): string {
  const left = STROKES.map((_, index) => index)
  const chosen: number[] = []
  for (let pick = 0; pick < 3 + ((digest[2] as number) % 3); pick += 1)
    chosen.push(...left.splice((digest[3 + pick] as number) % left.length, 1))
  return chosen
    .sort((one, other) => one - other)
    .map((index) => STROKES[index] as readonly [number, number, number, number])
    .map((stroke) => `${segment(stroke, false)}${stroke[0] === 1 && stroke[2] === 1 ? '' : segment(stroke, true)}`)
    .join('')
}

/**
 * Draws the touchmark of a signed-in person: a die in one of twelve hues with a glyph struck into it, all read from the SHA-256 of the
 * issuer and the subject under a fixed label. No secret of the instance is in it, so the same person has the same mark wherever their
 * provider gives the same subject; and the mark is a projection of the digest, so neither can be read back from it.
 *
 * @param issuer - The provider's issuer.
 * @param subject - The person's subject at it.
 * @returns The mark as an inline SVG of the class `tm`, which a reader of the page aloud is not told of.
 *
 * @example Beside the link to a person's own profile
 * ```typescript
 * `<a href="/-/profile" aria-label="Your profile">${touchmark(caller.issuer, caller.subject)}</a>`
 * ```
 */
export function touchmark(issuer: string, subject: string): string {
  const digest = createHash('sha256').update(`forge-touchmark-v1\n${issuer}\n${subject}`).digest()
  return `<svg class="tm" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path d="${DIES[(digest[1] as number) % DIES.length]}" fill="${HUES[(digest[0] as number) % HUES.length]}"/><path d="${glyphOf(digest)}" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round"/></svg>`
}

/**
 * Draws the mark of a name written in a commit, which is no identity: the same glyph in outline and in the colour of the text around it,
 * read from the name alone. Solid means signed in; outline means written in a commit.
 *
 * @param name - The author's name as the commit holds it.
 * @returns The mark as an inline SVG of the classes `tm` and `tm-name`.
 *
 * @example Beside a commit's author
 * ```typescript
 * `${nameMark(commit.author)} ${escapeHtml(commit.author)}`
 * ```
 */
export function nameMark(name: string): string {
  const digest = createHash('sha256').update(`forge-namemark-v1\n${name}`).digest()
  return `<svg class="tm tm-name" viewBox="0 0 48 48" width="20" height="20" fill="none" stroke="currentColor" aria-hidden="true"><path d="${DIES[(digest[1] as number) % DIES.length]}" stroke-width="2" opacity=".5"/><path d="${glyphOf(digest)}" stroke-width="4.5" stroke-linecap="round"/></svg>`
}
