/**
 * The operator's analytics report: what it asks the Google Analytics Data API
 * and how it reads the answers. Transport is injected, so the report is built
 * and tested without a network or a credential.
 *
 * Every section is a `runReport` of the property; a section that needs an
 * event parameter registered as a custom dimension reports itself as
 * unavailable when the property lacks it, and the rest of the report stands.
 */
import type { ReportOptions } from './options'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isFinite } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { MEASURED_EVENT_NAMES } from '../analytics-events'
import { PRODUCTS } from '../products'

/** The campaign names Google gives sessions that no tag or ref mark named. */
export const UNTAGGED_CAMPAIGNS = ['(not set)', '(direct)', '(organic)', '(referral)', '(none)'] as const

/** A range of days in the Data API's request shape. */
export interface RequestDateRange {
  /** First day, as `YYYY-MM-DD` or `NdaysAgo`. */
  startDate: string
  /** Last day, as `YYYY-MM-DD` or `today`. */
  endDate: string
}

/** A dimension or metric, named as the Data API names it. */
export interface NamedField {
  /** The API name, such as `pagePath`, `sessions` or `customEvent:demo_slug`. */
  name: string
}

/** One `runReport` request body, in the Data API's shape. */
export interface RunReportRequest {
  /** The days reported. */
  dateRanges: RequestDateRange[]
  /** The breakdown, if any. */
  dimensions?: NamedField[]
  /** What is counted. */
  metrics: NamedField[]
  /** Which rows count. */
  dimensionFilter?: unknown
  /** The order of the rows. */
  orderBys?: unknown[]
  /** How many rows come back. */
  limit?: number
}

/** A request the property answered. */
export interface AnsweredRequest {
  /** Discriminator. */
  ok: true
  /** The parsed JSON body, not yet trusted. */
  body: unknown
}

/** A request the property refused. */
export interface RefusedRequest {
  /** Discriminator. */
  ok: false
  /** The HTTP status. */
  status: number
  /** Google's message, already made printable. */
  message: string
}

/** What a transport answers for one request. */
export type RunReportAnswer = AnsweredRequest | RefusedRequest

/** Sends one request to the property and answers with its response. */
export type RunReport = (request: RunReportRequest) => Promise<RunReportAnswer>

/** One row of a ranked list. */
export interface ReportRow {
  /** What the row is about: a path, a source, an event, a demo. */
  label: string
  /** Its count. */
  value: number
}

/** A section the property could not answer. */
export interface UnavailableSection {
  /** Discriminator. */
  available: false
  /** Why, in words for the operator. */
  reason: string
}

/** A ranked section that was read. */
export interface RankedSection {
  /** Discriminator. */
  available: true
  /** Its rows, largest first. */
  rows: ReportRow[]
}

/** A ranked section, or why it could not be read. */
export type ReportSection = RankedSection | UnavailableSection

/** The headline figures. */
export interface ReportTotals {
  /** Sessions by visitors who granted analytics. */
  sessions: number
  /** Distinct browsers seen, by Google's pseudonymous identifier. */
  activeUsers: number
  /** Page views sent by the route tracker. */
  pageViews: number
}

/** Headline figures that were read. */
export interface AvailableTotals {
  /** Discriminator. */
  available: true
  /** The figures. */
  value: ReportTotals
}

/** The whole report. */
export interface AnalyticsReport {
  /** The GA4 property asked. */
  propertyId: string
  /** How the range is named. */
  range: string
  /** The headline figures, or why they could not be read. */
  totals: AvailableTotals | UnavailableSection
  /** Page views of each product's pages. */
  products: ReportSection
  /** The most viewed pages. */
  pages: ReportSection
  /** Where sessions came from, as source / medium. */
  sources: ReportSection
  /** Sessions that arrived through a tagged link or a ref mark, by campaign. */
  campaigns: ReportSection
  /** How often each taxonomy event fired. */
  events: ReportSection
  /** Live demo opens by demo. */
  demos: ReportSection
  /** Product calls to action by product and destination. */
  productCtas: ReportSection
  /** Outbound npm visits by package. */
  packages: ReportSection
  /** Caveats Google attached to an answer: sampling, thresholding. */
  caveats: string[]
}

/** The sections the report asks for, each one request. */
export type ReportSectionName = Exclude<keyof AnalyticsReport, 'propertyId' | 'range' | 'caveats'>

/** One parsed row: its dimension values, then its metric values. */
export interface ParsedRow {
  /** Dimension values, in request order. */
  dimensions: string[]
  /** Metric values, in request order; unreadable values are zero. */
  metrics: number[]
}

/** A parsed `runReport` response. */
export interface ParsedResponse {
  /** Its rows. */
  rows: ParsedRow[]
  /** Caveats the response carried. */
  caveats: string[]
}

/** A response that parsed. */
interface ParsedAnswer {
  /** Discriminator. */
  ok: true
  /** The rows and caveats. */
  parsed: ParsedResponse
}

/**
 * A filter on one dimension's exact value.
 *
 * @param fieldName - The dimension.
 * @param value - The value it must equal.
 * @returns The filter expression.
 */
function exactly(fieldName: string, value: string): unknown {
  return { filter: { fieldName, stringFilter: { matchType: 'EXACT', value } } }
}

/**
 * The request for one ranked list.
 *
 * @param options - The operator's options.
 * @param dimensions - The breakdown.
 * @param metric - What is counted.
 * @param filter - Which rows count.
 * @param limit - How many rows come back.
 * @returns The request body.
 */
function ranked(options: ReportOptions, dimensions: string[], metric: string, filter: unknown, limit: number): RunReportRequest {
  return {
    dateRanges: [{ startDate: options.range.startDate, endDate: options.range.endDate }],
    dimensions: dimensions.map((name) => ({ name })),
    metrics: [{ name: metric }],
    ...(filter === undefined ? {} : { dimensionFilter: filter }),
    orderBys: [{ metric: { metricName: metric }, desc: true }],
    limit,
  }
}

/**
 * Every request the report makes, by section.
 *
 * @param options - The operator's options.
 * @returns The request bodies.
 */
export function reportRequests(options: ReportOptions): Record<ReportSectionName, RunReportRequest> {
  const { top } = options
  const productPages = { filter: { fieldName: 'pagePath', stringFilter: { matchType: 'BEGINS_WITH', value: '/solutions/' } } }
  const taxonomy = { filter: { fieldName: 'eventName', inListFilter: { values: [...MEASURED_EVENT_NAMES] } } }
  // why: Google fills the campaign of untagged sessions with placeholders, which are channels, not campaigns
  const tagged = { notExpression: { filter: { fieldName: 'sessionCampaignName', inListFilter: { values: [...UNTAGGED_CAMPAIGNS] } } } }
  return {
    totals: {
      dateRanges: [{ startDate: options.range.startDate, endDate: options.range.endDate }],
      metrics: [{ name: 'sessions' }, { name: 'activeUsers' }, { name: 'screenPageViews' }],
    },
    // why: product interest is the page views of each product's own pages, so no event of its own is needed to report it
    products: ranked(options, ['pagePath'], 'screenPageViews', productPages, 250),
    pages: ranked(options, ['pagePath'], 'screenPageViews', undefined, top),
    sources: ranked(options, ['sessionSource', 'sessionMedium'], 'sessions', undefined, top),
    campaigns: ranked(options, ['sessionCampaignName', 'sessionSource', 'sessionMedium'], 'sessions', tagged, top),
    events: ranked(options, ['eventName'], 'eventCount', taxonomy, MEASURED_EVENT_NAMES.length),
    demos: ranked(options, ['customEvent:demo_slug'], 'eventCount', exactly('eventName', 'demo_open'), top),
    productCtas: ranked(
      options,
      ['customEvent:product', 'customEvent:destination'],
      'eventCount',
      exactly('eventName', 'product_cta'),
      top
    ),
    packages: ranked(options, ['customEvent:package_name'], 'eventCount', exactly('eventName', 'npm_visit'), top),
  }
}

/**
 * Reads the `value` of each entry of a Data API value list.
 *
 * @param list - A `dimensionValues` or `metricValues` array, untrusted.
 * @returns Each entry's string value; an entry without one reads as `''`.
 */
function values(list: unknown): string[] {
  if (!isArray(list)) {
    return []
  }
  return list.map((entry: unknown) => {
    const value = typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>)['value'] : undefined
    return typeof value === 'string' ? value : ''
  })
}

/**
 * Reads a `runReport` response defensively: anything not shaped as expected is skipped, never trusted.
 *
 * @param body - The parsed JSON body.
 * @returns Its rows and caveats.
 */
export function parseRunReport(body: unknown): ParsedResponse {
  const record = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
  const rawRows: unknown[] = isArray(record['rows']) ? record['rows'] : []
  const rows = rawRows
    .filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null)
    .map((row) => ({
      dimensions: values(row['dimensionValues']),
      metrics: values(row['metricValues']).map((value) => {
        const number = Number(value)
        return isFinite(number) ? number : 0
      }),
    }))
  const metadata = (typeof record['metadata'] === 'object' && record['metadata'] !== null ? record['metadata'] : {}) as Record<
    string,
    unknown
  >
  const caveats: string[] = []
  const sampling = metadata['samplingMetadatas']
  if (isArray(sampling) && sampling.length > 0) {
    caveats.push('sampled: Google answered from a sample of the events')
  }
  if (metadata['subjectToThresholding'] === true) {
    caveats.push('thresholded: Google withheld rows with too few visitors')
  }
  return { rows, caveats }
}

/**
 * Why a failed section could not be read, in words for the operator.
 *
 * @param answer - The refusal.
 * @param needsDimension - The custom dimension the section needs, if any.
 * @returns The reason.
 */
function failure(answer: RefusedRequest, needsDimension: string | undefined): string {
  if (needsDimension !== undefined && answer.status === 400) {
    return `register the event parameter "${needsDimension}" as an event-scoped custom dimension to see this`
  }
  return `Google answered ${answer.status}: ${answer.message}`
}

/**
 * Groups product page views by product, through each product's route.
 *
 * @param rows - Page views by path under `/solutions/`.
 * @returns One row per product, most viewed first; products with no views are listed at zero.
 */
export function productInterest(rows: ParsedRow[]): ReportRow[] {
  return PRODUCTS.map((product) => {
    const route = product.route.replace(/\/$/, '')
    return {
      label: product.name,
      value: rows
        .filter((row) => {
          const path = row.dimensions[0] ?? ''
          return path === route || path.startsWith(`${route}/`)
        })
        .reduce((sum, row) => sum + (row.metrics[0] ?? 0), 0),
    }
  }).sort((left, right) => right.value - left.value)
}

/**
 * Reads each row's first dimension against its first metric.
 *
 * @param parsed - A parsed response.
 * @returns One report row per response row.
 */
function byFirst(parsed: ParsedResponse): ReportRow[] {
  return parsed.rows.map((row) => ({ label: row.dimensions[0] ?? '', value: row.metrics[0] ?? 0 }))
}

/**
 * Builds the report by asking the property for every section.
 *
 * @param propertyId - The numeric GA4 property id.
 * @param options - The operator's options.
 * @param runReport - Sends one request to the property; injected so tests need no network or credential.
 * @returns Every section, each read or marked unavailable with its reason.
 */
export async function buildAnalyticsReport(propertyId: string, options: ReportOptions, runReport: RunReport): Promise<AnalyticsReport> {
  const requests = reportRequests(options)
  const caveats = createSet<string>()
  const ask = async (request: RunReportRequest): Promise<ParsedAnswer | RefusedRequest> => {
    const answer = await runReport(request)
    if (!answer.ok) {
      return answer
    }
    const parsed = parseRunReport(answer.body)
    parsed.caveats.forEach((caveat) => caveats.add(caveat))
    return { ok: true, parsed }
  }
  const section = async (
    request: RunReportRequest,
    toRows: (parsed: ParsedResponse) => ReportRow[],
    needsDimension?: string
  ): Promise<ReportSection> => {
    const answer = await ask(request)
    return answer.ok ? { available: true, rows: toRows(answer.parsed) } : { available: false, reason: failure(answer, needsDimension) }
  }

  const totalsAnswer = await ask(requests.totals)
  const totals: AnalyticsReport['totals'] = totalsAnswer.ok
    ? {
        available: true,
        value: {
          sessions: totalsAnswer.parsed.rows[0]?.metrics[0] ?? 0,
          activeUsers: totalsAnswer.parsed.rows[0]?.metrics[1] ?? 0,
          pageViews: totalsAnswer.parsed.rows[0]?.metrics[2] ?? 0,
        },
      }
    : { available: false, reason: failure(totalsAnswer, undefined) }

  return {
    propertyId,
    range: options.range.label,
    totals,
    products: await section(requests.products, (parsed) => productInterest(parsed.rows)),
    pages: await section(requests.pages, byFirst),
    sources: await section(requests.sources, (parsed) =>
      parsed.rows.map((row) => ({ label: `${row.dimensions[0] ?? ''} / ${row.dimensions[1] ?? ''}`, value: row.metrics[0] ?? 0 }))
    ),
    campaigns: await section(requests.campaigns, (parsed) =>
      parsed.rows.map((row) => ({
        label: `${row.dimensions[0] ?? ''} · ${row.dimensions[1] ?? ''} / ${row.dimensions[2] ?? ''}`,
        value: row.metrics[0] ?? 0,
      }))
    ),
    events: await section(requests.events, byFirst),
    demos: await section(requests.demos, byFirst, 'demo_slug'),
    productCtas: await section(
      requests.productCtas,
      (parsed) =>
        parsed.rows.map((row) => ({ label: `${row.dimensions[0] ?? ''} → ${row.dimensions[1] ?? ''}`, value: row.metrics[0] ?? 0 })),
      'product, destination'
    ),
    packages: await section(requests.packages, byFirst, 'package_name'),
    caveats: [...caveats],
  }
}
