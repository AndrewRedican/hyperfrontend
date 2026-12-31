import { describe, expect, it } from 'vitest'
import { abs } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { drafting } from './drafting'
import { CUBE_MODEL, NO_ROTATION, project, rotate } from './geometry'
import { introFrame, REST_FRAME } from './intro'

const VIEW = { cx: 400, cy: 409, s: 1 }
const FLOOR = -CUBE_MODEL.halfEdge

describe('drafting', () => {
  it('turns the floor with the cube as one rigid body', () => {
    const rotation = { yaw: 0.7, tilt: 0.2 }
    const [first] = drafting(REST_FRAME, rotation, VIEW).grid
    const expected = project(rotate([-245, FLOOR, 245], rotation), VIEW)
    expect([first[0][0] - expected[0], first[0][1] - expected[1]].map((n) => abs(n) < 1e-9)).toEqual([true, true])
  })

  it('labels the x axis beyond its positive end, turned with the cube', () => {
    const rotation = { yaw: -1.2, tilt: 0 }
    const frame = { ...introFrame(2000), axisX: 1, depth: 1 }
    const label = drafting(frame, rotation, VIEW).axes.x.label
    const expected = project(rotate([322, FLOOR, 0], rotation), VIEW)
    expect(label?.map((n, i) => abs(n - expected[i]) < 1e-9)).toEqual([true, true])
  })

  it('draws the whole wireframe once the wire phase completes', () => {
    expect(drafting(introFrame(2755), NO_ROTATION, VIEW).wire).toHaveLength(12)
  })

  it('draws no wireframe before the wire phase', () => {
    expect(drafting(introFrame(2000), NO_ROTATION, VIEW).wire).toEqual([])
  })

  it('has put the stylus away at rest', () => {
    expect(drafting(REST_FRAME, NO_ROTATION, VIEW).marker).toBeNull()
  })

  it('keeps the stylus on the tip of the axis it is drawing', () => {
    const result = drafting(introFrame(1100), NO_ROTATION, VIEW)
    expect(result.marker?.at).toEqual(result.axes.x.negative?.[1])
  })

  it('leaves the axes unlabelled until each is drawn', () => {
    expect(drafting(introFrame(1200), NO_ROTATION, VIEW).axes.x.label).toBeNull()
  })
})
