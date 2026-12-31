import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { openRecords } from '../state/records'
import { summarize, surfaceTallies } from './summary'

// note: The digest of a deletion key a report is kept with: the specs here never delete by it.
const DIGEST = '0'.repeat(64)

const AT = 1796601600000
const WINDOW = { since: AT, until: AT + 100 }

/**
 * Opens records holding a week's worth of feedback: two satisfaction ratings, usefulness of three pages, and three reports.
 *
 * @returns The records.
 */
async function filled() {
  const records = await openRecords({ store: memoryMetadataStore(), tenant: 'hyperfrontend' })
  await records.addRating({ question: 'satisfaction', surface: null, stars: 5 }, AT)
  await records.addRating({ question: 'satisfaction', surface: null, stars: 4 }, AT + 1)
  for (const stars of [2, 3]) await records.addRating({ question: 'usefulness', surface: '/docs/forge', stars }, AT + 2)
  for (const stars of [5, 5]) await records.addRating({ question: 'usefulness', surface: '/docs/server', stars }, AT + 3)
  await records.addRating({ question: 'usefulness', surface: '/demos/clock', stars: 1 }, AT + 4)
  await records.addRating({ question: 'usefulness', surface: '/docs/forge', stars: 1 }, AT - 1)
  const { id } = await records.addReport({ kind: 'problem', surface: '/docs/forge', text: 'x', contact: null }, AT + 5, DIGEST)
  await records.review(id, 'reviewed', AT + 6)
  await records.addReport({ kind: 'suggestion', surface: null, text: 'y', contact: null }, AT + 7, DIGEST)
  await records.addReport({ kind: 'problem', surface: '/demos/clock', text: 'z', contact: null }, AT + 8, DIGEST)
  return records
}

describe('summarize', () => {
  it('sums up a window, the website and the pages each its own tally', async () => {
    expect(await summarize(await filled(), WINDOW, null, 2)).toEqual({
      window: WINDOW,
      surface: null,
      satisfaction: { count: 2, distribution: [0, 0, 0, 1, 1], mean: 4.5 },
      usefulness: { count: 5, distribution: [1, 1, 1, 0, 2], mean: 3.2, surfaces: 3 },
      reports: { count: 3, problem: 2, suggestion: 1, new: 2, reviewed: 1, dismissed: 0 },
      lowest: [
        { surface: '/docs/forge', count: 2, distribution: [0, 1, 1, 0, 0], mean: 2.5 },
        { surface: '/docs/server', count: 2, distribution: [0, 0, 0, 0, 2], mean: 5 },
      ],
    })
  })

  it('narrows the pages and the reports to a surface, and never the website', async () => {
    expect(await summarize(await filled(), WINDOW, '/docs', 1)).toMatchObject({
      satisfaction: { count: 2 },
      usefulness: { count: 4, surfaces: 2 },
      reports: { count: 1, problem: 1 },
    })
  })
})

describe('surfaceTallies', () => {
  it('tallies each page rated in a window', async () => {
    expect((await surfaceTallies(await filled(), WINDOW, '/demos')).map(({ surface, count }) => ({ surface, count }))).toEqual([
      { surface: '/demos/clock', count: 1 },
    ])
  })
})
