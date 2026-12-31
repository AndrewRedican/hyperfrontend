import type { ProductId } from '../products'
import type { FaceId, FaceRole, Plate, Point, Rotation, Vec3, View } from './geometry'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import {
  CUBE_MODEL,
  depthOf,
  dot,
  facesViewer,
  inlayOutline,
  plateCorners,
  plates,
  pointOn,
  PRODUCT_FACE,
  project,
  rotate,
} from './geometry'

/** Everything that places the object for one frame. */
export interface CubeState {
  /** Turn away from the established angle. */
  rotation: Rotation
  /** 0 is the closed cube, 1 the published pose. */
  explode: number
  /** Extra distance per plate along its own normal. */
  lift: Partial<Record<FaceId, number>>
}

/** The core tile's outlines on screen. */
export interface SceneInlay {
  /** The recess cut into the plate. */
  recess: Point[]
  /** The tile set in the recess. */
  tile: Point[]
}

/** One visible plate, ready to draw. */
export interface SceneFace {
  /** Which plate. */
  id: FaceId
  /** Whose colours it wears. */
  role: FaceRole
  /** The product drawn on it, if any. */
  product: ProductId | null
  /** Outline on screen. */
  points: Point[]
  /**
   * How much darker (positive) or lighter (negative) the turned plate reads
   * than it does at the established angle, where every plate reads 0.
   */
  shade: number
  /** The core tile, when this plate carries it. */
  inlay: SceneInlay | null
}

/** One of the mark's construction dots. */
export interface SceneDot {
  /** Position on screen. */
  at: Point
  /** Which palette entry colours it. */
  tone: 'light' | 'left' | 'right'
}

/** A frame's drawable content, back to front. */
export interface Scene {
  /** Visible plates, farthest first. */
  faces: SceneFace[]
  /** Dots on visible plates. */
  dots: SceneDot[]
}

const LIGHT: Vec3 = [0.3, 0.86, 0.48]
const PRODUCT_ON = fromEntries(entries(PRODUCT_FACE).map(([product, face]) => [face, product])) as Partial<Record<FaceId, ProductId>>

/**
 * Turns and projects a plate's outline.
 * @param corners - World points
 * @param rotation - The turn the object carries
 * @param view - Where the origin lands and how large a unit is drawn
 * @returns Screen points
 */
function screen(corners: Vec3[], rotation: Rotation, view: View): Point[] {
  return corners.map((corner) => project(rotate(corner, rotation), view))
}

/**
 * Lays out one frame of the object: which plates show, in what order, and where.
 * @param state - The frame's placement
 * @param view - Where the origin lands and how large a unit is drawn
 * @returns The plates and dots to draw
 * @example
 * ```typescript
 * buildScene({ rotation: NO_ROTATION, explode: 1, lift: {} }, view).faces.map((face) => face.id)
 * // ['top', 'left', 'right'] in depth order
 * ```
 */
export function buildScene(state: CubeState, view: View): Scene {
  const placed = plates(state.explode, state.lift)
  const visible = placed
    .map((plate) => ({ plate, normal: rotate(plate.normal, state.rotation) }))
    .filter(({ normal }) => facesViewer(normal))
    .sort((a, b) => depthOf(rotate(a.plate.center, state.rotation)) - depthOf(rotate(b.plate.center, state.rotation)))
  const faces = visible.map(({ plate, normal }): SceneFace => {
    const inlay = plate.id === CUBE_MODEL.inlay.face ? inlayOutline(plate) : null
    return {
      id: plate.id,
      role: plate.role,
      product: PRODUCT_ON[plate.id] ?? null,
      points: screen(plateCorners(plate), state.rotation, view),
      shade: dot(plate.normal, LIGHT) - dot(normal, LIGHT),
      inlay: inlay && { recess: screen(inlay.recess, state.rotation, view), tile: screen(inlay.tile, state.rotation, view) },
    }
  })
  const shown = createSet<string>(faces.map((face) => face.id))
  const byId = fromEntries(placed.map((plate) => [plate.id, plate])) as Record<FaceId, Plate>
  const dots = CUBE_MODEL.dots
    .filter((mark) => shown.has(mark.face))
    .map(
      (mark): SceneDot => ({
        at: project(rotate(pointOn(byId[mark.face as FaceId], mark.at), state.rotation), view),
        tone: mark.tone as SceneDot['tone'],
      })
    )
  return { faces, dots }
}

/**
 * Where a product's plate sits on screen, for a leader line to start from.
 * @param product - Whose plate to find
 * @param state - The frame's placement
 * @param view - Where the origin lands and how large a unit is drawn
 * @returns The centre of the product's plate on screen
 */
export function faceAnchor(product: ProductId, state: CubeState, view: View): Point {
  const plate = plates(state.explode, state.lift).find((candidate) => candidate.id === PRODUCT_FACE[product]) as Plate
  return project(rotate(plate.center, state.rotation), view)
}

/**
 * Where the core tile sits on screen, for its label and its touch target.
 * @param state - The frame's placement
 * @param view - Where the origin lands and how large a unit is drawn
 * @returns The centre of the tile on screen
 */
export function inlayAnchor(state: CubeState, view: View): Point {
  const plate = plates(state.explode, state.lift).find((candidate) => candidate.id === CUBE_MODEL.inlay.face) as Plate
  const { at } = CUBE_MODEL.inlay
  return project(rotate(pointOn(plate, [at[0] / plate.half[0], at[1] / plate.half[1]]), state.rotation), view)
}
