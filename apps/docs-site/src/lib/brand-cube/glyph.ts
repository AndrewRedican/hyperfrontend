import type { Point } from './geometry'
import type { SceneFace } from './scene'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { NO_ROTATION } from './geometry'
import { buildScene } from './scene'

/** Clearance around the outline, in world units, so a stroke on the outermost edge is not clipped. */
const GLYPH_PADDING = 6

/** The cube at rest, small: its three published plates and the box that frames them. */
export interface CubeGlyph {
  /** The SVG `viewBox` that frames the plates with a little clearance. */
  viewBox: string
  /** The visible plates, farthest first, in world units at scale one. */
  faces: SceneFace[]
}

/**
 * The cube in its published pose, drawn at scale one and framed tight, for a
 * small mark that singles out one product's face. It is the same object the
 * hero draws, so a reader who met the faces there recognises them here.
 * @returns The plates and the frame that holds them
 * @example
 * ```typescript
 * cubeGlyph().faces.map((face) => face.product) // ['workspace', 'forge', 'features']
 * ```
 */
export function cubeGlyph(): CubeGlyph {
  const { faces } = buildScene({ rotation: NO_ROTATION, explode: 1, lift: {} }, { cx: 0, cy: 0, s: 1 })
  const points: Point[] = faces.flatMap((face) => face.points)
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const left = min(...xs) - GLYPH_PADDING
  const top = min(...ys) - GLYPH_PADDING
  const width = max(...xs) + GLYPH_PADDING - left
  const height = max(...ys) + GLYPH_PADDING - top
  return { viewBox: [left, top, width, height].map((n) => n.toFixed(1)).join(' '), faces }
}
