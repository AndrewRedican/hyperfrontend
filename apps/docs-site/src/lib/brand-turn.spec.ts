import { describe, expect, it } from 'vitest'
import { BRAND_TURN_MS, brandTurnYaw } from './brand-turn'

/** The yaw at twenty-one even steps through one turn. */
const STEPS = Array.from({ length: 21 }, (_, i) => brandTurnYaw((BRAND_TURN_MS * i) / 20))

/** How far each step turns beyond the one before. */
const DELTAS = STEPS.slice(1).map((yaw, i) => yaw - STEPS[i])

describe('brandTurnYaw', () => {
  it('starts at the published pose', () => {
    expect(brandTurnYaw(0)).toBe(0)
  })

  it('ends one full turn later', () => {
    expect(brandTurnYaw(BRAND_TURN_MS)).toBeCloseTo(2 * Math.PI, 10)
  })

  it('holds the end pose past the end', () => {
    expect(brandTurnYaw(BRAND_TURN_MS * 3)).toBeCloseTo(2 * Math.PI, 10)
  })

  it('holds the start pose before the start', () => {
    expect(brandTurnYaw(-50)).toBe(0)
  })

  it('is halfway round at half time', () => {
    expect(brandTurnYaw(BRAND_TURN_MS / 2)).toBeCloseTo(Math.PI, 10)
  })

  it('turns one way only', () => {
    expect(DELTAS.every((delta) => delta > 0)).toBe(true)
  })

  it('is slower at both ends than in the middle', () => {
    expect(DELTAS[0] < DELTAS[10] && DELTAS[19] < DELTAS[10]).toBe(true)
  })

  it('arrives at once when the turn has no length', () => {
    expect(brandTurnYaw(0, 0)).toBeCloseTo(2 * Math.PI, 10)
  })
})
