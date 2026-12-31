import type { CubeState } from './scene'
import { describe, expect, it } from 'vitest'
import { PI } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { NO_ROTATION } from './geometry'
import { buildScene, faceAnchor, inlayAnchor } from './scene'

const VIEW = { cx: 400, cy: 409, s: 1 }
const REST: CubeState = { rotation: NO_ROTATION, explode: 1, lift: {} }

describe('buildScene', () => {
  it('draws the three published plates, farthest first, at rest', () => {
    expect(buildScene(REST, VIEW).faces.map((face) => face.id)).toEqual(['top', 'left', 'right'])
  })

  it('shows the invented back plates after a half turn', () => {
    expect(
      buildScene({ ...REST, rotation: { yaw: PI, tilt: 0 } }, VIEW)
        .faces.map((face) => face.id)
        .sort()
    ).toEqual(['back-x', 'back-z', 'top'])
  })

  it('leaves every plate unshaded at the established angle', () => {
    expect(buildScene(REST, VIEW).faces.filter((face) => face.shade !== 0)).toEqual([])
  })

  it('names the product drawn on each published plate', () => {
    expect(buildScene(REST, VIEW).faces.map((face) => face.product)).toEqual(['workspace', 'forge', 'features'])
  })

  it('carries the core tile on the top plate only', () => {
    expect(
      buildScene(REST, VIEW)
        .faces.filter((face) => face.inlay !== null)
        .map((face) => face.id)
    ).toEqual(['top'])
  })

  it('places the five construction dots of the published mark', () => {
    expect(buildScene(REST, VIEW).dots.map((dot) => dot.tone)).toEqual(['light', 'light', 'light', 'left', 'right'])
  })

  it('hides the dots of plates turned away', () => {
    expect(buildScene({ ...REST, rotation: { yaw: PI, tilt: 0 } }, VIEW).dots.map((dot) => dot.tone)).toEqual(['light', 'light', 'light'])
  })
})

describe('faceAnchor', () => {
  it('follows a lifted plate toward the viewer', () => {
    expect(faceAnchor('workspace', { ...REST, lift: { top: 48 } }, VIEW)[1]).toBeCloseTo(faceAnchor('workspace', REST, VIEW)[1] - 48)
  })
})

describe('inlayAnchor', () => {
  it('lies in front of the top plate centre, toward the corner the three faces share', () => {
    expect(inlayAnchor(REST, VIEW)[1]).toBeGreaterThan(faceAnchor('workspace', REST, VIEW)[1])
  })
})
