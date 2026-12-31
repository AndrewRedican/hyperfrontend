import type { SearchDocument } from './search/search-contract'
import { describe, expect, it } from 'vitest'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { normalize, search, SEARCH_GROUP_LIMITS, searchGrouped, tokenize } from './search/search-engine'

const DOCUMENTS: SearchDocument[] = [
  {
    url: '/docs/libraries/nexus',
    title: 'Nexus',
    kind: 'library',
    description: 'Cross-window session protocol over postMessage',
    package: '@hyperfrontend/nexus',
    terms: ['postmessage', 'broker'],
    sections: [
      { title: 'Quick Start', anchor: 'quick-start' },
      { title: 'Security', anchor: 'security' },
    ],
  },
  {
    url: '/docs/guides/first-cross-window-connection',
    title: 'Your first cross-window connection',
    kind: 'guide',
    description: 'A page and an iframe that need to talk',
    package: '@hyperfrontend/nexus',
    terms: ['iframe', 'handshake'],
  },
  { url: '/docs/libraries/nexus', anchor: 'api-createBroker', title: 'createBroker', kind: 'api', package: '@hyperfrontend/nexus' },
  { url: '/articles/microfrontends-from-first-principles', title: 'Microfrontends from First Principles', kind: 'article' },
]

/** More symbols sharing a word than the API group shows. */
const SYMBOLS: SearchDocument[] = Array.from({ length: 9 }, (_, n) => ({
  url: '/docs/libraries/nexus',
  anchor: `api-create${n}Thing`,
  title: `create${n}Thing`,
  kind: 'api',
  package: '@hyperfrontend/nexus',
}))

describe('normalize and tokenize', () => {
  it('collapses non-alphanumeric runs to single spaces', () => {
    expect(normalize('@hyperfrontend/nexus!!')).toBe('hyperfrontend nexus')
  })

  it('returns no tokens for a blank or symbol-only query', () => {
    expect([tokenize('   '), tokenize('@/#!')]).toEqual([[], []])
  })
})

describe('search', () => {
  it('returns nothing for an empty query', () => {
    expect(search(DOCUMENTS, '')).toEqual([])
  })

  it('ranks an exact title match above prefix and contains matches', () => {
    const results = search(DOCUMENTS, 'nexus')
    expect(results[0]).toEqual(expect.objectContaining({ href: '/docs/libraries/nexus/', kind: 'library' }))
  })

  it('finds an API symbol and deep-links its anchor', () => {
    const results = search(DOCUMENTS, 'createbroker')
    expect(results[0]).toEqual(expect.objectContaining({ href: '/docs/libraries/nexus/#api-createBroker', kind: 'api' }))
  })

  it('finds an API symbol by one word of its name', () => {
    expect(search(DOCUMENTS, 'broker').map((result) => result.href)).toContain('/docs/libraries/nexus/#api-createBroker')
  })

  it('surfaces section matches with the parent document as context', () => {
    const results = search(DOCUMENTS, 'quick start')
    expect(results).toEqual([expect.objectContaining({ href: '/docs/libraries/nexus/#quick-start', context: 'Nexus', group: 'sections' })])
  })

  it('lets the parent document supply a word a section heading lacks', () => {
    expect(search(DOCUMENTS, 'nexus security').map((result) => result.href)).toContain('/docs/libraries/nexus/#security')
  })

  it('requires every word of a two-word query', () => {
    expect(search(DOCUMENTS, 'handshake zebra')).toEqual([])
  })

  it('matches words across fields', () => {
    expect(search(DOCUMENTS, 'iframe connection').map((result) => result.href)).toEqual(['/docs/guides/first-cross-window-connection/'])
  })

  it('matches package names typed with their npm punctuation', () => {
    const results = search(DOCUMENTS, '@hyperfrontend/nexus')
    expect(results[0].href).toBe('/docs/libraries/nexus/')
  })

  it('matches guide keywords when the title does not contain the query', () => {
    const results = search(DOCUMENTS, 'handshake')
    expect(results).toEqual([expect.objectContaining({ href: '/docs/guides/first-cross-window-connection/' })])
  })

  it('does not find a symbol by its package name alone', () => {
    expect(search(DOCUMENTS, 'hyperfrontend').map((result) => result.kind)).not.toContain('api')
  })

  it('matches a short word only as a whole word or the start of one', () => {
    expect(search(DOCUMENTS, 'oss')).toEqual([])
  })

  it('matches a longer word inside a word, weakest of all', () => {
    const results = search(DOCUMENTS, 'frontends')
    expect(results).toEqual([expect.objectContaining({ href: '/articles/microfrontends-from-first-principles/', strength: 1 })])
  })

  it('folds plural endings', () => {
    expect(search(DOCUMENTS, 'brokers').map((result) => result.href)).toContain('/docs/libraries/nexus/')
  })

  it('deduplicates results pointing at the same destination', () => {
    const hrefs = search(DOCUMENTS, 'nexus').map((result) => result.href)
    expect(hrefs).toEqual([...createSet(hrefs)])
  })

  it('is deterministic across repeated runs', () => {
    expect(search(DOCUMENTS, 'cross window')).toEqual(search(DOCUMENTS, 'cross window'))
  })

  it('honors the result limit', () => {
    expect(search(DOCUMENTS, 'nexus', 1)).toHaveLength(1)
  })
})

describe('searchGrouped', () => {
  it('returns an empty answer for an empty query', () => {
    expect(searchGrouped(DOCUMENTS, '  ')).toEqual({ groups: [], total: 0, partial: false })
  })

  it('orders equally strong groups from the broader destination to the narrower', () => {
    const ids = searchGrouped(DOCUMENTS, 'nexus').groups.map((group) => group.id)
    expect(ids[0]).toBe('packages')
  })

  it('puts the group with the strongest match first', () => {
    expect(searchGrouped(DOCUMENTS, 'createBroker').groups[0].id).toBe('api')
  })

  it('answers a long query nothing matches whole with what matches all but one word, and says so', () => {
    expect(searchGrouped(DOCUMENTS, 'cross window zebra').partial).toBe(true)
  })

  it('ranks every partial match at the weakest strength', () => {
    const strengths = searchGrouped(DOCUMENTS, 'cross window zebra').groups.flatMap((group) =>
      group.results.map((result) => result.strength)
    )
    expect([...createSet(strengths)]).toEqual([1])
  })

  it('does not relax a query of two words', () => {
    expect(searchGrouped(DOCUMENTS, 'cross zebra')).toEqual({ groups: [], total: 0, partial: false })
  })

  it('caps a group and counts what it holds', () => {
    const [group] = searchGrouped(SYMBOLS, 'thing').groups
    expect({ shown: group.results.length, total: group.total }).toEqual({ shown: SEARCH_GROUP_LIMITS.api, total: 9 })
  })

  it('lists an expanded group in full', () => {
    expect(searchGrouped(SYMBOLS, 'thing', { expanded: ['api'] }).groups[0].results).toHaveLength(9)
  })

  it('lists each package once before a second entry point of any package', () => {
    const packages: SearchDocument[] = [
      { url: '/docs/libraries/versioning', title: 'Versioning', kind: 'library', package: '@hyperfrontend/versioning', terms: ['git'] },
      {
        url: '/docs/libraries/versioning/git',
        title: '@hyperfrontend/versioning/git',
        kind: 'submodule',
        package: '@hyperfrontend/versioning',
        terms: ['git'],
      },
      { url: '/docs/libraries/forge', title: 'Forge', kind: 'library', package: '@hyperfrontend/forge', terms: ['git-host'] },
    ]
    expect(search(packages, 'git').map((result) => result.href)).toEqual([
      '/docs/libraries/versioning/',
      '/docs/libraries/forge/',
      '/docs/libraries/versioning/git/',
    ])
  })

  it('represents a package by the entry point whose import path was typed', () => {
    const packages: SearchDocument[] = [
      { url: '/docs/libraries/versioning', title: 'Versioning', kind: 'library', package: '@hyperfrontend/versioning', terms: ['git'] },
      {
        url: '/docs/libraries/versioning/git',
        title: '@hyperfrontend/versioning/git',
        kind: 'submodule',
        package: '@hyperfrontend/versioning',
      },
    ]
    expect(search(packages, '@hyperfrontend/versioning/git')[0].href).toBe('/docs/libraries/versioning/git/')
  })

  it('answers a keyword of three words to its initials', () => {
    const guides: SearchDocument[] = [
      { url: '/docs/guides/headers', title: 'How to serve a site', kind: 'guide', terms: ['Content-Security-Policy'] },
    ]
    expect(search(guides, 'csp').map((result) => result.href)).toEqual(['/docs/guides/headers/'])
  })
})
