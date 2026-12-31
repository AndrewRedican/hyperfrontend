import { describe, expect, it } from 'vitest'
import { FOCUS_LIFT, MOTION_AT_REST, motionSettled, motionTarget, plateLift, stepMotion } from './motion'

const IDLE = { focus: null, drag: null, core: false } as const

describe('motionTarget', () => {
  it('rests with nothing attended to', () => {
    expect(motionTarget(IDLE)).toEqual(MOTION_AT_REST)
  })

  it('swings the left plate toward the viewer for Forge', () => {
    expect(motionTarget({ ...IDLE, focus: 'forge' }).rotation).toEqual({ yaw: 0.2, tilt: 0 })
  })

  it('tips the top plate forward for Workspace', () => {
    expect(motionTarget({ ...IDLE, focus: 'workspace' }).rotation).toEqual({ yaw: 0, tilt: 0.16 })
  })

  it('lifts, tints and keeps forward only the product in focus', () => {
    const target = motionTarget({ ...IDLE, focus: 'features' })
    expect({ lift: target.lift, tint: target.tint, dim: target.dim }).toEqual({
      lift: { workspace: 0, forge: 0, features: FOCUS_LIFT },
      tint: { workspace: 0, forge: 0, features: 1 },
      dim: { workspace: 1, forge: 1, features: 0 },
    })
  })

  it('follows a drag over any focus', () => {
    expect(motionTarget({ ...IDLE, focus: 'forge', drag: { yaw: 1, tilt: -0.3 } }).rotation).toEqual({ yaw: 1, tilt: -0.3 })
  })

  it('lights the core tile while it is attended to', () => {
    expect(motionTarget({ ...IDLE, core: true }).glow).toBe(1)
  })
})

describe('stepMotion', () => {
  it('arrives at once when the step is whole, as under reduced motion', () => {
    const target = motionTarget({ ...IDLE, focus: 'forge', core: true })
    expect(stepMotion(MOTION_AT_REST, target, 1)).toEqual(target)
  })

  it('covers the given fraction of the distance', () => {
    expect(stepMotion(MOTION_AT_REST, motionTarget({ ...IDLE, core: true }), 0.25).glow).toBe(0.25)
  })
})

describe('motionSettled', () => {
  it('is settled at its target', () => {
    expect(motionSettled(MOTION_AT_REST, MOTION_AT_REST)).toBe(true)
  })

  it('is unsettled while a plate is still lifting', () => {
    expect(motionSettled(MOTION_AT_REST, motionTarget({ ...IDLE, focus: 'workspace' }))).toBe(false)
  })
})

describe('plateLift', () => {
  it('keys each product lift by the plate it is drawn on', () => {
    expect(plateLift(motionTarget({ ...IDLE, focus: 'forge' }))).toEqual({ top: 0, left: FOCUS_LIFT, right: 0 })
  })
})
