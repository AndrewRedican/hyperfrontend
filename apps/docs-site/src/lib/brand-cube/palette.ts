import type { ProductId } from '../products'
import type { FaceRole } from './geometry'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { CUBE_MODEL } from './geometry'

/** Which way a face's gradient runs across its outline. */
export type GradientDirection = 'down' | 'up-right' | 'down-right'

/** One face's gradient as the model declares it. */
interface FaceGradient {
  /** Two or three colours, first to last along the direction. */
  stops: string[]
  /** Which way the colours run, as a {@link GradientDirection}. */
  direction: string
}

/** The page colour each theme cuts the gaps between plates from: the body's own background. */
const PAGE = { light: '#ffffff', dark: '#0f172a' } as const

/** Saturation and lightness of a product hue's two gradient stops, then its ink, per theme. */
const TINT = {
  light: { from: '70% 36%', to: '72% 52%', ink: '62% 44%' },
  dark: { from: '72% 46%', to: '80% 66%', ink: '72% 66%' },
} as const

/**
 * Gradient endpoints for a direction, as SVG `linearGradient` coordinates over a shape's bounding box.
 * @param direction - The direction the model names
 * @returns x1, y1, x2, y2 as fractions
 */
export function gradientVector(direction: GradientDirection): readonly [number, number, number, number] {
  if (direction === 'down') return [0.5, 0, 0.5, 1]
  if (direction === 'up-right') return [0, 1, 1, 0]
  return [0, 0, 1, 1]
}

/**
 * The colour halfway between two hex colours.
 * @param a - `#rrggbb`
 * @param b - `#rrggbb`
 * @returns `#rrggbb`
 */
function midpoint(a: string, b: string): string {
  const channel = (hex: string, i: number): number => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
  return `#${[0, 1, 2].map((i) => ((channel(a, i) + channel(b, i)) >> 1).toString(16).padStart(2, '0')).join('')}`
}

/**
 * A face gradient's three stops: a two-stop palette gains its midpoint, so
 * both themes can share one gradient element and differ only in colours.
 * @param gradient - The model's gradient
 * @returns Start, middle and end colours
 */
function threeStops(gradient: FaceGradient): readonly [string, string, string] {
  const [first, second, third] = gradient.stops
  return third === undefined ? [first, midpoint(first, second), second] : [first, second, third]
}

/**
 * One theme's custom properties.
 * @param theme - Which palette
 * @param hues - Each product's hue in degrees
 * @returns Declarations, semicolon separated
 */
function declarations(theme: 'light' | 'dark', hues: Record<ProductId, number>): string {
  const palette = CUBE_MODEL.palettes[theme]
  const roles: FaceRole[] = ['top', 'left', 'right']
  const faces = roles.flatMap((role) => threeStops(palette[role]).map((colour, i) => `--cube-${role}-${i}:${colour}`))
  const dots = entries(palette.dots).map(([tone, colour]) => `--cube-dot-${tone}:${colour}`)
  const tint = TINT[theme]
  const products = entries(hues).flatMap(([product, hue]) => [
    `--cube-${product}-0:hsl(${hue} ${tint.from})`,
    `--cube-${product}-1:hsl(${hue} ${tint.to})`,
    `--cube-${product}-ink:hsl(${hue} ${tint.ink})`,
  ])
  return [`--cube-gap:${PAGE[theme]}`, ...faces, ...dots, ...products].join(';')
}

/**
 * The stylesheet that colours the cube in both themes. The drawing refers only
 * to these properties, so the server renders one drawing and the theme class on
 * the root element picks its colours with no client-side theme detection.
 * @param scope - Selector of the element the properties are set on
 * @param hues - Each product's hue in degrees
 * @returns CSS text
 * @example
 * ```typescript
 * cubePaletteCss('.cube-hero', { workspace: 104, forge: 28, features: 217 })
 * // '.cube-hero{--cube-gap:#ffffff;…}.dark .cube-hero{--cube-gap:#0f172a;…}'
 * ```
 */
export function cubePaletteCss(scope: string, hues: Record<ProductId, number>): string {
  return `${scope}{${declarations('light', hues)}}.dark ${scope}{${declarations('dark', hues)}}`
}

/**
 * The gradient direction the model gives a face role.
 * @param role - The face role
 * @returns Its direction
 */
export function roleDirection(role: FaceRole): GradientDirection {
  return CUBE_MODEL.palettes.light[role].direction as GradientDirection
}
