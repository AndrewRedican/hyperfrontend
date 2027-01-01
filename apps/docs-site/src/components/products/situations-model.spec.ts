import type { Situation } from '@/lib/product-pitch'
import { describe, expect, it } from 'vitest'
import { selectSituations } from './situations-model'

/**
 * A situation for the specs.
 * @param id - Slug the specs select it by
 * @param backedBy - Its backing, or null for a lead
 * @returns A situation whose pain and resolution name its slug
 */
function situation(id: string, backedBy: string | null = '/docs'): Situation {
  return { id, pain: `${id} pain`, resolution: `${id} resolution`, backedBy }
}

describe('selectSituations', () => {
  const selection = selectSituations(
    [situation('other'), situation('second'), situation('lead', null), situation('first')],
    ['first', 'second', 'lead']
  )

  it('leads with the chosen situations in the chosen order, leaving unbacked ones out', () => {
    expect(selection.leading.map((entry) => entry.id)).toEqual(['first', 'second'])
  })

  it('keeps the rest in the pitch order', () => {
    expect(selection.rest.map((entry) => entry.id)).toEqual(['other'])
  })
})
