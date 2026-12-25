import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

// ref: Verdana Version 2.35, the core fonts package's verdan32.exe; advance widths read once from its hmtx table, 2048 units an em, U+0020 to U+007E in order
const ADVANCES: readonly number[] = freeze([
  720, 806, 940, 1676, 1302, 2204, 1488, 550, 930, 930, 1302, 1676, 745, 930, 745, 930, 1302, 1302, 1302, 1302, 1302, 1302, 1302, 1302,
  1302, 1302, 930, 930, 1676, 1676, 1676, 1117, 2048, 1400, 1404, 1430, 1578, 1295, 1177, 1588, 1539, 862, 931, 1419, 1140, 1726, 1532,
  1612, 1235, 1612, 1424, 1400, 1262, 1499, 1400, 2025, 1403, 1260, 1403, 930, 930, 930, 1676, 1302, 1302, 1230, 1276, 1067, 1276, 1220,
  720, 1276, 1296, 562, 705, 1212, 562, 1992, 1296, 1243, 1276, 1276, 874, 1067, 807, 1296, 1212, 1676, 1212, 1212, 1076, 1300, 930, 1300,
  1676,
])

// ref: the same hmtx table, U+2013: the en dash that joins the two figures of a range, as wide as a digit
const EN_DASH = 0x2013
const EN_DASH_ADVANCE = 1302

// magic: the advance of M, which any other character outside the table is drawn at; U+2713 among them, since Verdana 2.35 has no glyph for it
const FALLBACK = 1726

/** The size the text of a badge is drawn at, in units. */
export const FONT_SIZE = 11

/** The units of the font's em. */
export const UNITS_PER_EM = 2048

/**
 * The advance of one character of Verdana, in the font's units: from the table for U+0020 to U+007E, its own for the en dash, and the
 * advance of `M` for any other.
 *
 * @param character - One code point, as a string.
 * @returns Its advance, in units of an em of 2048.
 *
 * @example Two characters of the table, the en dash and one outside it
 * ```typescript
 * [advanceOf('i'), advanceOf('M'), advanceOf('–'), advanceOf('✓')] // => [562, 1726, 1302, 1726]
 * ```
 */
export function advanceOf(character: string): number {
  const code = character.codePointAt(0) ?? 0
  if (code === EN_DASH) return EN_DASH_ADVANCE
  return code >= 0x20 && code <= 0x7e ? (ADVANCES[code - 0x20] as number) : FALLBACK
}

/**
 * Measures a text as Verdana draws it at 11 units, from the recorded advances, rounded to hundredths.
 *
 * @param text - The text, drawn as one line.
 * @returns Its width, in units.
 *
 * @example The width of the word build
 * ```typescript
 * textWidth('build') // => 26.71
 * ```
 */
export function textWidth(text: string): number {
  let units = 0
  for (const character of text) units += advanceOf(character)
  return round((units * FONT_SIZE * 100) / UNITS_PER_EM) / 100
}
