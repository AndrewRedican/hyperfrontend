import { describe, expect, it } from 'vitest'
import { DEMOS_ROUTE, demoHref, liveDemos } from './demo-manifest'
import { nearestCard, solutionOfPackages, solutionOfRoute } from './nearest-card'
import { PRODUCTS } from './products'
import { packageCard, SITE_CARD, solutionCard } from './social-cards'

/**
 * A package's description as a test names it, so its card's alternative text is predictable.
 *
 * @param packageName - The package's registry name
 * @returns A sentence naming it
 */
const describedAs = (packageName: string): string => `what ${packageName} is for`

describe('solutionOfRoute', () => {
  it.each(PRODUCTS.map((product) => [product.route, product.id]))('places %s in %s', (route, id) => {
    expect(solutionOfRoute(`${route}/`)).toBe(id)
  })

  it.each(['/docs/quick-start/', '/docs/core-concepts', '/docs/core-concepts/security/'])(
    'places %s, a page of prose about Features, in it',
    (route) => {
      expect(solutionOfRoute(route)).toBe('features')
    }
  )

  it('places the demo catalogue and every live demo in Features, which they are built with', () => {
    const routes = [DEMOS_ROUTE, ...liveDemos().map(demoHref)]
    expect(routes.map(solutionOfRoute)).toEqual(routes.map(() => 'features'))
  })

  it('places a page beneath a solution package in that solution', () => {
    expect(solutionOfRoute('/docs/libraries/forge/architecture/')).toBe('forge')
  })

  it.each(['/', '/docs/', '/docs/manifesto/', '/docs/guides/', '/docs/libraries/', '/docs/libraries/nexus/', '/articles/', '/demosaic/'])(
    'places %s in no solution',
    (route) => {
      expect(solutionOfRoute(route)).toBeUndefined()
    }
  )
})

describe('solutionOfPackages', () => {
  it.each([
    [['@hyperfrontend/server', '@hyperfrontend/forge'], 'forge'],
    [['@hyperfrontend/features', '@hyperfrontend/nexus', '@hyperfrontend/network-protocol'], 'features'],
  ])('names the solution that claims every one of %j', (packages, id) => {
    expect(solutionOfPackages(packages)).toBe(id)
  })

  it('names the solution that claims most of the packages', () => {
    expect(solutionOfPackages(['@hyperfrontend/forge', '@hyperfrontend/server', '@hyperfrontend/logging'])).toBe('forge')
  })

  it.each([
    [['@hyperfrontend/forge', '@hyperfrontend/workspace']],
    [['@hyperfrontend/builder', '@hyperfrontend/linter', '@hyperfrontend/features']],
  ])('names none for %j, which two solutions claim as many of', (packages) => {
    expect(solutionOfPackages(packages)).toBeUndefined()
  })

  it('names none when the leading solution claims no more than half', () => {
    expect(solutionOfPackages(['@hyperfrontend/cryptography', '@hyperfrontend/string-utils'])).toBeUndefined()
  })

  it('names none for no packages', () => {
    expect(solutionOfPackages([])).toBeUndefined()
  })
})

describe('nearestCard', () => {
  it("gives a page in a solution that solution's card, whatever packages it names", () => {
    expect(nearestCard({ path: '/docs/quick-start/', packages: ['@hyperfrontend/logging'] }, describedAs)).toEqual(solutionCard('features'))
  })

  it("gives a page about one package that package's card", () => {
    expect(nearestCard({ path: '/docs/guides/g/', packages: ['@hyperfrontend/logging'] }, describedAs)).toEqual(
      packageCard('@hyperfrontend/logging', 'what @hyperfrontend/logging is for')
    )
  })

  it('gives a page about several packages the card of the solution most of them belong to', () => {
    expect(
      nearestCard({ path: '/docs/guides/g/', packages: ['@hyperfrontend/workspace', '@hyperfrontend/versioning'] }, describedAs)
    ).toEqual(solutionCard('workspace'))
  })

  it("gives a page in no solution that names no package the site's card", () => {
    expect(nearestCard({ path: '/docs/manifesto/' }, describedAs)).toEqual(SITE_CARD)
  })

  it("gives a page whose packages no one solution mostly claims the site's card", () => {
    expect(nearestCard({ path: '/docs/guides/g/', packages: ['@hyperfrontend/forge', '@hyperfrontend/workspace'] }, describedAs)).toEqual(
      SITE_CARD
    )
  })
})
