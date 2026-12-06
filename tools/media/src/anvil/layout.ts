import type { AnvilConfig, AnvilOutline } from '../models/anvil'
import type { MediaProfile } from '../models/profile'
import type { Point } from '../stage/geometry'
import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** Width of the frame every measurement below is stated at. */
const COMPACT_WIDTH = 640

/** How much larger than the compact frame the type is ever drawn. */
const MAX_TYPE_SCALE = 1.15

/** How many compact pixels one unit of the package mark's grid is drawn at. */
const GRID_PX = 5

/** One command letter or one coordinate of a silhouette, stated for the compact frame. */
type OutlineToken = string | number

/**
 * The three silhouettes, each drawn from the middle of its foot.
 *
 * A shard has no right angle and no curve, a stepped block has nothing but
 * right angles, a pebble has nothing but curves. They are close in mass to
 * each other and to the bar, so a strike reads as the same material pressed
 * into another outline and never as something added or lost.
 */
const OUTLINES: Readonly<Record<AnvilOutline, readonly OutlineToken[]>> = {
  shard: ['M', -16, 0, 'L', 12, 0, 'L', 23, -17, 'L', 9, -42, 'L', -3, -27, 'L', -21, -33, 'Z'],
  steps: ['M', -24, 0, 'H', 24, 'V', -14, 'H', 8, 'V', -27, 'H', -8, 'V', -40, 'H', -24, 'Z'],
  pebble: [
    'M',
    -22,
    -11,
    'C',
    -25,
    -29,
    -8,
    -41,
    7,
    -36,
    'C',
    21,
    -31,
    28,
    -17,
    22,
    -6,
    'C',
    18,
    1,
    -3,
    1,
    -12,
    0,
    'C',
    -18,
    -1,
    -21,
    -5,
    -22,
    -11,
    'Z',
  ],
}

/** How tall each silhouette stands, in compact pixels. */
const HEIGHTS: Readonly<Record<AnvilOutline, number>> = { shard: 42, steps: 40, pebble: 38 }

/** Where everything on the stage sits, in CSS pixels of the frame. */
export interface AnvilLayout {
  /** How many frame pixels one compact pixel is. */
  unit: number
  /** Font size of the chips and the host's name. */
  chipPx: number
  /** How many frame pixels one unit of the package mark's grid is. */
  grid: number
  /** The line everything stands on. */
  floorY: number
  /** Horizontal centre of the anvil's face. */
  anvilX: number
  /** The anvil's face, where a piece is struck. */
  faceY: number
  /** Horizontal centre of a piece resting on the face, and of the hammer over it. */
  restX: number
  /** Where a piece waits on the floor before it is brought to the face. */
  stationX: number
  /** Where a piece is before it has come into the frame. */
  edgeX: number
  /** Where a bar is once it has left the frame. */
  exitX: number
  /** Width of a bar. */
  barW: number
  /** Height of a bar. */
  barH: number
  /** Corner radius of a bar. */
  barR: number
  /** Horizontal centre of each bar's place in the row, in the order the places fill. */
  slots: readonly number[]
  /** Horizontal centre of the row. */
  rowX: number
  /** Vertical centre of the names under the floor. */
  captionY: number
  /** Where the hammer's face waits between strikes. */
  hammerY: number
  /** Width of the hammer's head. */
  headW: number
  /** Height of the hammer's head. */
  headH: number
  /** Width of the rod the hammer hangs from. */
  rodW: number
}

/**
 * Place the anvil, the floor it stands on and everything either side of it.
 *
 * The anvil is the package's mark at five frame pixels to the grid unit, and
 * a bar is the filled piece of that mark at the same scale, so the picture
 * and the chip beside every name are one drawing at two sizes. Every
 * measurement is stated for the compact frame and scaled with the frame's
 * width; only the type stops growing early.
 *
 * @param config - The pieces as the scene configured them.
 * @param profile - The presentation target being composed for.
 * @returns Where everything sits.
 */
export function anvilLayout(config: AnvilConfig, profile: MediaProfile): AnvilLayout {
  const unit = profile.width / COMPACT_WIDTH
  const grid = GRID_PX * unit
  const floorY = 248 * unit
  const anvilX = 296 * unit
  const barW = 10 * grid
  const pitch = barW + 12 * unit
  const rowX = 498 * unit
  const count = config.pieces.length
  // why: the row fills from its far end, so a bar on its way to its place never crosses one already at rest
  const slots = config.pieces.map((_piece, index) => rowX + ((count - 1) / 2 - index) * pitch)
  return {
    unit,
    chipPx: 12 * min(unit, MAX_TYPE_SCALE),
    grid,
    floorY,
    anvilX,
    faceY: floorY - 16 * grid,
    restX: anvilX + grid,
    stationX: 112 * unit,
    edgeX: -40 * unit,
    exitX: profile.width + 40 * unit,
    barW,
    barH: 4 * grid,
    barR: 1.5 * grid,
    slots,
    rowX,
    captionY: floorY + 27 * unit,
    hammerY: floorY - 16 * grid - 86 * unit,
    headW: 62 * unit,
    headH: 30 * unit,
    rodW: 12 * unit,
  }
}

/**
 * The outline of the anvil: the package mark's own path, enlarged.
 *
 * The horn tapers to the left, towards where a piece comes from, and the
 * heel is square on the right, towards where a bar leaves.
 *
 * @param layout - Where everything sits.
 * @param sink - How far the anvil is pressed down by a strike, in frame pixels.
 * @returns The `d` attribute of the outline.
 */
export function anvilPath(layout: AnvilLayout, sink: number): string {
  const x = (gridX: number): string => (layout.anvilX + (gridX - 16) * layout.grid).toFixed(1)
  const y = (gridY: number): string => (layout.floorY + (gridY - 27) * layout.grid + sink).toFixed(1)
  return [
    `M ${x(4)} ${y(11)} H ${x(28)} V ${y(15)} H ${x(23)}`,
    `Q ${x(20)} ${y(15)} ${x(20)} ${y(18)} V ${y(19)}`,
    `Q ${x(20)} ${y(23)} ${x(25)} ${y(23)} V ${y(27)} H ${x(9)} V ${y(23)}`,
    `Q ${x(14)} ${y(23)} ${x(14)} ${y(19)} V ${y(18)}`,
    `Q ${x(14)} ${y(15)} ${x(10)} ${y(15)} Z`,
  ].join(' ')
}

/**
 * The outline of a raw piece, drawn from the middle of its foot.
 *
 * @param outline - Which silhouette.
 * @param unit - How many frame pixels one compact pixel is.
 * @returns The `d` attribute of the silhouette, with its foot on the horizontal axis.
 */
export function outlinePath(outline: AnvilOutline, unit: number): string {
  return OUTLINES[outline].map((token) => (typeof token === 'number' ? (token * unit).toFixed(1) : token)).join(' ')
}

/**
 * How tall a raw piece stands.
 *
 * @param outline - Which silhouette.
 * @param unit - How many frame pixels one compact pixel is.
 * @returns The height from its foot to its highest point.
 */
export function outlineHeight(outline: AnvilOutline, unit: number): number {
  return HEIGHTS[outline] * unit
}

/**
 * Where something thrown from one place to another is part of the way there.
 *
 * It crosses the ground at an even pace and rises and falls on a parabola
 * over the straight line between the two places, which is what a thing with
 * weight does once it has been let go of.
 *
 * @param from - Where it leaves from.
 * @param to - Where it comes down.
 * @param lift - How far above the straight line between the two it is at the middle of the throw.
 * @param t - How far through the throw, from 0 to 1.
 * @returns The point it has reached.
 */
export function hopAt(from: Point, to: Point, lift: number, t: number): Point {
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t - 4 * lift * t * (1 - t),
  }
}
