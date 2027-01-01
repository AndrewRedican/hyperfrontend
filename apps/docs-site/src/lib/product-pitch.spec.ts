import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { entries, values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { FOCUSED_PAINS, PRODUCT_PITCHES } from './product-pitch'

const GUIDES_SOURCE = resolve(process.cwd(), 'content/guides')

/** The fewest backed situations a product's set may hold and still give a campaign choices. */
const FEWEST_BACKED = 6

describe('PRODUCT_PITCHES', () => {
  it('names a guide that exists for every product and focused pain', () => {
    const guides = [...values(PRODUCT_PITCHES).map((pitch) => pitch.guide), ...FOCUSED_PAINS.map((pain) => pain.guide)]
    expect(guides.filter((slug) => !existsSync(resolve(GUIDES_SOURCE, slug, 'guide.md')))).toEqual([])
  })

  it('gives every situation an identifier unique within its product', () => {
    const repeated = entries(PRODUCT_PITCHES).flatMap(([product, pitch]) =>
      pitch.situations
        .filter((situation, index) => pitch.situations.findIndex((other) => other.id === situation.id) !== index)
        .map((situation) => `${product}/${situation.id}`)
    )
    expect(repeated).toEqual([])
  })

  it('backs each published situation with a site route', () => {
    const offsite = values(PRODUCT_PITCHES)
      .flatMap((pitch) => pitch.situations)
      .filter((situation) => situation.backedBy !== null && !situation.backedBy.startsWith('/'))
    expect(offsite).toEqual([])
  })

  it('keeps enough backed situations for every product', () => {
    const thin = entries(PRODUCT_PITCHES)
      .filter(([, pitch]) => pitch.situations.filter((situation) => situation.backedBy !== null).length < FEWEST_BACKED)
      .map(([product]) => product)
    expect(thin).toEqual([])
  })
})
