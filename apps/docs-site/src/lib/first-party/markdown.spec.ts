import type { DailySeries } from '../download-analytics/series'
import type { AttributionLinks } from './markdown'
import type { FirstPartyEvent, Ledger } from './model'
import { describe, expect, it } from 'vitest'
import { dayNumber } from '../download-analytics/calendar'
import { packAttribution } from './attribution'
import { EMPTY_LEDGER } from './ledger'
import { attributionMarkdown, REMAINDER_CAUTION } from './markdown'

const events: FirstPartyEvent[] = [
  { id: 'railway:a', at: '2026-12-03T10:00:00.000Z', source: 'railway', evidence: 'inferred', fetches: { '@x/busy': [1, 1] } },
  { id: 'ci:1/1/windows/root', at: '2026-12-08T10:00:00.000Z', source: 'ci', evidence: 'inferred', fetches: { '@x/busy': [2, 5] } },
  { id: 'size:@x/busy@1.0.0', at: '2026-12-09T10:00:00.000Z', source: 'size', evidence: 'observed', fetches: { '@x/busy': [1, 1] } },
  { id: 'ci:2/1/windows/root', at: '2026-12-10T10:00:00.000Z', source: 'ci', evidence: 'inferred', fetches: { '@x/busy': [9, 9] } },
]

const ledger: Ledger = {
  events,
  manifest: {
    schema: 1,
    collectedAt: '2026-12-11T08:00:00.000Z',
    coverage: {
      ci: [['2026-12-08', '2026-12-11']],
      railway: [['2026-12-03', '2026-12-11']],
      size: [['2026-12-08', '2026-12-11']],
      local: [],
    },
  },
}

// note: ten days from Dec 1, ten downloads a day, except Dec 10, which npm counted four on: fewer than the nine fetches on record for it
const busy: DailySeries = { name: '@x/busy', start: dayNumber('2026-12-01'), counts: [10, 10, 10, 10, 10, 10, 10, 10, 10, 4] }
const quiet: DailySeries = { name: '@x/quiet', start: dayNumber('2026-12-01'), counts: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1] }
const frontier = dayNumber('2026-12-10')

const links: AttributionLinks = { ledger: 'https://code.example/ledger', collector: 'https://code.example/collector.ts' }

const section = attributionMarkdown(packAttribution(ledger, ['@x/busy', '@x/quiet'], '2026-12-10'), [busy, quiet], frontier, links)
const text = section.join('\n')

describe('attributionMarkdown', () => {
  it('opens with its own heading', () => {
    expect(section[0]).toBe('## Downloads made by our own infrastructure')
  })

  it('writes nothing for a ledger that holds no event', () => {
    expect(attributionMarkdown(packAttribution(EMPTY_LEDGER, ['@x/busy'], '2026-12-10'), [busy], frontier, links)).toEqual([])
  })

  it('sets what is on record against what npm counted since the first record', () => {
    expect(text).toContain('| Since the first record, Dec 3, 2026 | 82 | 1 | 7 | 11 | 10% | 74 |')
  })

  it('states the span every recurring source covers apart', () => {
    expect(text).toContain('| Since every source records, Dec 8, 2026 | 27 | 1 | 6 | 10 | 26% | 20 |')
  })

  it('carries the caution the remainder is never shown without', () => {
    expect(text).toContain(REMAINDER_CAUTION)
  })

  it('words the caution exactly as the brief requires', () => {
    expect(REMAINDER_CAUTION).toBe('The remainder is not a count of users, unique installations or verified adopters.')
  })

  it('counts the downloads from before any record apart and says nothing else about them', () => {
    expect(text).toContain('22 downloads were counted outside Dec 3 – 10, 2026, on days no record of our own fetches covers')
  })

  it('says nothing about the days after the last collection either', () => {
    const stale: Ledger = {
      ...ledger,
      manifest: { ...ledger.manifest, coverage: { ...ledger.manifest.coverage, size: [['2026-12-08', '2026-12-09']] } },
    }
    const lines = attributionMarkdown(packAttribution(stale, ['@x/busy', '@x/quiet'], '2026-12-10'), [busy, quiet], frontier, links)
    expect(lines.join('\n')).toContain('27 downloads were counted outside Dec 3 – 9, 2026')
  })

  it('says how many fetches on record npm did not count', () => {
    expect(text).toContain('the difference is left out, 5 so far')
  })

  it('lists the sources from the one that has recorded longest', () => {
    expect(section.filter((line) => /^\| (Hosted|Pipeline|Size|A development)/.test(line)).map((line) => line.split(' | ')[0])).toEqual([
      '| Hosted demo containers',
      '| Pipeline installs',
      '| Size measurements',
    ])
  })

  it('gives each source its events, its fetches and the most they allow, before reconciliation', () => {
    expect(text).toContain('| Pipeline installs | Dec 8, 2026 | 2 | 11 | 14 |')
  })

  it('leaves a source with no records out of the table', () => {
    expect(text).not.toContain('| A development machine |')
  })

  it('lists only the packages with a fetch on record', () => {
    expect(text).not.toContain('`@x/quiet`')
  })

  it('states each listed package against its own count', () => {
    expect(text).toContain('| `@x/busy` | 74 | 1 | 7 | 11 | 11% | 66 |')
  })

  it('says what the estimate leaves out', () => {
    expect(section).toContain('### What the estimate leaves out')
  })

  it('points at the ledger a reader recomputes the figures from', () => {
    expect(text).toContain('https://code.example/ledger')
  })

  it('names the day the ledger was last extended', () => {
    expect(text).toContain('It was last run 2026-12-11.')
  })

  it('never leaves two empty lines together', () => {
    expect(text).not.toContain('\n\n\n')
  })
})
