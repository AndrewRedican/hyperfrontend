import { describe, expect, it } from 'vitest'
import { parseFloat } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { cubeGlyph } from './glyph'

describe('cubeGlyph', () => {
  it('draws one plate per product, in the hero’s order', () => {
    expect(cubeGlyph().faces.map((face) => face.product)).toEqual(['workspace', 'forge', 'features'])
  })

  it('frames every corner of every plate inside its view box', () => {
    const { viewBox, faces } = cubeGlyph()
    const [left, top, width, height] = viewBox.split(' ').map((n) => parseFloat(n))
    const outside = faces.flatMap((face) => face.points).filter(([x, y]) => x <= left || x >= left + width || y <= top || y >= top + height)
    expect(outside).toEqual([])
  })
})
