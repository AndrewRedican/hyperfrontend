import type { NavItem } from './navigation'
import { describe, expect, it } from 'vitest'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { LIBRARIES } from './content'
import { ecosystemAltitude } from './ecosystem'
import {
  docsNavigation,
  drawerNavigation,
  getNavIconKind,
  mainNavLinks,
  navMarkPackage,
  overviewFirst,
  productNavLinks,
} from './navigation'
import { PRODUCTS, productHref } from './products'

/**
 * Walk the whole tree, so an assertion about routes covers nested entries too.
 *
 * @param items - Navigation items to walk
 * @returns Every item in the tree, parents before children
 */
function flatten(items: NavItem[]): NavItem[] {
  return items.flatMap((item) => [item, ...(item.children ? flatten(item.children) : [])])
}

const LIBRARIES_ENTRY = docsNavigation.find((item) => item.slug === 'Libraries')

describe('docsNavigation', () => {
  it('routes Libraries at the ecosystem index', () => {
    expect(LIBRARIES_ENTRY?.href).toBe('/docs/libraries')
  })

  it('keeps the package subtree under Libraries so it stays expandable', () => {
    expect(LIBRARIES_ENTRY?.children?.length).toBeGreaterThan(0)
  })

  it('carries no second entry for the ecosystem index', () => {
    const claimants = flatten(docsNavigation).filter((item) => item.href === '/docs/libraries')

    expect(claimants.map((item) => item.slug)).toEqual(['Libraries'])
  })

  it('gives each route a single owner, so one entry answers for the active page', () => {
    const routed = flatten(docsNavigation)
      .map((item) => item.href)
      .filter((href): href is string => Boolean(href))

    expect(routed.length).toBe(createSet(routed).size)
  })

  it('reaches every documented package from exactly one entry', () => {
    const named = flatten(docsNavigation)
      .map((item) => item.packageName)
      .filter((name): name is string => Boolean(name))

    expect([...named].sort()).toEqual(LIBRARIES.map((library) => library.packageName).sort())
  })

  it('reaches every package page at its documentation route', () => {
    for (const item of flatten(docsNavigation).filter((entry) => entry.packageName)) {
      expect(item.href).toMatch(/^\/docs\/libraries\//)
    }
  })

  it('names the products in presentation order', () => {
    expect(docsNavigation.filter((item) => item.product).map((item) => item.slug)).toEqual(PRODUCTS.map((product) => product.name))
  })

  it('links each product through productHref', () => {
    expect(docsNavigation.filter((item) => item.product).map((item) => item.href)).toEqual(PRODUCTS.map(productHref))
  })

  it('lists the products ahead of Libraries', () => {
    expect(docsNavigation.findIndex((item) => item.product)).toBeLessThan(docsNavigation.indexOf(LIBRARIES_ENTRY as NavItem))
  })

  it('keeps the products’ anchor packages out of Libraries, so each has one entry', () => {
    const underLibraries = flatten(LIBRARIES_ENTRY?.children ?? []).map((item) => item.packageName)

    for (const product of PRODUCTS) expect(underLibraries).not.toContain(product.packageName)
  })

  it('groups exactly the utility packages under Utilities', () => {
    const utilities = LIBRARIES_ENTRY?.children?.find((item) => item.slug === 'Utilities')
    const grouped = (utilities?.children ?? []).map((item) => item.packageName)
    const expected = LIBRARIES.map((library) => library.packageName).filter((name) => ecosystemAltitude(name) === 'utility')

    expect({ href: utilities?.href, packages: [...grouped].sort() }).toEqual({
      href: '/docs/libraries/utils',
      packages: [...expected].sort(),
    })
  })

  it('lists the Features introductory pages under Features as pages of prose', () => {
    const features = docsNavigation.find((item) => item.product === 'features')
    const pages = (features?.children ?? []).filter((item) => item.page)

    expect(pages.map((item) => item.href)).toEqual(['/docs/quick-start', '/docs/core-concepts', '/docs/core-concepts/security'])
  })

  it('pins each product’s package overview first among its children', () => {
    for (const product of PRODUCTS) {
      const entry = docsNavigation.find((item) => item.product === product.id)

      expect(entry?.children?.[0]).toMatchObject({ packageName: product.packageName, href: product.docsRoute })
    }
  })

  it('lists Features’ pages of prose after its package overview, in their written order', () => {
    const features = docsNavigation.find((item) => item.product === 'features')

    expect(features?.children?.map((item) => item.slug)).toEqual(['features', 'Quick start', 'Core concepts', 'Security model'])
  })

  it('qualifies a product’s package, the one entry named like the entry above it', () => {
    for (const product of PRODUCTS) {
      const entry = docsNavigation.find((item) => item.product === product.id)

      expect(entry?.children?.[0]?.qualifier).toBe('package')
    }
  })

  it('qualifies no package under Libraries, where every entry is one', () => {
    expect(flatten(LIBRARIES_ENTRY?.children ?? []).filter((item) => item.qualifier)).toEqual([])
  })

  it('keeps each package’s own entry points in written order beneath its overview', () => {
    const workspace = docsNavigation.find((item) => item.product === 'workspace')?.children?.[0]

    expect(workspace?.children?.slice(0, 3).map((item) => item.slug)).toEqual(['architecture', 'cli', 'executors'])
  })

  it('leaves an entry without children or a route out of the tree', () => {
    for (const item of flatten(docsNavigation)) {
      expect(Boolean(item.href) || Boolean(item.children?.length)).toBe(true)
    }
  })

  it('keeps the header links clear of the docs tree', () => {
    expect(mainNavLinks.map((link) => link.href)).not.toContain('/docs/libraries')
  })
})

describe('overviewFirst', () => {
  it('moves the package entry ahead of pages written before it', () => {
    const ordered = overviewFirst([
      { slug: 'Quick start', page: true },
      { slug: 'Core concepts', page: true },
      { slug: 'features', packageName: '@hyperfrontend/features' },
    ])

    expect(ordered.map((item) => item.slug)).toEqual(['features', 'Quick start', 'Core concepts'])
  })

  it('leaves entries without a package in the order they came in', () => {
    const ordered = overviewFirst([{ slug: 'b' }, { slug: 'a' }, { slug: 'c' }])

    expect(ordered.map((item) => item.slug)).toEqual(['b', 'a', 'c'])
  })
})

describe('drawerNavigation', () => {
  it('offers every destination once across the main links and the tree', () => {
    const routes = [...mainNavLinks.map((link) => link.href), ...flatten(drawerNavigation).map((item) => item.href)].filter(Boolean)

    expect(routes.length).toBe(createSet(routes).size)
  })

  it('keeps the products in the tree', () => {
    expect(drawerNavigation.filter((item) => item.product).map((item) => item.product)).toEqual(PRODUCTS.map((product) => product.id))
  })
})

describe('productNavLinks', () => {
  it('lists every product through productHref with its anchor package', () => {
    expect(productNavLinks.map((link) => [link.id, link.href, link.packageName])).toEqual(
      PRODUCTS.map((product) => [product.id, productHref(product), product.packageName])
    )
  })
})

describe('navMarkPackage', () => {
  it('draws a package with its own mark', () => {
    expect(navMarkPackage({ slug: 'nexus', packageName: '@hyperfrontend/nexus' })).toBe('@hyperfrontend/nexus')
  })

  it('draws a product with its anchor package’s mark', () => {
    expect(navMarkPackage({ slug: 'Forge', product: 'forge' })).toBe('@hyperfrontend/forge')
  })

  it('draws nothing for an entry that is neither', () => {
    expect(navMarkPackage({ slug: 'Libraries' })).toBeUndefined()
  })
})

describe('getNavIconKind', () => {
  it('marks an entry carrying a package name as a package', () => {
    expect(getNavIconKind({ slug: 'nexus', packageName: '@hyperfrontend/nexus' }, false)).toBe('package')
  })

  it('marks the reserved architecture entry inside a package', () => {
    expect(getNavIconKind({ slug: 'architecture' }, true)).toBe('architecture')
  })

  it('marks a product as a package, so it carries its anchor’s mark', () => {
    expect(getNavIconKind({ slug: 'Forge', product: 'forge' }, false)).toBe('package')
  })

  it('marks a page of prose apart from the entry points beside it', () => {
    expect(getNavIconKind({ slug: 'Quick start', page: true }, true)).toBe('page')
  })

  it('marks any other entry inside a package as a submodule', () => {
    expect(getNavIconKind({ slug: 'browser' }, true)).toBe('submodule')
  })

  it('leaves a section heading such as Libraries unmarked', () => {
    expect(getNavIconKind(LIBRARIES_ENTRY as NavItem, false)).toBeNull()
  })
})
