import type { Point } from './geometry'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { abs, hypot, max, min, PI, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { CUBE_MODEL, facesViewer, plateCorners, plates, project, rotate } from './geometry'

const LOGO = readFileSync(join(__dirname, '../../../../../assets/logo/hf-light.svg'), 'utf8')
const ORIGIN = { cx: CUBE_MODEL.origin[0], cy: CUBE_MODEL.origin[1], s: 1 }

/**
 * The published mark's polygons, in document order: top, left and right faces, then the core.
 * @returns Each polygon's points
 */
function logoPolygons(): Point[][] {
  return LOGO.split('<polygon points="')
    .slice(1)
    .map((chunk) =>
      chunk
        .slice(0, chunk.indexOf('"'))
        .split(' ')
        .map((pair): Point => {
          const [x, y] = pair.split(',').map(Number)
          return [x, y]
        })
    )
}

/**
 * The farthest any published corner lies from the model's nearest corner.
 * @param published - The mark's polygon
 * @param modelled - The model's projected plate
 * @returns The worst error, in viewBox units
 */
function worstError(published: Point[], modelled: Point[]): number {
  return max(...published.map((p) => min(...modelled.map((q) => hypot(p[0] - q[0], p[1] - q[1])))))
}

describe('the cube model', () => {
  const rest = plates(1)
  const projected = (id: string): Point[] =>
    plateCorners(rest.find((plate) => plate.id === id) ?? rest[0]).map((corner) => project(corner, ORIGIN))

  it.each([
    ['top', 0],
    ['left', 1],
    ['right', 2],
  ] as const)('draws the %s plate within half a unit of the published mark', (id, index) => {
    expect(worstError(logoPolygons()[index], projected(id))).toBeLessThan(0.5)
  })

  it('shows exactly the published faces at the established angle', () => {
    expect(rest.filter((plate) => facesViewer(plate.normal)).map((plate) => plate.id)).toEqual(['top', 'left', 'right'])
  })

  it('sets the core tile inside its face with a margin on every side', () => {
    const { at, half } = CUBE_MODEL.inlay
    expect(max(abs(at[0]), abs(at[1])) + half).toBeLessThanOrEqual(CUBE_MODEL.halfEdge - 4)
  })

  it('closes the cube at explode 0', () => {
    expect(plates(0).map((plate) => plate.center)).toEqual(plates(0).map((plate) => plate.normal.map((n) => n * CUBE_MODEL.halfEdge)))
  })

  it('turns a half turn of yaw into the opposite side', () => {
    expect(rotate([1, 0, 0], { yaw: PI, tilt: 0 }).map((n) => round(n * 1e9) / 1e9 + 0)).toEqual([-1, 0, 0])
  })
})
