import type { ProductId } from '@/lib/products'

/** A point on the drawing, in viewBox units. */
export type Point2 = readonly [number, number]

/** Which visible face of a cube: the top, the face to the viewer's left, or the one to the right. */
export type FaceRole = 'top' | 'left' | 'right'

/**
 * The face each product is on, as the landing cube places them: Workspace on
 * top, Forge on the left, Features on the right.
 */
export const PRODUCT_ROLE: Record<ProductId, FaceRole> = { workspace: 'top', forge: 'left', features: 'right' }

/** The cos 30° a true isometric projection scales the ground axes by. */
const COS30 = 0.866

/**
 * Project a point of the cube's space onto the drawing: x runs down to the
 * right, z down to the left, and y straight up.
 *
 * @param point - x, y and z
 * @param origin - Where the space's origin lands on the drawing
 * @returns The drawing point
 */
export function project(point: readonly [number, number, number], origin: Point2): Point2 {
  const [x, y, z] = point
  return [origin[0] + (x - z) * COS30, origin[1] + (x + z) * 0.5 - y]
}

/**
 * One visible face of a cube centred on `origin`, moved out along its own
 * direction by `explode`.
 *
 * @param role - Which face
 * @param half - Half the cube's edge
 * @param origin - Where the cube's centre lands on the drawing
 * @param explode - How far the face stands off the cube
 * @returns The face's four corners, in drawing order
 *
 * @example
 * ```typescript
 * facePoints('top', 10, [0, 0]) // a rhombus 34.6 wide and 20 tall, its centre 10 above the origin
 * ```
 */
export function facePoints(role: FaceRole, half: number, origin: Point2, explode = 0): Point2[] {
  const offset = half + explode
  // why: the top stands off along y, the left face along z and the right face along x, which is where the projection puts them
  const corners: Record<FaceRole, Array<readonly [number, number, number]>> = {
    top: [
      [-half, offset, -half],
      [half, offset, -half],
      [half, offset, half],
      [-half, offset, half],
    ],
    left: [
      [-half, half, offset],
      [half, half, offset],
      [half, -half, offset],
      [-half, -half, offset],
    ],
    right: [
      [offset, half, -half],
      [offset, half, half],
      [offset, -half, half],
      [offset, -half, -half],
    ],
  }
  return corners[role].map((corner) => project(corner, origin))
}

/**
 * The centre of a polygon's corners.
 *
 * @param points - The corners
 * @returns Their average
 */
export function centroid(points: readonly Point2[]): Point2 {
  const sum = points.reduce<[number, number]>((total, [x, y]) => [total[0] + x, total[1] + y], [0, 0])
  return [sum[0] / points.length, sum[1] / points.length]
}

/**
 * Corners as an SVG `points` attribute.
 *
 * @param points - The corners
 * @returns The attribute value, rounded to a hundredth
 */
export function toPoints(points: readonly Point2[]): string {
  return points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ')
}
