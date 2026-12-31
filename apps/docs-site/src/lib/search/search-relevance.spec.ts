import type { SearchIndex } from './search-contract'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { POSITIVE_INFINITY } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { SEARCH_BENCHMARK } from './search-benchmark'
import { SEARCH_GROUP_IDS, searchGrouped } from './search-engine'

// why: the fixture is a frozen slice of the generated index, the documents that compete for every benchmark query, so a ranking change is judged against real titles and keywords without the specs depending on a docs build
const FIXTURE = parse(readFileSync(resolve(__dirname, '__fixtures__/relevance-index.json'), 'utf-8')) as SearchIndex

/**
 * The hrefs the dialog lists for a query once every group is expanded, in order.
 *
 * @param query - The reader's query
 * @returns Ranked hrefs
 */
function ranked(query: string): string[] {
  return searchGrouped(FIXTURE.documents, query, { expanded: SEARCH_GROUP_IDS }).groups.flatMap((group) =>
    group.results.map((result) => result.href)
  )
}

/**
 * The best one-based rank any of the expected destinations reaches.
 *
 * @param query - The reader's query
 * @param expected - Acceptable destinations
 * @returns The best rank, or infinity when none is listed
 */
function bestRank(query: string, expected: readonly string[]): number {
  const hrefs = ranked(query)
  return expected.reduce((best, href) => {
    const rank = hrefs.indexOf(href) + 1
    return rank > 0 && rank < best ? rank : best
  }, POSITIVE_INFINITY)
}

describe('search relevance benchmark', () => {
  for (const testCase of SEARCH_BENCHMARK) {
    if (testCase.expected.length === 0) {
      it(`finds nothing for "${testCase.query}" (${testCase.intent})`, () => {
        expect(ranked(testCase.query)).toEqual([])
      })
    } else {
      it(`ranks ${testCase.intent} within ${testCase.within} for "${testCase.query}"`, () => {
        expect(bestRank(testCase.query, testCase.expected)).toBeLessThanOrEqual(testCase.within)
      })
    }
  }
})

describe('grouped answers on the real corpus', () => {
  it('lists the packages a concept names before the symbols that share its word', () => {
    expect(
      searchGrouped(FIXTURE.documents, 'logger')
        .groups.map((group) => group.id)
        .slice(0, 2)
    ).toEqual(['packages', 'api'])
  })

  it('leads with the package whose keywords name the concept', () => {
    expect(searchGrouped(FIXTURE.documents, 'logger').groups[0].results[0].href).toBe('/docs/libraries/logging/')
  })

  it('leads with the symbol when the query is one exact name no package claims', () => {
    expect(searchGrouped(FIXTURE.documents, 'createBroker').groups[0].id).toBe('api')
  })

  it('shows another package before a second entry point of the first', () => {
    const packages = searchGrouped(FIXTURE.documents, 'git').groups.find((group) => group.id === 'packages')
    expect(packages?.results.slice(0, 2).map((result) => result.href)).toEqual(['/docs/libraries/versioning/', '/docs/libraries/forge/'])
  })

  it('caps a crowded group and reports how many it holds', () => {
    const api = searchGrouped(FIXTURE.documents, 'changelog').groups.find((group) => group.id === 'api')
    expect({ shown: api?.results.length, more: (api?.total ?? 0) > 6 }).toEqual({ shown: 6, more: true })
  })
})
