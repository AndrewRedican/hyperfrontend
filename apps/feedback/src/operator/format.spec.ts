import type { Summary } from '../report/summary'
import { describe, expect, it } from '@hyperfrontend/testing'
import { formatListed, formatReport, formatSummary } from './format'

const AT = 1796601600000
const NONE = { count: 0, distribution: [0, 0, 0, 0, 0], mean: null } as const
const REPORT = {
  reference: 'fb-mxci7eo0-1111111111',
  kind: 'suggestion',
  surface: null,
  text: 'x',
  at: AT,
  status: 'reviewed',
  reviewedAt: AT + 60000,
}

describe('formatSummary', () => {
  it('writes a window with nothing in it', () => {
    const summary: Summary = {
      window: { since: AT, until: AT + 60000 },
      surface: null,
      satisfaction: NONE,
      usefulness: { ...NONE, surfaces: 0 },
      reports: { count: 0, problem: 0, suggestion: 0, new: 0, reviewed: 0, dismissed: 0 },
      lowest: [],
    }
    expect(formatSummary(summary)).toEqual([
      'Feedback from 2026-12-07 00:00 to 2026-12-07 00:01 UTC',
      '',
      'Website satisfaction   no ratings',
      '',
      'Page usefulness        no ratings',
      '',
      'Reports                0: 0 problems, 0 suggestions',
      '                       0 awaiting review, 0 reviewed, 0 dismissed',
      '',
      expect.stringContaining('anonymous'),
    ])
  })

  it('writes the ratings of several pages', () => {
    const summary: Summary = {
      window: { since: AT, until: AT + 60000 },
      surface: null,
      satisfaction: NONE,
      usefulness: { count: 3, distribution: [0, 0, 1, 0, 2], mean: 13 / 3, surfaces: 2 },
      reports: { count: 0, problem: 0, suggestion: 0, new: 0, reviewed: 0, dismissed: 0 },
      lowest: [],
    }
    expect(formatSummary(summary).slice(4, 10)).toEqual([
      'Page usefulness        4.3 / 5 from 3 ratings of 2 pages',
      '  5★      2  ██████████████████████████████',
      '  4★      0',
      '  3★      1  ███████████████',
      '  2★      0',
      '  1★      0',
    ])
  })
})

describe('formatListed', () => {
  it('cuts a long text to one line', () => {
    expect(formatListed({ ...REPORT, text: `${'word '.repeat(40)}\nend`, hasContact: false })[1]).toBe(
      `  ${'word '.repeat(32).slice(0, 159)}…`
    )
  })
})

describe('formatReport', () => {
  it('writes when a report was reviewed, and that it has no contact', () => {
    expect(formatReport({ ...REPORT, contact: null }).slice(3, 6)).toEqual([
      'page       (whole site)',
      'status     reviewed since 2026-12-07 00:01 UTC',
      'contact    (none)',
    ])
  })
})
