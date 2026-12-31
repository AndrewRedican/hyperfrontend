import type { AnalyticsReport } from './report'
import { describe, expect, it } from 'vitest'
import { formatAnalyticsReport, grouped, printable } from './format'

const REPORT: AnalyticsReport = {
  propertyId: '123',
  range: 'last 7 days',
  totals: { available: true, value: { sessions: 1284, activeUsers: 900, pageViews: 5020 } },
  products: {
    available: true,
    rows: [
      { label: 'Workspace', value: 184 },
      { label: 'Forge', value: 92 },
    ],
  },
  pages: { available: true, rows: [{ label: '/evil\u001b[2J\u202e', value: 3 }] },
  sources: { available: true, rows: [] },
  campaigns: { available: true, rows: [{ label: 'launch-post · ref / link', value: 12 }] },
  events: {
    available: true,
    rows: [
      { label: 'repo_visit', value: 87 },
      { label: 'unknown_event', value: 1 },
    ],
  },
  demos: { available: false, reason: 'register the event parameter "demo_slug" as an event-scoped custom dimension to see this' },
  productCtas: { available: true, rows: [{ label: '', value: 2 }] },
  packages: { available: true, rows: [] },
  caveats: ['sampled: Google answered from a sample of the events'],
}

describe('printable', () => {
  it('neutralises control characters, terminal escapes and bidirectional overrides', () => {
    expect(printable('/a\u0007\u001b[31m\u202e\u2066b')).toBe('/a??[31m??b')
  })

  it('cuts text past its width', () => {
    expect(printable('abcdef', 4)).toBe('abc…')
  })
})

describe('grouped', () => {
  it('separates thousands', () => {
    expect([grouped(0), grouped(1284), grouped(1234567.4)]).toEqual(['0', '1,284', '1,234,567'])
  })
})

describe('formatAnalyticsReport', () => {
  const text = formatAnalyticsReport(REPORT)

  it('heads the report with the range and the totals', () => {
    expect(text.split('\n').slice(0, 5)).toEqual([
      'Analytics · last 7 days · GA4 property 123',
      '',
      '  Measured visits 1,284',
      '  Browsers        900',
      '  Page views      5,020',
    ])
  })

  it('draws product interest with bars scaled to the largest', () => {
    expect(text).toContain('  Workspace  184  ████████████████████████\n  Forge       92  ████████████')
  })

  it('names the taxonomy events and leaves unknown names as they came', () => {
    expect(text).toContain('  Repository visits  87\n  unknown_event       1')
  })

  it('prints nothing a terminal would act on', () => {
    const acted = Array.from(text).filter((character) => {
      const code = character.codePointAt(0) ?? 0
      return (code < 0x20 && character !== '\n') || code === 0x202e
    })
    expect(acted).toEqual([])
  })

  it('says why a section is missing, when a list is empty, and when a label is not set', () => {
    expect([
      text.includes('  unavailable: register the event parameter "demo_slug"'),
      text.includes('  none in this range'),
      text.includes('(not set)'),
    ]).toEqual([true, true, true])
  })

  it('lists campaigns with their source and medium', () => {
    expect(text).toContain('Campaigns (campaign · source / medium)\n  launch-post · ref / link  12')
  })

  it('states what the counts cover', () => {
    expect(text.split('\n').slice(-4)).toEqual([
      'Note: sampled: Google answered from a sample of the events.',
      'Counts cover only visitors who allowed analytics; refusals are not estimated, so these are not totals of all visits.',
      '"Browsers" counts Google\'s pseudonymous browser identifiers, not people.',
      'Feedback is a separate dataset with its own report.',
    ])
  })

  it('reports totals Google refused', () => {
    expect(formatAnalyticsReport({ ...REPORT, totals: { available: false, reason: 'Google answered 403: no' } })).toContain(
      '  totals unavailable: Google answered 403: no'
    )
  })
})
