import { PRODUCT_PITCHES } from '@/lib/product-pitch'
import { describe, expect, it } from 'vitest'
import { selectSituations } from '../situations-model'
import { WORKSPACE_LEADING_SITUATIONS } from './leading-situations'

describe('WORKSPACE_LEADING_SITUATIONS', () => {
  it('names only published situations of the Workspace pitch', () => {
    expect(selectSituations(PRODUCT_PITCHES.workspace.situations, WORKSPACE_LEADING_SITUATIONS).leading.map((entry) => entry.id)).toEqual([
      ...WORKSPACE_LEADING_SITUATIONS,
    ])
  })
})
