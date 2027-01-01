import type { SiteCube, SiteCubeFace } from '../../src/models/site-card'
import type { SolutionCube } from '../../src/models/solution-card'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { cos, max, min, PI } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { WORKSPACE_ROOT } from './libraries'

/** A point or a direction in the cube's world, y pointing up. */
type Vector = readonly [number, number, number]

/** How the published pose moves one plate off the closed cube and grows it. */
interface PlateRest {
  /** How far the plate is moved, in world units. */
  offset: Vector
  /** How much its half extents grow along u and v. */
  grow: readonly [number, number]
}

/** One plate of the cube as the model file declares it. */
interface ModelFace {
  /** The plate's name. */
  id: string
  /** Which palette role colours it. */
  role: 'top' | 'left' | 'right'
  /** Its outward direction. */
  normal: Vector
  /** Its first in-plane axis. */
  u: Vector
  /** Its second in-plane axis. */
  v: Vector
  /** Its half extents along u and v on the closed cube. */
  half: readonly [number, number]
  /** How the published pose moves and grows it. */
  rest: PlateRest
}

/** The parts of the cube model the card reads. */
interface CubeModel {
  /** Where the world's origin lands on screen. */
  origin: readonly [number, number]
  /** Half the closed cube's edge. */
  halfEdge: number
  /** Every plate, the three hidden ones included. */
  faces: readonly ModelFace[]
  /** Which plate belongs to which solution. */
  products: Record<string, string>
}

/** The gradient direction each palette role runs in, as the site's cube palette draws it. */
const ROLE_VECTORS: Record<ModelFace['role'], readonly [number, number, number, number]> = {
  top: [0.5, 0, 0.5, 1],
  left: [0, 1, 1, 0],
  right: [0, 0, 1, 1],
}

/** Clearance around the outline, in world units, so the stroke on the outermost edge is not clipped. */
const PADDING = 6

const model = parse(readFileSync(join(WORKSPACE_ROOT, 'assets/brand/cube-model.json'), 'utf8')) as CubeModel

/**
 * Where a world point lands on screen in the model's true isometric view.
 *
 * @param point - The world point.
 * @returns Its screen position.
 */
function project(point: Vector): readonly [number, number] {
  const [x, y, z] = point
  return [model.origin[0] + cos(PI / 6) * (x - z), model.origin[1] + (x + z) / 2 - y]
}

/**
 * Whether a plate faces the viewer, who looks along -(1, 1, 1).
 *
 * @param normal - The plate's outward direction.
 * @returns True when the plate is seen.
 */
function facesViewer(normal: Vector): boolean {
  return normal[0] + normal[1] + normal[2] > 0
}

/**
 * The brand cube in its published pose, from the same model file the
 * documentation site draws it from, each visible plate named for the
 * solution it belongs to.
 *
 * @returns The glyph's view box and its three visible plates, projected.
 * @example The cube with every plate named
 * ```ts
 * const { faces } = brandCube()
 * faces.map((face) => face.solution) // ['workspace', 'forge', 'features'], in the model's order
 * ```
 */
export function brandCube(): SiteCube {
  const solutionOf = createMap(entries(model.products).map(([solution, plate]) => [plate, solution] as const))
  const faces = model.faces
    .filter((face) => facesViewer(face.normal))
    .map((face): SiteCubeFace => {
      const centre = face.normal.map((n, i) => n * model.halfEdge + face.rest.offset[i]) as unknown as Vector
      const hu = face.half[0] + face.rest.grow[0]
      const hv = face.half[1] + face.rest.grow[1]
      const corner = (su: number, sv: number): Vector =>
        centre.map((c, i) => c + face.u[i] * hu * su + face.v[i] * hv * sv) as unknown as Vector
      const points = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)].map(project)
      return { points, solution: solutionOf.get(face.id) ?? null, vector: ROLE_VECTORS[face.role] }
    })
  const xs = faces.flatMap((face) => face.points.map(([x]) => x))
  const ys = faces.flatMap((face) => face.points.map(([, y]) => y))
  const left = min(...xs) - PADDING
  const top = min(...ys) - PADDING
  const viewBox = [left, top, max(...xs) + PADDING - left, max(...ys) + PADDING - top].map((n) => n.toFixed(1)).join(' ')
  return { viewBox, faces }
}

/**
 * The brand cube in its published pose with one solution's plate lit.
 *
 * @param solution - The solution whose plate is lit, as the model names it.
 * @returns The glyph's view box and its three visible plates, projected.
 * @example The cube with Forge's plate lit
 * ```ts
 * const { viewBox, faces } = solutionCube('forge')
 * ```
 */
export function solutionCube(solution: string): SolutionCube {
  const { viewBox, faces } = brandCube()
  return { viewBox, faces: faces.map(({ points, vector, solution: owner }) => ({ points, vector, lit: owner === solution })) }
}
