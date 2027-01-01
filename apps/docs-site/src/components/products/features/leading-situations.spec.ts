import { PRODUCT_PITCHES } from '@/lib/product-pitch'
import { describe, expect, it } from 'vitest'
import { selectSituations } from '../situations-model'
import { FEATURES_LEADING_SITUATIONS } from './leading-situations'

describe('FEATURES_LEADING_SITUATIONS', () => {
  it('names only published situations of the Features pitch', () => {
    expect(selectSituations(PRODUCT_PITCHES.features.situations, FEATURES_LEADING_SITUATIONS).leading.map((entry) => entry.id)).toEqual([
      ...FEATURES_LEADING_SITUATIONS,
    ])
  })
})
