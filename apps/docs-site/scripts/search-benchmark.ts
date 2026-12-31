import type { SearchIndex } from '../src/lib/search/search-contract'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { logger } from '@hyperfrontend/logging'
import { SEARCH_BENCHMARK } from '../src/lib/search/search-benchmark'
import { searchGrouped, SEARCH_GROUP_IDS } from '../src/lib/search/search-engine'

/** One benchmark query's outcome. */
export interface SearchBenchmarkOutcome {
  /** The query */
  query: string
  /** The best one-based rank of an expected destination in the full ranked list, or 0 when none is listed */
  rank: number
  /** Whether that destination is shown without the reader expanding a group */
  visible: boolean
  /** How many results the query returns */
  total: number
  /** The first result, if any */
  first?: string
  /** Whether the case passes */
  pass: boolean
}

/**
 * Run the benchmark against a search index.
 *
 * Rank is the position in the order the dialog lists results once every
 * group is expanded; `visible` says whether the destination is among the
 * results a group shows before it is expanded.
 *
 * @param index - A serialized search index
 * @returns One outcome per benchmark case, in benchmark order
 */
export function runSearchBenchmark(index: SearchIndex): SearchBenchmarkOutcome[] {
  return SEARCH_BENCHMARK.map((testCase) => {
    const full = searchGrouped(index.documents, testCase.query, { expanded: SEARCH_GROUP_IDS })
    const shown = searchGrouped(index.documents, testCase.query)
    const hrefs = full.groups.flatMap((group) => group.results.map((result) => result.href))
    const shownHrefs = shown.groups.flatMap((group) => group.results.map((result) => result.href))
    const ranks = testCase.expected.map((href) => hrefs.indexOf(href) + 1).filter((rank) => rank > 0)
    const rank = ranks.length > 0 ? ranks.reduce((best, current) => (current < best ? current : best)) : 0
    const pass = testCase.expected.length === 0 ? hrefs.length === 0 : rank > 0 && rank <= testCase.within
    return {
      query: testCase.query,
      rank,
      visible: testCase.expected.some((href) => shownHrefs.includes(href)),
      total: hrefs.length,
      first: hrefs[0],
      pass,
    }
  })
}

if (require.main === module) {
  logger.setLogLevel('log')
  const indexPath = resolve(process.argv[2] ?? resolve(__dirname, '../public/search-index.json'))
  const outcomes = runSearchBenchmark(parse(readFileSync(indexPath, 'utf-8')) as SearchIndex)
  for (const outcome of outcomes) {
    const rank = outcome.rank > 0 ? `${outcome.rank}${outcome.visible ? '' : ' (hidden)'}` : '-'
    logger.log(`${outcome.pass ? 'PASS' : 'FAIL'}\t${outcome.query}\t${rank}\t${outcome.total}\t${outcome.first ?? '-'}`)
  }
  const failed = outcomes.filter((outcome) => !outcome.pass).length
  logger.log(`\n${outcomes.length - failed}/${outcomes.length} pass`)
  process.exitCode = failed > 0 ? 1 : 0
}
