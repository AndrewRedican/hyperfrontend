import type { ReportOptions } from './options'
import type { RunReportRequest } from './report'
import { describe, expect, it } from 'vitest'
import { MEASURED_EVENT_NAMES } from '../analytics-events'
import { buildAnalyticsReport, parseRunReport, productInterest, reportRequests, UNTAGGED_CAMPAIGNS } from './report'

const OPTIONS: ReportOptions = { range: { startDate: '6daysAgo', endDate: 'today', label: 'last 7 days' }, top: 5, json: false }

/**
 * A Data API response body with the given rows.
 *
 * @param rows - Each row's dimension values, then its metric values.
 * @param metadata - The response's `metadata` object: sampling and thresholding flags.
 * @returns A body shaped as `runReport` answers.
 */
function body(rows: Array<[string[], string[]]>, metadata: Record<string, unknown> = {}): unknown {
  return {
    rows: rows.map(([dimensions, metrics]) => ({
      dimensionValues: dimensions.map((value) => ({ value })),
      metricValues: metrics.map((value) => ({ value })),
    })),
    metadata,
  }
}

/**
 * The first dimension a request breaks down by.
 *
 * @param request - A request the report under test sent.
 * @returns Its first dimension's name, or `none`.
 */
function firstDimension(request: RunReportRequest): string {
  return request.dimensions?.[0]?.name ?? 'none'
}

describe('reportRequests', () => {
  it('asks only for the taxonomy events', () => {
    expect(reportRequests(OPTIONS).events.dimensionFilter).toEqual({
      filter: { fieldName: 'eventName', inListFilter: { values: [...MEASURED_EVENT_NAMES] } },
    })
  })

  it('bounds every ranked list by the operator row count', () => {
    const requests = reportRequests(OPTIONS)
    expect([requests.pages.limit, requests.sources.limit, requests.campaigns.limit, requests.demos.limit]).toEqual([5, 5, 5, 5])
  })

  it('asks every section for the same days', () => {
    const ranges = Object.values(reportRequests(OPTIONS)).map((request) => request.dateRanges)
    expect(new Set(ranges.map((range) => JSON.stringify(range)))).toEqual(
      new Set([JSON.stringify([{ startDate: '6daysAgo', endDate: 'today' }])])
    )
  })
})

describe('acquisition', () => {
  it('asks for sources by source and medium, and for campaigns without the placeholders google gives untagged sessions', () => {
    const requests = reportRequests(OPTIONS)
    expect([requests.sources.dimensions, requests.campaigns.dimensionFilter]).toEqual([
      [{ name: 'sessionSource' }, { name: 'sessionMedium' }],
      { notExpression: { filter: { fieldName: 'sessionCampaignName', inListFilter: { values: [...UNTAGGED_CAMPAIGNS] } } } },
    ])
  })

  it('labels sources as source / medium and campaigns as campaign · source / medium', async () => {
    const report = await buildAnalyticsReport('123', OPTIONS, async (request) =>
      firstDimension(request) === 'sessionCampaignName'
        ? { ok: true, body: body([[['launch-post', 'ref', 'link'], ['12']]]) }
        : firstDimension(request) === 'sessionSource'
          ? { ok: true, body: body([[['google', 'organic'], ['30']]]) }
          : { ok: true, body: body([]) }
    )
    expect([report.sources, report.campaigns]).toEqual([
      { available: true, rows: [{ label: 'google / organic', value: 30 }] },
      { available: true, rows: [{ label: 'launch-post · ref / link', value: 12 }] },
    ])
  })
})

describe('parseRunReport', () => {
  it('reads rows and turns unreadable numbers into zero', () => {
    expect(parseRunReport(body([[['/docs/'], ['12', 'x']]])).rows).toEqual([{ dimensions: ['/docs/'], metrics: [12, 0] }])
  })

  it('skips anything not shaped as a response', () => {
    expect(parseRunReport({ rows: [null, 3, { dimensionValues: [{ value: 7 }], metricValues: 'no' }] }).rows).toEqual([
      { dimensions: [''], metrics: [] },
    ])
  })

  it('reads nothing from a body that is not an object', () => {
    expect(parseRunReport('nope')).toEqual({ rows: [], caveats: [] })
  })

  it('carries sampling and thresholding caveats', () => {
    expect(parseRunReport(body([], { samplingMetadatas: [{}], subjectToThresholding: true })).caveats).toEqual([
      'sampled: Google answered from a sample of the events',
      'thresholded: Google withheld rows with too few visitors',
    ])
  })
})

describe('productInterest', () => {
  it('adds up each product page and its sub-pages, and nothing that merely shares a prefix', () => {
    const rows = [
      { dimensions: ['/solutions/forge/'], metrics: [10] },
      { dimensions: ['/solutions/forge/self-hosting/'], metrics: [2] },
      { dimensions: ['/solutions/forgery/'], metrics: [100] },
      { dimensions: ['/solutions/workspace'], metrics: [4] },
    ]
    expect(productInterest(rows)).toEqual([
      { label: 'Forge', value: 12 },
      { label: 'Workspace', value: 4 },
      { label: 'Features', value: 0 },
    ])
  })
})

describe('buildAnalyticsReport', () => {
  it('builds every section from the answers', async () => {
    const report = await buildAnalyticsReport('123', OPTIONS, async (request) => {
      const dimension = firstDimension(request)
      if (dimension === 'none') return { ok: true, body: body([[[], ['40', '30', '90']]]) }
      if (dimension === 'eventName') return { ok: true, body: body([[['demo_open'], ['6']]]) }
      if (dimension === 'customEvent:product') return { ok: true, body: body([[['forge', 'live-service'], ['3']]]) }
      return { ok: true, body: body([[['x'], ['1']]], { subjectToThresholding: true }) }
    })
    expect([report.totals, report.events, report.productCtas, report.caveats]).toEqual([
      { available: true, value: { sessions: 40, activeUsers: 30, pageViews: 90 } },
      { available: true, rows: [{ label: 'demo_open', value: 6 }] },
      { available: true, rows: [{ label: 'forge → live-service', value: 3 }] },
      ['thresholded: Google withheld rows with too few visitors'],
    ])
  })

  it('names the custom dimension a refused section needs, and keeps the rest', async () => {
    const report = await buildAnalyticsReport('123', OPTIONS, async (request) =>
      firstDimension(request).startsWith('customEvent:') ? { ok: false, status: 400, message: 'bad field' } : { ok: true, body: body([]) }
    )
    expect([report.demos, report.pages]).toEqual([
      { available: false, reason: 'register the event parameter "demo_slug" as an event-scoped custom dimension to see this' },
      { available: true, rows: [] },
    ])
  })

  it('reports any other refusal as Google gave it', async () => {
    const report = await buildAnalyticsReport('123', OPTIONS, async () => ({ ok: false, status: 403, message: 'no access' }))
    expect([report.totals, report.pages]).toEqual([
      { available: false, reason: 'Google answered 403: no access' },
      { available: false, reason: 'Google answered 403: no access' },
    ])
  })

  it('counts zero for totals Google returned no row for', async () => {
    const report = await buildAnalyticsReport('123', OPTIONS, async () => ({ ok: true, body: body([]) }))
    expect(report.totals).toEqual({ available: true, value: { sessions: 0, activeUsers: 0, pageViews: 0 } })
  })
})
