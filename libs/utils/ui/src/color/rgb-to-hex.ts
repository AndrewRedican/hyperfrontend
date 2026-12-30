import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isFinite } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'

/**
 * Converts RGB(A) color values to a hexadecimal color string.
 *
 * @param r - The red component (0-255)
 * @param g - The green component (0-255)
 * @param b - The blue component (0-255)
 * @param a - Optional alpha component (0-1)
 * @returns A hexadecimal color string with # prefix
 * @throws {Error} When a channel is not a number from 0 to 255, or alpha is not from 0 to 1; fractional channels are rounded
 *
 * @example Basic RGB
 * ```typescript
 * rgbToHex(255, 87, 51)
 * // => '#ff5733'
 * ```
 *
 * @example With alpha channel
 * ```typescript
 * rgbToHex(52, 152, 219, 0.5)
 * // => '#3498db80'
 * ```
 */
export function rgbToHex(r: number, g: number, b: number, a?: number): string {
  const toHexComponent = (value: number, max: number, name: string): string => {
    if (!isFinite(value) || value < 0 || value > max) {
      throw createError(`Invalid ${name}: expected a number from 0 to ${max}`)
    }
    return round((value * 255) / max)
      .toString(16)
      .padStart(2, '0')
  }
  const hex = `#${toHexComponent(r, 255, 'red')}${toHexComponent(g, 255, 'green')}${toHexComponent(b, 255, 'blue')}`
  return a === undefined ? hex : hex + toHexComponent(a, 1, 'alpha')
}
