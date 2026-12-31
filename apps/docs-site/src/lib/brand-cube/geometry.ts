import type { ProductId } from '../products'
import { cos, sin, sqrt } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import model from '../../../../../assets/brand/cube-model.json'

/** A point or direction in the mark's world space. */
export type Vec3 = readonly [number, number, number]

/** A point on screen, in the units of the view it was projected into. */
export type Point = readonly [number, number]

/** Which of the published faces a plate takes its colours from. */
export type FaceRole = 'top' | 'left' | 'right'

/** Identifier of one of the six plates. */
export type FaceId = 'top' | 'left' | 'right' | 'back-x' | 'back-z' | 'bottom'

/** A turn of the object away from the established viewing angle, in radians. */
export interface Rotation {
  /** About the world's vertical axis. */
  yaw: number
  /** About the screen's horizontal axis: positive leans the top toward the viewer. */
  tilt: number
}

/** Where the world origin lands and how large one world unit is drawn. */
export interface View {
  /** Horizontal screen position of the world origin. */
  cx: number
  /** Vertical screen position of the world origin. */
  cy: number
  /** Screen units per world unit. */
  s: number
}

/** One plate of the shell, placed for a given explode amount and lift. */
export interface Plate {
  /** Which plate it is. */
  id: FaceId
  /** Whose colours it wears. */
  role: FaceRole
  /** Outward unit normal. */
  normal: Vec3
  /** First in-plane axis. */
  u: Vec3
  /** Second in-plane axis. */
  v: Vec3
  /** Centre in world space. */
  center: Vec3
  /** Half extents along `u` and `v`. */
  half: Point
}

/** The model as `assets/brand/cube-model.json` declares it. */
export type CubeModel = typeof model

/** The shared brand model, read once. */
export const CUBE_MODEL: CubeModel = model

/** No turn at all: the established viewing angle. */
export const NO_ROTATION: Rotation = { yaw: 0, tilt: 0 }

/** The face each product is drawn on. */
export const PRODUCT_FACE = model.products as Record<ProductId, FaceId>

const COS30 = sqrt(3) / 2
const Y_AXIS: Vec3 = [0, 1, 0]
const H_AXIS: Vec3 = [1 / sqrt(2), 0, -1 / sqrt(2)]
const VIEW_AXIS: Vec3 = [1 / sqrt(3), 1 / sqrt(3), 1 / sqrt(3)]

/**
 * Sum of two vectors.
 * @param a - First vector
 * @param b - Second vector
 * @returns a + b
 */
export function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

/**
 * A vector scaled.
 * @param a - The vector
 * @param k - The factor
 * @returns a * k
 */
export function scale(a: Vec3, k: number): Vec3 {
  return [a[0] * k, a[1] * k, a[2] * k]
}

/**
 * Dot product.
 * @param a - First vector
 * @param b - Second vector
 * @returns a · b
 */
export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/**
 * Rodrigues' rotation of a vector about a unit axis.
 * @param p - The vector
 * @param k - Unit axis
 * @param angle - Radians
 * @returns The rotated vector
 */
function rotateAbout(p: Vec3, k: Vec3, angle: number): Vec3 {
  const c = cos(angle)
  const s = sin(angle)
  const kxp: Vec3 = [k[1] * p[2] - k[2] * p[1], k[2] * p[0] - k[0] * p[2], k[0] * p[1] - k[1] * p[0]]
  return add(add(scale(p, c), scale(kxp, s)), scale(k, dot(k, p) * (1 - c)))
}

/**
 * Turns a world point with the object: yaw first, then tilt.
 * @param p - World point or direction
 * @param rotation - The turn
 * @returns The turned point
 * @example
 * ```typescript
 * rotate([1, 0, 0], { yaw: Math.PI, tilt: 0 }) // ≈ [-1, 0, 0]
 * ```
 */
export function rotate(p: Vec3, rotation: Rotation): Vec3 {
  return rotateAbout(rotateAbout(p, Y_AXIS, rotation.yaw), H_AXIS, rotation.tilt)
}

/**
 * Isometric projection of a world point.
 * @param p - World point, already turned
 * @param view - Where the origin lands and how large a unit is
 * @returns Screen position
 * @example
 * ```typescript
 * project([0, 98, 0], { cx: 400, cy: 409, s: 1 }) // [400, 311]
 * ```
 */
export function project(p: Vec3, view: View): Point {
  return [view.cx + view.s * COS30 * (p[0] - p[2]), view.cy + view.s * ((p[0] + p[2]) / 2 - p[1])]
}

/**
 * How near the viewer a turned point is; larger is nearer.
 * @param p - World point, already turned
 * @returns Depth along the view axis
 */
export function depthOf(p: Vec3): number {
  return p[0] + p[1] + p[2]
}

/**
 * Whether a turned surface faces the viewer.
 * @param normal - Outward normal, already turned
 * @returns True when its front is visible
 */
export function facesViewer(normal: Vec3): boolean {
  return dot(normal, VIEW_AXIS) > 1e-4
}

/**
 * The six plates for an explode amount: 0 is the closed cube, 1 the published pose.
 * @param explode - How far the plates have parted
 * @param lift - Extra distance per plate along its own normal
 * @returns Every plate, placed
 * @example
 * ```typescript
 * plates(1).find((plate) => plate.id === 'top')?.center // [0, 101, 0]
 * ```
 */
export function plates(explode: number, lift: Partial<Record<FaceId, number>> = {}): Plate[] {
  const grown = explode < 1 ? explode : 1
  return model.faces.map((face) => {
    const normal = face.normal as unknown as Vec3
    const offset = face.rest.offset as unknown as Vec3
    return {
      id: face.id as FaceId,
      role: face.role as FaceRole,
      normal,
      u: face.u as unknown as Vec3,
      v: face.v as unknown as Vec3,
      center: add(scale(normal, model.halfEdge + (lift[face.id as FaceId] ?? 0)), scale(offset, explode)),
      half: [face.half[0] + face.rest.grow[0] * grown, face.half[1] + face.rest.grow[1] * grown],
    }
  })
}

/**
 * A rectangle in a plate's plane, corners in order around it.
 * @param center - Rectangle centre
 * @param u - First in-plane axis
 * @param v - Second in-plane axis
 * @param hu - Half extent along u
 * @param hv - Half extent along v
 * @returns Four world points
 */
export function rectangle(center: Vec3, u: Vec3, v: Vec3, hu: number, hv: number): Vec3[] {
  return [
    add(add(center, scale(u, -hu)), scale(v, -hv)),
    add(add(center, scale(u, hu)), scale(v, -hv)),
    add(add(center, scale(u, hu)), scale(v, hv)),
    add(add(center, scale(u, -hu)), scale(v, hv)),
  ]
}

/**
 * A plate's outline.
 * @param plate - A placed plate
 * @returns Four world points
 */
export function plateCorners(plate: Plate): Vec3[] {
  return rectangle(plate.center, plate.u, plate.v, plate.half[0], plate.half[1])
}

/** The core tile's two outlines, set flush into its plate. */
export interface InlayOutline {
  /** The recess the tile sits in. */
  recess: Vec3[]
  /** The tile itself. */
  tile: Vec3[]
}

/**
 * The core tile set into the plate the model names, carried with that plate.
 * @param plate - The plate the inlay belongs to
 * @returns The recess and tile outlines
 */
export function inlayOutline(plate: Plate): InlayOutline {
  const { at, half, inset } = model.inlay
  const center = add(add(plate.center, scale(plate.u, at[0])), scale(plate.v, at[1]))
  return {
    recess: rectangle(center, plate.u, plate.v, half, half),
    tile: rectangle(center, plate.u, plate.v, half * inset, half * inset),
  }
}

/**
 * A point on a plate given in its own unit coordinates (-1 to 1 along u and v).
 * @param plate - A placed plate
 * @param at - Position across the plate
 * @returns World point
 */
export function pointOn(plate: Plate, at: readonly number[]): Vec3 {
  return add(add(plate.center, scale(plate.u, at[0] * plate.half[0])), scale(plate.v, at[1] * plate.half[1]))
}
