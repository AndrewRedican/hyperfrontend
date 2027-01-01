import type { Product } from './products'
import { describe, expect, it } from 'vitest'
import { productAnchoredBy, productViews } from './product-views'
import { getProduct } from './products'

/**
 * A product with its page in the given state.
 * @param page - Whether the product's own page is published
 * @returns The Forge product, in that state
 */
function forge(page: Product['page']): Product {
  return { ...getProduct('forge'), page }
}

describe('productViews', () => {
  it('offers all three views, shallowest first, once the product page is live', () => {
    expect(productViews(forge('live')).map((step) => [step.label, step.href, step.depth])).toEqual([
      ['Why', '/solutions/forge/', 1],
      ['Overview', '/docs/libraries/forge/', 2],
      ['Architecture', '/docs/libraries/forge/architecture/', 3],
    ])
  })

  it('leaves out the product page while it is planned', () => {
    expect(productViews(forge('planned')).map((step) => step.view)).toEqual(['overview', 'architecture'])
  })

  it('keeps the product page when the switcher is drawn on it before its flag flips', () => {
    expect(productViews(forge('planned'), 'why').map((step) => step.view)).toEqual(['why', 'overview', 'architecture'])
  })
})

describe('productAnchoredBy', () => {
  it('finds the product a package anchors', () => {
    expect(productAnchoredBy('@hyperfrontend/features')?.id).toBe('features')
  })

  it('finds none for a package a product only includes', () => {
    expect(productAnchoredBy('@hyperfrontend/builder')).toBeUndefined()
  })
})
