import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parseFloat, parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { rgbToHex } from './rgb-to-hex'

/**
 * Converts a CSS RGB string to a hexadecimal color string.
 * Supports the comma-separated rgb() and rgba() forms that `getComputedStyle` returns,
 * with any spacing around the numbers and an alpha written as `0.5` or `.5`.
 *
 * @param rgbString - The RGB string (e.g., "rgb(255, 0, 0)" or "rgba(255, 0, 0, 0.5)")
 * @returns A hexadecimal color string with # prefix
 * @throws {Error} When the string is not rgb() or rgba() with channels from 0 to 255 and an alpha from 0 to 1
 *
 * @example RGB string
 * ```typescript
 * rgbStringToHex('rgb(255, 87, 51)')
 * // => '#ff5733'
 * ```
 *
 * @example RGBA string with alpha
 * ```typescript
 * rgbStringToHex('rgba(52, 152, 219, 0.5)')
 * // => '#3498db80'
 * ```
 */
export function rgbStringToHex(rgbString: string): string {
  const trimmed = rgbString.trim()
  const open = trimmed.indexOf('(')
  const notation = trimmed.slice(0, open).toLowerCase()
  const parts = trimmed
    .slice(open + 1, -1)
    .split(',')
    .map((part) => part.trim())
  const isValid =
    (notation === 'rgb' || notation === 'rgba') &&
    trimmed.endsWith(')') &&
    (parts.length === 3 || parts.length === 4) &&
    parts.slice(0, 3).every((channel) => /^\d{1,3}$/.test(channel)) &&
    (parts.length === 3 || (/^[\d.]+$/.test(parts[3]) && parts[3].split('.').length <= 2 && parts[3] !== '.'))

  if (!isValid) {
    throw createError('Invalid RGB or RGBA string')
  }

  const [r, g, b] = parts.slice(0, 3).map((channel) => parseInt(channel, 10))
  const a = parts.length === 4 ? parseFloat(parts[3]) : undefined

  if (r > 255 || g > 255 || b > 255 || (a !== undefined && a > 1)) {
    throw createError('Invalid RGB or RGBA string')
  }

  return rgbToHex(r, g, b, a)
}
