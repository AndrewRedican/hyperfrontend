import type { Product } from './products'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { LIBRARIES } from './content'
import { libraryRoute } from './library-routes'
import { getProduct, PRODUCTS, productHref, productsForPackage, UMBRELLA } from './products'

const APP_DIR = resolve(process.cwd(), 'src/app')
const WORKSPACE_ROOT = resolve(process.cwd(), '../..')

/**
 * Whether a site-relative route has a page file behind it.
 *
 * @param route - Site-relative route, without a trailing slash
 * @returns True when the app directory holds that route's page
 */
function hasPage(route: string): boolean {
  return existsSync(join(APP_DIR, route, 'page.tsx'))
}

/**
 * Whether a documented package is withheld from the registry.
 *
 * @param packageName - npm package name
 * @returns The package manifest's `private` flag, false when absent
 */
function isPrivate(packageName: string): boolean {
  const library = LIBRARIES.find((entry) => entry.packageName === packageName)
  if (!library) throw new Error(`not documented: ${packageName}`)
  const manifest = parse(readFileSync(join(WORKSPACE_ROOT, dirname(library.readmePath), 'package.json'), 'utf-8')) as { private?: boolean }
  return manifest.private === true
}

const DOCUMENTED = createSet(LIBRARIES.map((library) => library.packageName))

describe('PRODUCTS', () => {
  it('carries a distinct identifier per product', () => {
    expect(createSet(PRODUCTS.map((product) => product.id)).size).toBe(PRODUCTS.length)
  })

  it('reserves a route under /products named by the product identifier', () => {
    expect(PRODUCTS.filter((product) => product.route !== `/products/${product.id}`)).toEqual([])
  })

  it('marks a page live exactly when its route file exists', () => {
    expect(PRODUCTS.filter((product) => (product.page === 'live') !== hasPage(product.route)).map((product) => product.id)).toEqual([])
  })

  it('points each product at the documentation route of its anchor package', () => {
    for (const product of PRODUCTS) {
      const library = LIBRARIES.find((entry) => entry.packageName === product.packageName)
      expect(product.docsRoute).toBe(library && libraryRoute(library.slug, library.category))
    }
  })

  it('points each product at an architecture document its anchor package publishes', () => {
    const published = PRODUCTS.filter((product) =>
      LIBRARIES.some((library) => library.packageName === product.packageName && library.architecturePath !== undefined)
    )

    expect(published.filter((product) => product.architectureRoute === `${product.docsRoute}/architecture`)).toEqual(PRODUCTS)
  })

  it('lists the anchor package first among its associated packages', () => {
    expect(PRODUCTS.filter((product) => product.packages[0] !== product.packageName)).toEqual([])
  })

  it('associates no package twice with one product', () => {
    expect(PRODUCTS.filter((product) => createSet(product.packages).size !== product.packages.length)).toEqual([])
  })

  it('associates only packages the site documents', () => {
    expect(PRODUCTS.flatMap((product) => product.packages).filter((packageName) => !DOCUMENTED.has(packageName))).toEqual([])
  })

  it('associates only packages published to the registry', () => {
    expect(PRODUCTS.flatMap((product) => product.packages).filter(isPrivate)).toEqual([])
  })

  it('backs every product with proof a reader can inspect beyond its own documentation', () => {
    expect(PRODUCTS.filter((product) => !product.evidence.some((evidence) => evidence.kind !== 'documentation'))).toEqual([])
  })

  it('links evidence on the site only to routes that exist', () => {
    const routes = PRODUCTS.flatMap((product) => product.evidence.map((evidence) => evidence.href)).filter((href) => href.startsWith('/'))

    expect(routes.filter((route) => !hasPage(route))).toEqual([])
  })

  it('links evidence off the site only over https', () => {
    const urls = PRODUCTS.flatMap((product) => product.evidence.map((evidence) => evidence.href)).filter((href) => !href.startsWith('/'))

    expect(urls.filter((url) => !url.startsWith('https://'))).toEqual([])
  })
})

describe('UMBRELLA', () => {
  it('sends a reader who wants a part rather than a product to a route that exists', () => {
    expect(hasPage(UMBRELLA.librariesRoute)).toBe(true)
  })
})

describe('getProduct', () => {
  it('finds every product by its identifier', () => {
    expect(PRODUCTS.map((product) => getProduct(product.id))).toEqual(PRODUCTS)
  })
})

describe('productHref', () => {
  const product: Product = { ...getProduct('forge'), page: 'planned' }

  it('links a planned product to its package documentation', () => {
    expect(productHref(product)).toBe('/docs/libraries/forge')
  })

  it('links a live product to its own page', () => {
    expect(productHref({ ...product, page: 'live' })).toBe('/products/forge')
  })
})

describe('productsForPackage', () => {
  it('returns every product a shared package is associated with, in product order', () => {
    expect(productsForPackage('@hyperfrontend/builder').map((product) => product.id)).toEqual(['workspace', 'features'])
  })

  it('returns nothing for a focused library no product claims', () => {
    expect(productsForPackage('@hyperfrontend/list-utils')).toEqual([])
  })
})
