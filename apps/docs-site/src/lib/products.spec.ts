import type { Product } from './products'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { parseArchitecture } from './architecture-page'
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

  it('reserves a route under /solutions named by the product identifier', () => {
    expect(PRODUCTS.filter((product) => product.route !== `/solutions/${product.id}`)).toEqual([])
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
    expect(productHref({ ...product, page: 'live' })).toBe('/solutions/forge')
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

/** The origin root Markdown links the site at, since it is read on GitHub and npm as well as on the site. */
const PUBLISHED_ORIGIN = 'https://www.hyperfrontend.dev'

describe('the ecosystem map in the root architecture document', () => {
  const rows = parseArchitecture(readFileSync(join(WORKSPACE_ROOT, 'ARCHITECTURE.md'), 'utf-8')).products.map
  const productRows = rows.slice(0, PRODUCTS.length)

  it('lists the products in their declared order, then the focused libraries', () => {
    expect(rows.map((row) => row.label)).toEqual([...PRODUCTS.map((product) => product.name), 'Focused libraries'])
  })

  it('names exactly the packages each product is associated with, anchor first', () => {
    expect(productRows.map((row) => row.packages.map((entry) => entry.name))).toEqual(PRODUCTS.map((product) => [...product.packages]))
  })

  it('links each product where the site links it today', () => {
    expect(productRows.map((row) => row.href)).toEqual(PRODUCTS.map((product) => `${PUBLISHED_ORIGIN}${productHref(product)}/`))
  })

  it('lists every published package no product claims as a focused library', () => {
    const unclaimed = LIBRARIES.map((library) => library.packageName).filter(
      (packageName) => !isPrivate(packageName) && productsForPackage(packageName).length === 0
    )

    expect((rows[PRODUCTS.length]?.packages ?? []).map((entry) => entry.name).sort()).toEqual(unclaimed.sort())
  })

  it('links every package it names to that package overview', () => {
    const misdirected = rows
      .flatMap((row) => row.packages)
      .filter((entry) => {
        const library = LIBRARIES.find((candidate) => candidate.packageName === entry.name)
        return entry.href !== `${PUBLISHED_ORIGIN}/docs/libraries/${library?.slug ?? ''}/`
      })

    expect(misdirected).toEqual([])
  })
})
