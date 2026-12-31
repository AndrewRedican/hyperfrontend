import type { EcosystemLibrary } from './ecosystem'
import { describe, expect, it } from 'vitest'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { LIBRARIES } from './content'
import { buildEcosystem, ecosystemAltitude, ecosystemRank, ECOSYSTEM_ALTITUDES, ECOSYSTEM_TIERS, selectTopics } from './ecosystem'
import { PRODUCTS } from './products'

/**
 * Build a library with only the fields the ecosystem model reads.
 *
 * @param packageName - npm package name, the key the hierarchy is joined on
 * @param keywords - Keywords the card would draw its topics from
 * @returns A library carrying just enough shape for the model
 */
function library(packageName: string, keywords: string[] = []): EcosystemLibrary {
  return {
    packageName,
    keywords,
    name: packageName.replace('@hyperfrontend/', ''),
    description: `${packageName} description`,
    version: '1.0.0',
    isPrivate: false,
    npmUrl: `https://www.npmjs.com/package/${packageName}/v/1.0.0`,
    href: `/docs/libraries/${packageName.replace('@hyperfrontend/', '')}`,
  }
}

const PLACED_PACKAGES = ECOSYSTEM_TIERS.flatMap((tier) => tier.packages)

describe('ECOSYSTEM_TIERS', () => {
  it('places no package more than once', () => {
    const placed = createSet(PLACED_PACKAGES)

    expect(PLACED_PACKAGES.length).toBe(placed.size)
  })

  it('places every documented library', () => {
    for (const lib of LIBRARIES) {
      expect(PLACED_PACKAGES).toContain(lib.packageName)
    }
  })

  it('names no package the docs site does not document', () => {
    const documented = createSet(LIBRARIES.map((lib) => lib.packageName))

    for (const packageName of PLACED_PACKAGES) {
      expect(documented.has(packageName)).toBe(true)
    }
  })

  it('opens on the complete solutions', () => {
    expect(ECOSYSTEM_TIERS[0].altitude).toBe('solution')
  })

  it('lists the complete solutions in the order the products are presented', () => {
    expect(ECOSYSTEM_TIERS[0].packages).toEqual(PRODUCTS.map((product) => product.packageName))
  })

  it('descends through the altitudes without returning to one it has left', () => {
    const order = Object.keys(ECOSYSTEM_ALTITUDES)
    const seen = ECOSYSTEM_TIERS.map((tier) => order.indexOf(tier.altitude))

    expect(seen).toEqual([...seen].sort((a, b) => a - b))
  })

  it('places exactly the utility packages at the utility altitude', () => {
    const utilities = LIBRARIES.filter((lib) => lib.category === 'utils').map((lib) => lib.packageName)
    const placed = ECOSYSTEM_TIERS.filter((tier) => tier.altitude === 'utility').flatMap((tier) => tier.packages)

    expect([...placed].sort()).toEqual([...utilities].sort())
  })

  it('draws the opening level with the apex emphasis', () => {
    expect(ECOSYSTEM_TIERS[0].emphasis).toBe('apex')
  })

  it('never regains emphasis on the way down', () => {
    const weight = { apex: 3, strong: 2, medium: 1, soft: 0 }

    for (let index = 1; index < ECOSYSTEM_TIERS.length; index++) {
      expect(weight[ECOSYSTEM_TIERS[index].emphasis]).toBeLessThanOrEqual(weight[ECOSYSTEM_TIERS[index - 1].emphasis])
    }
  })

  it('labels every level that shares its altitude with another', () => {
    for (const tier of ECOSYSTEM_TIERS) {
      const siblings = ECOSYSTEM_TIERS.filter((other) => other.altitude === tier.altitude)
      if (siblings.length > 1) expect(tier.label).not.toBe('')
    }
  })

  it('carries a distinct identifier per level', () => {
    expect(createSet(ECOSYSTEM_TIERS.map((tier) => tier.id)).size).toBe(ECOSYSTEM_TIERS.length)
  })
})

describe('ecosystemRank', () => {
  it('ranks the first complete solution above everything else', () => {
    expect(ecosystemRank(PRODUCTS[0].packageName)).toBe(0)
  })

  it('ranks a package by where its level sits, not by where the level lists it', () => {
    expect(ecosystemRank('@hyperfrontend/questions')).toBeLessThan(ecosystemRank('@hyperfrontend/nexus'))
  })

  it('sinks a package no level names below every placed one', () => {
    expect(ecosystemRank('@hyperfrontend/not-a-package')).toBeGreaterThan(ecosystemRank('@hyperfrontend/function-utils'))
  })
})

describe('ecosystemAltitude', () => {
  it('reads the altitude of the level that places a package', () => {
    expect(['@hyperfrontend/forge', '@hyperfrontend/nexus', '@hyperfrontend/list-utils'].map(ecosystemAltitude)).toEqual([
      'solution',
      'library',
      'utility',
    ])
  })

  it('counts a package no level names as a focused library', () => {
    expect(ecosystemAltitude('@hyperfrontend/not-a-package')).toBe('library')
  })
})

describe('selectTopics', () => {
  it('keeps the package author ordering', () => {
    expect(selectTopics(['postmessage', 'cross-window', 'iframe'], '@hyperfrontend/nexus', 3)).toEqual([
      'postmessage',
      'cross-window',
      'iframe',
    ])
  })

  it('stops at the limit', () => {
    expect(selectTopics(['a-one', 'b-two', 'c-three'], '@hyperfrontend/nexus', 2)).toEqual(['a-one', 'b-two'])
  })

  it('drops the keyword that only repeats the package name', () => {
    expect(selectTopics(['logging', 'logger'], '@hyperfrontend/logging', 2)).toEqual(['logger'])
  })

  it('drops keywords that exist to be searched for rather than read', () => {
    expect(selectTopics(['typescript', 'zero-dependencies', 'ajv', 'schema-validator'], '@hyperfrontend/json-utils', 3)).toEqual([
      'schema-validator',
    ])
  })

  it('collapses spellings of one idea onto the first of them', () => {
    expect(selectTopics(['micro-frontend', 'microfrontend', 'micro-frontends', 'mfe'], '@hyperfrontend/features', 4)).toEqual([
      'micro-frontend',
      'mfe',
    ])
  })

  it('collapses a keyword that only extends one already kept', () => {
    expect(selectTopics(['build', 'build-tool', 'build-toolkit', 'bundler'], '@hyperfrontend/builder', 3)).toEqual(['build', 'bundler'])
  })

  it('returns nothing for a package that lists no keywords', () => {
    expect(selectTopics([], '@hyperfrontend/function-utils', 3)).toEqual([])
  })
})

describe('buildEcosystem', () => {
  it('orders the levels as the model declares them', () => {
    const levels = buildEcosystem([
      library('@hyperfrontend/data-utils'),
      library('@hyperfrontend/features'),
      library('@hyperfrontend/nexus'),
    ])

    expect(levels.map((level) => level.tier.id)).toEqual(['solutions', 'messaging', 'utilities'])
  })

  it('orders the packages within a level as the model declares them', () => {
    const levels = buildEcosystem([library('@hyperfrontend/network-protocol'), library('@hyperfrontend/nexus')])

    expect(levels[0].cards.map((card) => card.packageName)).toEqual(['@hyperfrontend/nexus', '@hyperfrontend/network-protocol'])
  })

  it('drops a level nothing lands on, so a filtered view collapses cleanly', () => {
    expect(buildEcosystem([library('@hyperfrontend/features')]).map((level) => level.tier.id)).toEqual(['solutions'])
  })

  it('shows a package no level claims rather than losing it', () => {
    const levels = buildEcosystem([library('@hyperfrontend/features'), library('@hyperfrontend/newcomer')])

    expect(levels[levels.length - 1].cards.map((card) => card.packageName)).toContain('@hyperfrontend/newcomer')
  })

  it('gives each card the topics its own level allows', () => {
    const keywords = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf']
    const levels = buildEcosystem([library('@hyperfrontend/features', keywords), library('@hyperfrontend/logging', keywords)])

    expect({ features: levels[0].cards[0].topics.length, logging: levels[1].cards[0].topics.length }).toEqual({
      features: ECOSYSTEM_TIERS[0].topicLimit,
      logging: ECOSYSTEM_TIERS.find((tier) => tier.id === 'runtime')?.topicLimit,
    })
  })

  it('carries the library fields the cards render', () => {
    const card = buildEcosystem([library('@hyperfrontend/features')])[0].cards[0]

    expect(card).toMatchObject({
      description: '@hyperfrontend/features description',
      href: '/docs/libraries/features',
      version: '1.0.0',
    })
  })

  it('places nothing when there is nothing to place', () => {
    expect(buildEcosystem([])).toEqual([])
  })
})
