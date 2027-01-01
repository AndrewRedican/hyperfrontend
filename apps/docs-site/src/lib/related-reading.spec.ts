import type { GuideIndexEntry, GuideMeta } from '../../scripts/generate-guides.types'
import type { RelatedReadingSources } from './related-reading'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getProduct, productHref, productsForPackage } from './products'
import { GUIDE_CARD_LIMIT, guideRole, rankGuides, rankRelatedReading } from './related-reading'

/** Where the guide units live, each with its `meta.json`. */
const GUIDES_DIR = join(__dirname, '..', '..', 'content', 'guides')

/**
 * A guide index entry with only what ranking reads set to something meaningful.
 *
 * @param slug - Directory name the guide would have, which also names its route and title
 * @param fields - The fields the case is about
 * @returns An index entry
 */
function guide(slug: string, fields: Partial<GuideIndexEntry> & Pick<GuideIndexEntry, 'packages'>): GuideIndexEntry {
  return {
    slug,
    route: `/docs/guides/${slug}`,
    type: 'how-to',
    title: slug,
    problem: `The problem ${slug} solves.`,
    description: '',
    outcome: '',
    priority: 'P1',
    verification: { kind: 'authored' },
    keywords: [],
    headings: [],
    ...fields,
  }
}

/**
 * Sources for a package page with nothing to offer, to extend per case.
 *
 * @param fields - The sources the case is about
 * @returns Complete sources
 */
function sources(fields: Partial<RelatedReadingSources>): RelatedReadingSources {
  return {
    packageName: '@hyperfrontend/example',
    route: '/docs/libraries/example',
    architectureHref: null,
    products: [],
    productHrefs: [],
    guides: [],
    packages: [],
    ...fields,
  }
}

/**
 * Every guide in the corpus, as its index entry would carry it.
 *
 * @returns The guides, read from their `meta.json`
 */
function corpus(): GuideIndexEntry[] {
  return readdirSync(GUIDES_DIR).map((slug) => {
    const meta = JSON.parse(readFileSync(join(GUIDES_DIR, slug, 'meta.json'), 'utf8')) as GuideMeta
    return guide(slug, {
      type: meta.type,
      title: meta.title,
      problem: meta.problem,
      priority: meta.priority,
      packages: meta.packages,
      apis: meta.apis ?? [],
    })
  })
}

describe('guideRole', () => {
  const pkg = '@hyperfrontend/logging'

  it('is primary for the package a guide is about', () => {
    expect(guideRole({ packages: [pkg, '@hyperfrontend/server'] }, pkg)).toBe('primary')
  })

  it('demonstrates a listed package whose symbols the guide teaches', () => {
    expect(guideRole({ packages: ['@hyperfrontend/server', pkg], apis: [{ package: pkg, symbol: 'createLogger' }] }, pkg)).toBe(
      'demonstrates'
    )
  })

  it('only involves a listed package whose symbols it does not teach', () => {
    expect(
      guideRole({ packages: ['@hyperfrontend/server', pkg], apis: [{ package: '@hyperfrontend/server', symbol: 'serve' }] }, pkg)
    ).toBe('involves')
  })

  it('reads an index compiled before guides carried their symbols as involvement', () => {
    expect(guideRole({ packages: ['@hyperfrontend/server', pkg] }, pkg)).toBe('involves')
  })
})

describe('rankGuides', () => {
  const pkg = '@hyperfrontend/testing'

  it('orders by role before priority, so a walkthrough that names the package never outranks a guide about it', () => {
    const ranked = rankGuides(
      [
        guide('walkthrough', { packages: ['@hyperfrontend/workspace', pkg], priority: 'P0', type: 'tutorial' }),
        guide('about', { packages: [pkg], priority: 'P2' }),
        guide('uses', { packages: ['@hyperfrontend/forge', pkg], apis: [{ package: pkg, symbol: 'run' }] }),
      ],
      pkg
    )
    expect(ranked.map((entry) => entry.slug)).toEqual(['about', 'uses', 'walkthrough'])
  })

  it('lets editorial priority, then type, order the guides of one role', () => {
    const ranked = rankGuides(
      [
        guide('diagnose', { packages: [pkg], priority: 'P0', type: 'troubleshooting' }),
        guide('task', { packages: [pkg], priority: 'P1', type: 'how-to' }),
        guide('lesson', { packages: [pkg], priority: 'P0', type: 'tutorial' }),
        guide('answer', { packages: [pkg], priority: 'P0', type: 'recipe' }),
      ],
      pkg
    )
    expect(ranked.map((entry) => entry.slug)).toEqual(['lesson', 'answer', 'diagnose', 'task'])
  })

  it('leaves its input in place', () => {
    const input = [guide('b', { packages: [pkg] }), guide('a', { packages: [pkg] })]
    rankGuides(input, pkg)
    expect(input.map((entry) => entry.slug)).toEqual(['b', 'a'])
  })
})

describe('rankRelatedReading', () => {
  it('offers nothing, rather than generic orientation, for a package with nothing of its own', () => {
    expect(rankRelatedReading(sources({}))).toEqual({ entries: [], guideCount: 0, unshownGuides: 0 })
  })

  it('orders products, architecture, guides, then neighbouring packages', () => {
    const { entries } = rankRelatedReading(
      sources({
        architectureHref: '/docs/libraries/example/architecture',
        products: [{ name: 'Workspace', proposition: 'Own the pipeline.' }],
        productHrefs: ['/docs/libraries/workspace'],
        guides: [guide('one', { packages: ['@hyperfrontend/example'] })],
        packages: [{ href: '/docs/libraries/nexus', title: '@hyperfrontend/nexus', blurb: 'Messaging.', kind: 'Package' }],
      })
    )
    expect(entries.map((entry) => entry.kind)).toEqual(['Solution', 'Architecture', 'How-to', 'Package'])
  })

  it('counts every guide, and the ones the cap leaves off', () => {
    const guides = Array.from({ length: 9 }, (_, index) => guide(`g${index}`, { packages: ['@hyperfrontend/example'] }))
    const reading = rankRelatedReading(sources({ guides }))
    expect(reading).toEqual(expect.objectContaining({ guideCount: 9, unshownGuides: 9 - GUIDE_CARD_LIMIT }))
  })

  it(`draws ${GUIDE_CARD_LIMIT} guide cards when more guides exist`, () => {
    const guides = Array.from({ length: 9 }, (_, index) => guide(`g${index}`, { packages: ['@hyperfrontend/example'] }))
    expect(rankRelatedReading(sources({ guides })).entries).toHaveLength(GUIDE_CARD_LIMIT)
  })

  it('never links the page to itself, whichever way the route is spelled', () => {
    const { entries } = rankRelatedReading(
      sources({
        route: '/docs/libraries/forge/',
        products: [{ name: 'Forge', proposition: 'Own the host.' }],
        productHrefs: ['/docs/libraries/forge'],
      })
    )
    expect(entries).toEqual([])
  })
})

describe('related reading over the real corpus and product model', () => {
  const guides = corpus()

  /**
   * A package's onward links as its page assembles them, minus the README and architecture sources.
   *
   * @param packageName - Registry name of the package whose page is assembled
   * @param route - Its page's route
   * @returns The ranked reading
   */
  function readingFor(packageName: string, route: string) {
    const products = productsForPackage(packageName)
    return rankRelatedReading(
      sources({
        packageName,
        route,
        products,
        productHrefs: products.map(productHref),
        guides: guides.filter((entry) => entry.packages.includes(packageName)),
      })
    )
  }

  it('gives the package with the most guides a short list of guides about it, and counts the rest', () => {
    const reading = readingFor('@hyperfrontend/server', '/docs/libraries/server')
    const guideCards = reading.entries.filter((entry) => entry.kind !== 'Solution')
    const shown = guides.filter((entry) => guideCards.some((card) => card.href === entry.route))
    expect({
      moreThanShown: reading.guideCount > GUIDE_CARD_LIMIT,
      cards: guideCards.length,
      allAboutServer: shown.every((entry) => entry.packages[0] === '@hyperfrontend/server'),
    }).toEqual({ moreThanShown: true, cards: GUIDE_CARD_LIMIT, allAboutServer: true })
  })

  it('leads a package two products share with both of them', () => {
    const reading = readingFor('@hyperfrontend/builder', '/docs/libraries/builder')
    expect(reading.entries.filter((entry) => entry.kind === 'Solution').map((entry) => entry.title)).toEqual([
      getProduct('workspace').name,
      getProduct('features').name,
    ])
  })

  it('does not offer a product anchor its own page as the product until the product has a page', () => {
    const forge = getProduct('forge')
    const reading = readingFor(forge.packageName, forge.docsRoute)
    const products = reading.entries.filter((entry) => entry.kind === 'Solution')
    expect(products).toEqual(forge.page === 'live' ? [expect.objectContaining({ href: forge.route })] : [])
  })

  it('puts a guide about a package ahead of a walkthrough that only involves it', () => {
    const reading = readingFor('@hyperfrontend/testing', '/docs/libraries/testing')
    const first = guides.find((entry) => entry.route === reading.entries.find((card) => card.kind !== 'Solution')?.href)
    expect(first?.packages[0]).toBe('@hyperfrontend/testing')
  })

  it('offers a utility no product claims and no guide covers nothing but what its README names', () => {
    expect(readingFor('@hyperfrontend/function-utils', '/docs/libraries/utils/function')).toEqual({
      entries: [],
      guideCount: 0,
      unshownGuides: 0,
    })
  })
})
