import { describe, expect, it } from 'vitest'
import { values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { CALLOUT_PLACES, CALLOUT_WIDTH, leaderPoints, STAGE_BOX, stagePercent } from './layout'

describe('leaderPoints', () => {
  it('runs straight up from the Workspace face, then across to its callout', () => {
    expect(leaderPoints('workspace', [540, 290])).toEqual([
      [540, 290],
      [540, 82],
      [698, 82],
    ])
  })

  it('ends a left callout leader just past its right edge', () => {
    expect(leaderPoints('forge', [450, 470])[2][0]).toBe(CALLOUT_PLACES.forge.x + CALLOUT_WIDTH + 12)
  })

  it('swings a side leader outward before it turns', () => {
    expect(leaderPoints('features', [630, 470])[1][0]).toBe(670)
  })
})

describe('the callout places', () => {
  it('keeps every callout inside the stage', () => {
    expect(values(CALLOUT_PLACES).filter((place) => place.x < 0 || place.x + CALLOUT_WIDTH > STAGE_BOX.width)).toEqual([])
  })
})

describe('stagePercent', () => {
  it('expresses a stage position as percentages', () => {
    expect(stagePercent([500, 205])).toEqual({ left: '50%', top: '25%' })
  })
})
