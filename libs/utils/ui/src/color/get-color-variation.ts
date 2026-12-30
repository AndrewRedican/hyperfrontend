import { getType } from '@hyperfrontend/data-utils'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { hexToRgb } from './hex-to-rgb'
import { rgbToString } from './rgb-to-string'

/**
 * Generates a darker, more transparent variation of a base color.
 * Each channel is multiplied by `intensity / 255`, and the same factor becomes the alpha,
 * so 255 returns the color unchanged and opaque and lower values move it toward transparent black.
 *
 * @param baseColor - The base color in hex format (with or without # prefix)
 * @param intensity - The intensity of the variation, from 0 to 255
 * @returns The variation as a CSS `rgba()` string
 * @throws {Error} When the arguments are not a string and a number, when intensity is outside 0 to 255, or when the hex is invalid
 *
 * @example Generating color variations
 * ```typescript
 * const primaryColor = '#3b82f6'
 *
 * getColorVariation(primaryColor, 200)
 * // => 'rgba(46,102,193,0.7843137254901961)'
 *
 * getColorVariation(primaryColor, 100)
 * // => 'rgba(23,51,96,0.39215686274509803)'
 * ```
 */
export function getColorVariation(baseColor: string, intensity: number) {
  if (getType(baseColor) !== 'string' || getType(intensity) !== 'number') {
    throw createError('Invalid input types. Base color must be a string and intensity must be a number.')
  }

  if (intensity < 0 || intensity > 255) {
    throw createError('Invalid intensity value. Must be a number between 0 and 255.')
  }

  const baseColorRGB = hexToRgb(baseColor)
  const factor = intensity / 255
  const r = round(baseColorRGB.r * factor)
  const g = round(baseColorRGB.g * factor)
  const b = round(baseColorRGB.b * factor)
  const a = factor

  return rgbToString({ r, g, b, a })
}
