import type { MarkName } from './marks'
import { ceil } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { MARKS } from './marks'
import { FONT_SIZE, textWidth } from './widths'

/** Which look a badge takes: a library README's, or the root README's dark one. */
export type Theme = 'plain' | 'dark'

/** One badge before it is drawn: two texts, the value's ground, and an optional mark on the label. */
export interface Badge {
  /** The text of the left part. */
  readonly label: string
  /** The text of the right part. */
  readonly value: string
  /** The ground of the right part, as `#rgb` or `#rrggbb`. */
  readonly ground: string
  /** The mark drawn before the label, or null for none. */
  readonly mark: MarkName | null
}

// note: the references each character XML gives meaning to is written as
const ENTITIES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

// note: the label grounds of the two looks
const LABEL_GROUNDS: Readonly<Record<Theme, string>> = { plain: '#555', dark: '#161b26' }

// note: the colour of a mark in each look, as shields draws a mark: whitesmoke where no colour is asked, white where the root README asks it
const MARK_COLOURS: Readonly<Record<Theme, string>> = { plain: 'whitesmoke', dark: 'white' }

// note: what a part adds to its text's width, and what a mark adds to the label part
const PADDING = 10
const MARK_ROOM = 17

/**
 * Escapes a text for XML, in an attribute or in content.
 *
 * @param text - Any text.
 * @returns The text with `&`, `<`, `>`, `"` and `'` written as references.
 *
 * @example A value that would close an attribute
 * ```typescript
 * escapeXml('"a" & <b>') // => '&quot;a&quot; &amp; &lt;b&gt;'
 * ```
 */
export function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ENTITIES[character] as string)
}

/**
 * The colour of a value's text on its ground, as shields decides it: dark grey where the ground's brightness, 0.299 R + 0.587 G + 0.114 B
 * over 255, exceeds 0.69, white otherwise.
 *
 * @param ground - The ground, as `#rgb` or `#rrggbb`.
 * @returns `#333` or `#fff`.
 *
 * @example A light ground and a dark one
 * ```typescript
 * [textOn('#fff'), textOn('#4b0')] // => ['#333', '#fff']
 * ```
 */
export function textOn(ground: string): string {
  const hex = ground.length === 4 ? ground.slice(1).replace(/./g, (digit) => digit + digit) : ground.slice(1)
  const [red, green, blue] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number]
  return (0.299 * red + 0.587 * green + 0.114 * blue) / 255 > 0.69 ? '#333' : '#fff'
}

/**
 * Draws a badge flat-square: 20 units high, two rectangles with no rounding, gradient or shadow, the label on the theme's ground and the
 * value on its own. A mark is drawn whitesmoke in the plain look and white in the dark one, as shields drew each. Each part is its text's measured width rounded up, plus 10; a mark is 14 by 14 at x 5, y 3 and adds 17 to the label
 * part. Each text carries its measured width as `textLength`, so a viewer without Verdana draws the same width. The image is labelled
 * `label: value` for assistive technology, and every text in it is escaped.
 *
 * @param badge - The texts, the ground and the mark.
 * @param theme - The look.
 * @returns The image, as SVG text.
 *
 * @example The build badge of a passing project
 * ```typescript
 * drawBadge({ label: 'build', value: 'passing', ground: '#4b0', mark: 'github' }, 'plain').startsWith('<svg') // => true
 * ```
 */
export function drawBadge(badge: Badge, theme: Theme): string {
  const labelText = textWidth(badge.label)
  const valueText = textWidth(badge.value)
  const markRoom = badge.mark === null ? 0 : MARK_ROOM
  const labelWidth = ceil(labelText) + PADDING + markRoom
  const valueWidth = ceil(valueText) + PADDING
  const title = escapeXml(`${badge.label}: ${badge.value}`)
  const font = `font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="${FONT_SIZE}" text-anchor="middle" lengthAdjust="spacing"`
  const mark =
    badge.mark === null
      ? ''
      : `<svg x="5" y="3" width="14" height="14" viewBox="0 0 24 24"><path fill="${MARK_COLOURS[theme]}" d="${MARKS[badge.mark]}"/></svg>`
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${labelWidth + valueWidth}" height="20" role="img" aria-label="${title}">`,
    `<title>${title}</title>`,
    '<g shape-rendering="crispEdges">',
    `<rect width="${labelWidth}" height="20" fill="${LABEL_GROUNDS[theme]}"/>`,
    `<rect x="${labelWidth}" width="${valueWidth}" height="20" fill="${badge.ground}"/>`,
    '</g>',
    mark,
    `<text x="${markRoom + (labelWidth - markRoom) / 2}" y="14" fill="#fff" textLength="${labelText}" ${font}>${escapeXml(badge.label)}</text>`,
    `<text x="${labelWidth + valueWidth / 2}" y="14" fill="${textOn(badge.ground)}" textLength="${valueText}" ${font}>${escapeXml(badge.value)}</text>`,
    '</svg>',
  ].join('')
}
