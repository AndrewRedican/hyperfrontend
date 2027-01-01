/**
 * The three ways into a product, shallowest first: why to use it, how to use
 * it, and how it is built; and the one product a package page belongs to.
 *
 * @module lib/product-views
 */

import type { Product } from './products'
import { PRODUCTS } from './products'

/** One of a product's three views: its own page, its package overview, its architecture. */
export type ProductView = 'why' | 'overview' | 'architecture'

/** A view as the switcher offers it. */
export interface ViewStep {
  /** Which view */
  view: ProductView
  /** What the switcher calls it */
  label: string
  /** Where it is, with the trailing slash the site's pages are addressed by */
  href: string
  /** How deep it goes, one to three, for the strata mark beside the label */
  depth: 1 | 2 | 3
}

/**
 * A product's views that exist today, shallowest first. The product page is
 * left out while it is planned, so the switcher never offers a route that is
 * not there, unless the switcher is drawn on that page itself.
 * @param product - Which product to list the views of, as PRODUCTS holds it
 * @param current - The view the switcher is drawn on, which always exists
 * @returns Its views, in depth order
 * @example
 * ```typescript
 * productViews(getProduct('forge')).map((step) => step.label) // ['Why', 'Overview', 'Architecture'] once its page is live
 * ```
 */
export function productViews(product: Product, current?: ProductView): ViewStep[] {
  const why: ViewStep[] =
    product.page === 'live' || current === 'why' ? [{ view: 'why', label: 'Why', href: `${product.route}/`, depth: 1 }] : []
  return [
    ...why,
    { view: 'overview', label: 'Overview', href: `${product.docsRoute}/`, depth: 2 },
    { view: 'architecture', label: 'Architecture', href: `${product.architectureRoute}/`, depth: 3 },
  ]
}

/**
 * The product whose anchor package a page documents, so its overview and
 * architecture pages can offer the product's other views. A package that is
 * only associated with a product, such as builder, is not its anchor and gets
 * no switcher.
 * @param packageName - The npm package the page documents
 * @returns The product, or undefined for any package that anchors none
 * @example
 * ```typescript
 * productAnchoredBy('@hyperfrontend/forge')?.id // 'forge'
 * productAnchoredBy('@hyperfrontend/builder') // undefined
 * ```
 */
export function productAnchoredBy(packageName: string): Product | undefined {
  return PRODUCTS.find((product) => product.packageName === packageName)
}
