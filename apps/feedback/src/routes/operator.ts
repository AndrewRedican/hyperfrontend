import type { Route, ServiceRequest, Step } from '@hyperfrontend/server'
import type { Identified } from '@hyperfrontend/server/identity'
import type { ReportKind } from '../contract/submissions'
import type { FeedbackSettings } from '../settings'
import type { ReportDocument, ReviewStatus } from '../state/documents'
import type { Records, Stored } from '../state/records'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { chain, guard, httpError, jsonResponse, route } from '@hyperfrontend/server'
import { requireRole } from '@hyperfrontend/server/identity'
import { idOfReference, referenceOfId, timeOfId } from '../contract/reference'
import { summarize, surfaceTallies } from '../report/summary'
import { isInside, rankSurfaces } from '../report/tally'
import { REVIEW_STATUSES } from '../state/documents'
import { operatorDoor } from './door'
import { afterOf, numberOf, orderOf, surfaceOf, windowOf, wordOf } from './query'

/** What the operator's routes work with. */
export interface OperatorRouteOptions {
  /** The records. */
  readonly records: Records
  /** The settings, for the sections a surface may name. */
  readonly settings: FeedbackSettings
  /** Who is calling: the identity step of every route. */
  readonly callers: Step<object, Identified>
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
}

/** The most records one listing answers: a report's text is at most 4,000 characters, so an answer stays within what a small process holds. */
export const MOST_LISTED = 500

// note: How many records a listing answers when it names no limit.
const USUAL_LISTED = 20

// note: The most bytes of a review's body.
const REVIEW_BYTES = 256

// note: Every answer is the operator's own and is never kept by a cache.
const UNCACHED = { 'Cache-Control': 'no-store' }

// note: The kinds of report a listing may narrow to.
const KINDS: readonly ReportKind[] = ['problem', 'suggestion']

/**
 * Reads the id of the report a path's reference names.
 *
 * @param request - The request, routed.
 * @returns The id the report is kept under.
 * @throws {HttpError} 404 `report-unknown` for text that is no reference.
 */
function idOf(request: ServiceRequest): string {
  const id = idOfReference(request.params['reference'] as string)
  if (id === null) throw httpError(404, 'report-unknown')
  return id
}

/**
 * Writes a record for the operator: under its reference rather than the id it is kept under, and without the digest of a report's
 * deletion key, which is the visitor's and nothing the operator reads.
 *
 * @param record - The record as it is kept.
 * @returns Its members and its reference.
 */
function withReference<Value extends object>(record: Stored<Value>): Readonly<Record<string, unknown>> {
  const { id, ...kept } = record
  return { reference: referenceOfId(id), ...fromEntries(entries(kept).filter(([member]) => member !== 'keyDigest')) }
}

/**
 * Writes a report as a listing shows it: whether it carries a contact address, and never the address.
 *
 * @param report - The report as it is kept.
 * @returns Its members, its reference, and `hasContact` in place of `contact`.
 */
function listed(report: Stored<ReportDocument>): Readonly<Record<string, unknown>> {
  const { contact, ...rest } = report
  return { ...withReference(rest), hasContact: contact !== null }
}

/**
 * Reads the status a review sets.
 *
 * @param body - The body, parsed as JSON.
 * @returns The status the report is to stand at.
 * @throws {HttpError} 400 `review-invalid` for a body that is not `{ "schema": 1, "status": ... }` with a status a report may stand at.
 */
function statusOf(body: unknown): ReviewStatus {
  const review = body as Readonly<Record<string, unknown>> | null
  if (review?.['schema'] !== 1 || !REVIEW_STATUSES.includes(review['status'] as ReviewStatus)) throw httpError(400, 'review-invalid')
  return review['status'] as ReviewStatus
}

/**
 * The operator's routes, answered on the machine itself alone and only to the operator's key: what a window of feedback comes to, each
 * surface's tally, the reports newest first, one report whole, its review status, its deletion, and a page of an export.
 * Nothing here is reachable through the gateway, which the door refuses whatever key the request carries.
 *
 * @param options - The records, the settings, the identity step and the clock.
 * @returns The routes, by name.
 */
export function operatorRoutes(options: OperatorRouteOptions): Readonly<Record<string, Route>> {
  const { records, settings, now } = options
  const operator = chain(operatorDoor, options.callers, requireRole('feedback:operate'))
  const sections = settings.surfaces
  const answer = (value: Readonly<Record<string, unknown>>, status = 200): ReturnType<typeof jsonResponse> =>
    jsonResponse(status, { schema: 1, ...value }, UNCACHED)
  return {
    summary: route(
      'GET',
      '/v1/operator/summary',
      guard(operator, async (request) => {
        const least = numberOf(request, 'least', 3, 1, 100000)
        return answer({ ...(await summarize(records, windowOf(request, now()), surfaceOf(request, sections), least)) })
      })
    ),
    surfaces: route(
      'GET',
      '/v1/operator/surfaces',
      guard(operator, async (request) => {
        const window = windowOf(request, now())
        const order = orderOf(request)
        const least = numberOf(request, 'least', 1, 1, 100000)
        const limit = numberOf(request, 'limit', USUAL_LISTED, 1, MOST_LISTED)
        const ranked = rankSurfaces(await surfaceTallies(records, window, surfaceOf(request, sections)), order, least)
        return answer({ window, order, least, ranked: ranked.length, surfaces: ranked.slice(0, limit) })
      })
    ),
    reports: route(
      'GET',
      '/v1/operator/reports',
      guard(operator, async (request) => {
        const window = windowOf(request, now())
        const surface = surfaceOf(request, sections)
        const status = wordOf<ReviewStatus>(request, 'status', REVIEW_STATUSES)
        const kind = wordOf<ReportKind>(request, 'kind', KINDS)
        const limit = numberOf(request, 'limit', USUAL_LISTED, 1, MOST_LISTED)
        const matched: Stored<ReportDocument>[] = []
        let count = 0
        await records.eachReport(window, (report) => {
          if ((status ?? report.status) !== report.status || (kind ?? report.kind) !== report.kind || !isInside(report.surface, surface))
            return
          count += 1
          // how: the store lists oldest first, so the newest are what is left once the window is walked
          matched.push(report)
          if (matched.length > limit) matched.shift()
        })
        return answer({ window, count, reports: matched.reverse().map(listed) })
      })
    ),
    show: route(
      'GET',
      '/v1/operator/reports/:reference',
      guard(operator, async (request) => {
        const report = await records.report(idOf(request))
        if (report === null) throw httpError(404, 'report-unknown')
        return answer({ report: withReference(report) })
      })
    ),
    review: route(
      'PUT',
      '/v1/operator/reports/:reference/status',
      guard(operator, async (request) => {
        const id = idOf(request)
        const report = await records.review(id, statusOf(await request.body.json(REVIEW_BYTES)), now())
        if (report === null) throw httpError(404, 'report-unknown')
        return answer({ report: withReference(report) })
      })
    ),
    remove: route(
      'DELETE',
      '/v1/operator/reports/:reference',
      guard(operator, async (request) => {
        if (!(await records.remove(idOf(request)))) throw httpError(404, 'report-unknown')
        return { status: 204, headers: UNCACHED, body: null }
      })
    ),
    export: route(
      'GET',
      '/v1/operator/export',
      guard(operator, async (request) => {
        const kind = wordOf(request, 'kind', ['ratings', 'reports']) ?? 'ratings'
        const window = windowOf(request, now())
        const after = afterOf(request)
        const limit = numberOf(request, 'limit', MOST_LISTED, 1, MOST_LISTED)
        const page: Stored<object>[] = []
        let more = false
        const visit = (record: Stored<object>): boolean => {
          if (after !== null && record.id <= after) return true
          more = page.length === limit
          if (!more) page.push(record)
          return !more
        }
        // how: an id begins with its time, so the page after an id starts at that time, and the records of the same millisecond up to the id are passed over
        const from = { since: after === null ? window.since : max(window.since, timeOfId(after)), until: window.until }
        await (kind === 'ratings' ? records.eachRating(from, visit) : records.eachReport(from, visit))
        // how: a page cut short holds its limit of records, at least one, and the next page continues after its last
        return answer({
          kind,
          window,
          records: page.map(withReference),
          ...(more ? { after: (page[page.length - 1] as Stored<object>).id } : {}),
        })
      })
    ),
  }
}
