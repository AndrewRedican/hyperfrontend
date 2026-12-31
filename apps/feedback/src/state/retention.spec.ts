import type { Cutoffs, Records } from './records'
import { describe, expect, it } from '@hyperfrontend/testing'
import { MOST_TRIMMED, retentionTurn } from './retention'

const AT = 1796601600000
const DAY = 86400000

describe('retentionTurn', () => {
  it('trims each kind at its own days, at most so many records a turn, and annotates what it did', async () => {
    const calls: unknown[] = []
    const annotated: unknown[] = []
    const records = {
      trim: async (cutoffs: Cutoffs, most: number) => {
        calls.push({ cutoffs, most })
        return { ratings: 1, reports: 2, contacts: 3 }
      },
    } as unknown as Records
    const turn = retentionTurn({ records, retention: { ratingsDays: 30, reportsDays: 20, contactDays: 10 }, now: () => AT })
    await turn({ signal: new AbortController().signal, annotate: (name, value) => void annotated.push([name, value]) })
    expect({ calls, annotated }).toEqual({
      calls: [{ cutoffs: { ratings: AT - 30 * DAY, reports: AT - 20 * DAY, contacts: AT - 10 * DAY }, most: MOST_TRIMMED }],
      annotated: [
        ['ratings', 1],
        ['reports', 2],
        ['contacts', 3],
      ],
    })
  })
})
