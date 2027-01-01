import { describe, expect, it } from 'vitest'
import { currentHeaderLink, headerRecommendation, isPackageOverview } from './header-emphasis'
import { mainNavLinks } from './navigation'
import { PRODUCTS, productHref } from './products'

const HREFS = mainNavLinks.map((link) => link.href)

describe('currentHeaderLink', () => {
  it('gives a guide to Guides rather than to Docs as well', () => {
    expect(currentHeaderLink('/docs/guides/some-guide/', HREFS)).toBe('/docs/guides')
  })

  it('gives a package page to Docs', () => {
    expect(currentHeaderLink('/docs/libraries/nexus/', HREFS)).toBe('/docs')
  })

  it.each(['/architecture/', '/architecture'])('matches the link itself at %s', (pathname) => {
    expect(currentHeaderLink(pathname, HREFS)).toBe('/architecture')
  })

  it('matches only at a path boundary', () => {
    expect(currentHeaderLink('/docsearch', ['/docs'])).toBeNull()
  })

  it.each(['/', '/privacy/'])('leaves %s unclaimed', (pathname) => {
    expect(currentHeaderLink(pathname, HREFS)).toBeNull()
  })
})

describe('isPackageOverview', () => {
  it.each(['/docs/libraries/nexus/', '/docs/libraries/utils/string', '/docs/libraries/features/'])('recognises %s', (pathname) => {
    expect(isPackageOverview(pathname)).toBe(true)
  })

  it.each(['/docs/libraries/nexus/architecture', '/docs/libraries/', '/docs/libraries/utils/'])('refuses %s', (pathname) => {
    expect(isPackageOverview(pathname)).toBe(false)
  })

  it('refuses every live solution introduction', () => {
    const live = PRODUCTS.filter((product) => product.page === 'live').map(productHref)
    expect(live.filter(isPackageOverview)).toEqual([])
  })
})

describe('headerRecommendation', () => {
  it('suggests the solutions from the home page', () => {
    expect(headerRecommendation('/')).toBe('products')
  })

  it('suggests the architecture page from a package overview', () => {
    expect(headerRecommendation('/docs/libraries/nexus/')).toBe('/architecture')
  })

  it('suggests only a route the header actually links to', () => {
    expect(HREFS).toContain(headerRecommendation('/docs/libraries/nexus/'))
  })

  it.each(['/docs/', '/docs/libraries/nexus/architecture', '/architecture/'])('stays neutral on %s', (pathname) => {
    expect(headerRecommendation(pathname)).toBeNull()
  })
})
