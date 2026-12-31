import { describe, expect, it } from 'vitest'
import { PI } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { ease, hopHeight, INTRO_MS, introFrame, REST_FRAME, span, turnYaw } from './intro'

describe('introFrame', () => {
  it('starts with nothing drawn', () => {
    expect(values(introFrame(0)).filter((progress) => progress !== 0)).toEqual([])
  })

  it('ends with every phase complete', () => {
    expect(values(REST_FRAME).filter((progress) => progress !== 1)).toEqual([])
  })

  it('holds the resting frame after the construction', () => {
    expect(introFrame(INTRO_MS * 3)).toEqual(REST_FRAME)
  })

  it('draws the axes before giving the plane depth', () => {
    const frame = introFrame(1570)
    expect({ axisX: frame.axisX, axisY: frame.axisY, depth: frame.depth }).toEqual({ axisX: 1, axisY: 1, depth: 0 })
  })

  it('turns the frame only once the wireframe is complete', () => {
    const frame = introFrame(2755)
    expect({ wire: frame.wire, turn: frame.turn }).toEqual({ wire: 1, turn: 0 })
  })

  it('paints the faces only after the turn', () => {
    const frame = introFrame(3350)
    expect({ turn: frame.turn, paint: frame.paint }).toEqual({ turn: 1, paint: 0 })
  })
})

describe('turnYaw', () => {
  it('starts half a turn round', () => {
    expect(turnYaw(0)).toBe(-PI)
  })

  it('arrives at the established angle', () => {
    expect(turnYaw(1)).toBe(0)
  })
})

describe('span', () => {
  it('is linear inside its window', () => {
    expect(span(150, 100, 200)).toBe(0.5)
  })
})

describe('ease', () => {
  it('passes through the midpoint', () => {
    expect(ease(0.5)).toBe(0.5)
  })
})

describe('hopHeight', () => {
  it('rests on the baseline once the bounce is over', () => {
    expect(hopHeight(1)).toBe(0)
  })

  it('makes each hop lower than the last', () => {
    expect(hopHeight(0.5 / 3)).toBeGreaterThan(hopHeight(1.5 / 3))
  })
})
