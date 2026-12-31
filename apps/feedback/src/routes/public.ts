import type { Route, ServiceResponse, Step } from '@hyperfrontend/server'
import type { Refusal } from '../contract/submissions'
import type { FeedbackSettings } from '../settings'
import type { Records } from '../state/records'
import { chain, guard, jsonResponse, route } from '@hyperfrontend/server'
import { createDeletionKey, deletionCode, holdsKey } from '../contract/deletion'
import { DELETION_BYTES, isRefusal, RATING_BYTES, readDeletion, readRating, readReport, REPORT_BYTES } from '../contract/submissions'

/** The counts a submission is held to, each a rate limit's step. */
export interface SubmissionLimits {
  /** Every submission of one address. */
  readonly perAddress: Step
  /** The reports of one address. */
  readonly reportsPerAddress: Step
  /** Every submission of everyone. */
  readonly overall: Step
}

/** What the public routes work with. */
export interface PublicRouteOptions {
  /** The records. */
  readonly records: Records
  /** The settings: the sections a surface may name and the capacity. */
  readonly settings: FeedbackSettings
  /** The counts. */
  readonly limits: SubmissionLimits
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
  /** The source of random bytes a deletion key takes; the system's when omitted. */
  readonly random?: (size: number) => Uint8Array
}

/** The refusal of a state of the service rather than of a member: its capacity held, or no report under a deletion code. */
interface StateRefusal {
  /** `feedback-full` for a service at its capacity of a kind of record, `report-unknown` for a code that deletes nothing. */
  readonly code: 'feedback-full' | 'report-unknown'
  /** Always `null`: no member is at fault. */
  readonly member: null
}

// note: Every answer to a submission is the visitor's own and is never kept by a cache.
const UNCACHED = { 'Cache-Control': 'no-store' }

/**
 * Answers a refused submission with its code and member, so a client can tell its own mistake from the service's state.
 *
 * @param status - 400 for a visitor's mistake, 404 for a code that deletes nothing, 507 for a service at its capacity.
 * @param refusal - The code and the member.
 * @returns The answer.
 */
function refused(status: number, refusal: Refusal | StateRefusal): ServiceResponse {
  return jsonResponse(status, { schema: 1, code: refusal.code, member: refusal.member }, UNCACHED)
}

/**
 * The routes a visitor's browser submits to, through the gateway: a rating, a report, and the deletion of a report. None needs an account, a
 * cookie, consent to analytics or anything that says who the visitor is, and none keeps it: the client's address is counted by the limits
 * in the process's memory and is never written with a record. A report is answered with a deletion code, its reference and a secret of
 * which only the digest is kept, so the visitor who holds the code, and nobody else, can delete the report later. A submission is held to its address's counts first, so a client past its own allowance never spends
 * everyone's, and refused with 507 `feedback-full` once the service holds its capacity of that kind, so a flood never pushes out what
 * was sent before it. No route here reads anything back: what was sent is read by the operator alone.
 *
 * @param options - The records, the settings, the counts, the clock and the source of random bytes.
 * @returns The routes, by name.
 */
export function publicRoutes(options: PublicRouteOptions): Readonly<Record<string, Route>> {
  const { records, settings, limits, now, random } = options
  return {
    rate: route(
      'POST',
      '/v1/ratings',
      guard(chain(limits.perAddress, limits.overall), async (request, context) => {
        const rating = readRating(await request.body.json(RATING_BYTES), settings.surfaces)
        if (isRefusal(rating)) return refused(400, rating)
        if (records.held.ratings >= settings.capacity.ratings) return refused(507, { code: 'feedback-full', member: null })
        await records.addRating(rating, now())
        context.annotate('question', rating.question)
        return jsonResponse(201, { schema: 1 }, UNCACHED)
      })
    ),
    report: route(
      'POST',
      '/v1/reports',
      guard(chain(limits.perAddress, limits.reportsPerAddress, limits.overall), async (request, context) => {
        const report = readReport(await request.body.json(REPORT_BYTES), settings.surfaces)
        if (isRefusal(report)) return refused(400, report)
        if (records.held.reports >= settings.capacity.reports) return refused(507, { code: 'feedback-full', member: null })
        const key = createDeletionKey(random)
        const { reference } = await records.addReport(report, now(), key.digest)
        context.annotate('kind', report.kind)
        return jsonResponse(201, { schema: 1, reference, deletionCode: deletionCode(reference, key.secret) }, UNCACHED)
      })
    ),
    delete: route(
      'POST',
      '/v1/deletions',
      guard(chain(limits.perAddress, limits.overall), async (request) => {
        const code = readDeletion(await request.body.json(DELETION_BYTES))
        if (isRefusal(code)) return refused(400, code)
        const report = await records.report(code.id)
        // why: a wrong secret is answered as a report that is not there, so a code tells nothing about a report it does not delete
        if (report === null || !holdsKey(code.secret, report.keyDigest)) return refused(404, { code: 'report-unknown', member: null })
        // why: a report removed by another request in between is gone all the same, which is what the visitor asked
        await records.remove(code.id)
        return { status: 204, headers: UNCACHED, body: null }
      })
    ),
  }
}
