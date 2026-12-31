/**
 * Sends a visitor's rating, report or deletion to the feedback service under contract version 1, and reads its answer into what the page says.
 *
 * @module lib/feedback/feedback-client
 */

import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { logger } from '@hyperfrontend/logging'
import { FEEDBACK_ORIGIN } from '../site'

/**
 * The longest text a report may carry, in characters. The service declares
 * it as `LONGEST_TEXT` in `apps/feedback/src/contract/submissions.ts`; the
 * contract spec holds this copy to that declaration.
 */
export const LONGEST_REPORT_TEXT = 4000

/** One to five stars. */
export type Stars = 1 | 2 | 3 | 4 | 5

/** How useful one page was. */
export interface UsefulnessRating {
  /** The question a page's rating answers */
  question: 'usefulness'
  /** The page rated */
  surface: string
  /** How many stars it was given */
  stars: Stars
}

/** How the visitor finds the website as a whole, apart from any page. */
export interface SatisfactionRating {
  /** The question the website's rating answers */
  question: 'satisfaction'
  /** How many stars it was given */
  stars: Stars
}

/** What a rating answers: how useful one page was, or how the visitor finds the website as a whole. Never one score. */
export type RatingInput = UsefulnessRating | SatisfactionRating

/** What a report is. */
export type ReportKind = 'problem' | 'suggestion'

/** A report as the visitor wrote it. */
export interface ReportInput {
  /** A problem or a suggestion */
  kind: ReportKind
  /** The page it is about, or `null` for the website as a whole */
  surface: string | null
  /** What the visitor wrote */
  text: string
  /** The address the visitor typed to be answered at; blank or absent when they want no reply */
  contact?: string
}

/** The service's three routes, each a kind of submission. */
export type FeedbackRoute = 'ratings' | 'reports' | 'deletions'

/** An outcome that carries nothing beyond what it is. */
export interface PlainOutcome {
  /**
   * `sent` for a rating taken, `deleted` for a report deleted, `unknown-code` for a deletion code no report has, `full` for a service
   * holding all it may, `failed` for anything else, a network failure included
   */
  status: 'sent' | 'deleted' | 'unknown-code' | 'full' | 'failed'
}

/** A report the service took. */
export interface ReportedOutcome {
  /** What became of it */
  status: 'reported'
  /** The code that deletes it, shown to the visitor once, or `null` when the answer carried none */
  deletionCode: string | null
}

/** A submission whose content the service refused. */
export interface RefusedOutcome {
  /** What became of it */
  status: 'refused'
  /** The member at fault, or `null` for the whole body */
  member: string | null
}

/** A submission refused because too many came from the visitor's network or from everyone. */
export interface BusyOutcome {
  /** What became of it */
  status: 'busy'
  /** How long the service asked to wait, or `null` when it said nothing usable */
  retryAfterSeconds: number | null
}

/** What became of a submission, in the terms the page answers the visitor in. */
export type FeedbackOutcome = PlainOutcome | ReportedOutcome | RefusedOutcome | BusyOutcome

/** An answer as the client reads it, apart from how it arrived. */
export interface FeedbackAnswer {
  /** The HTTP status */
  status: number
  /** The `Retry-After` header, or `null` */
  retryAfter: string | null
  /** The parsed JSON body, or `null` for none or one that is not JSON */
  body: unknown
}

/** The fetch the client sends with; the browser's own unless a test hands another. */
export type Fetcher = (input: string, init: RequestInit) => Promise<Response>

/**
 * The body of a rating. A page's usefulness names the page; the website's
 * satisfaction names none, which the service requires.
 *
 * @param rating - A page's usefulness or the website's satisfaction, with its stars
 * @returns The body, schema 1
 *
 * @example
 * ```typescript
 * ratingBody({ question: 'usefulness', surface: '/docs/libraries/server', stars: 4 })
 * // { schema: 1, question: 'usefulness', surface: '/docs/libraries/server', stars: 4 }
 * ```
 */
export function ratingBody(rating: RatingInput): Record<string, unknown> {
  return rating.question === 'usefulness'
    ? { schema: 1, question: 'usefulness', surface: rating.surface, stars: rating.stars }
    : { schema: 1, question: 'satisfaction', stars: rating.stars }
}

/**
 * The body of a report. A report about the whole website leaves the surface
 * out, and a blank address is left out rather than sent empty, which the
 * service refuses.
 *
 * @param report - The report as written
 * @returns The body, schema 1
 *
 * @example
 * ```typescript
 * reportBody({ kind: 'suggestion', surface: null, text: 'A dark logo would help.', contact: '  ' })
 * // { schema: 1, kind: 'suggestion', text: 'A dark logo would help.' }
 * ```
 */
export function reportBody(report: ReportInput): Record<string, unknown> {
  const contact = report.contact?.trim() ?? ''
  return {
    schema: 1,
    kind: report.kind,
    ...(report.surface === null ? {} : { surface: report.surface }),
    text: report.text,
    ...(contact === '' ? {} : { contact }),
  }
}

/**
 * The body of a deletion: the code a report was answered with, trimmed of
 * the space a paste picks up.
 *
 * @param code - The deletion code as typed or pasted
 * @returns The body, schema 1
 */
export function deletionBody(code: string): Record<string, unknown> {
  return { schema: 1, code: code.trim() }
}

/**
 * Seconds to wait, from a `Retry-After` header given in seconds.
 *
 * @param header - The header's value
 * @returns The seconds, or `null` when the header is missing or not a count of seconds
 */
function retrySeconds(header: string | null): number | null {
  return header !== null && /^\d{1,9}$/.test(header.trim()) ? parseInt(header.trim(), 10) : null
}

/**
 * A string member of a JSON answer.
 *
 * @param body - The parsed body
 * @param member - The member's name
 * @returns Its value when it is a string, otherwise `null`
 */
function stringMember(body: unknown, member: string): string | null {
  const value = typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[member] : undefined
  return typeof value === 'string' ? value : null
}

/**
 * Reads the service's answer to a submission into what the page tells the
 * visitor. Anything the contract does not name, a gateway's error page
 * included, is a failure to send: the page keeps what was written and offers
 * the issue form instead. A refusal of the content is logged by its code and
 * member alone, never by what the visitor wrote.
 *
 * @param route - The route the submission went to
 * @param answer - Its status, `Retry-After` and parsed body
 * @returns The outcome
 *
 * @example
 * ```typescript
 * readAnswer('reports', { status: 201, retryAfter: null, body: { schema: 1, reference: 'fb-a', deletionCode: 'fb-a-b' } })
 * // { status: 'reported', deletionCode: 'fb-a-b' }
 * readAnswer('ratings', { status: 429, retryAfter: '120', body: null })
 * // { status: 'busy', retryAfterSeconds: 120 }
 * ```
 */
export function readAnswer(route: FeedbackRoute, answer: FeedbackAnswer): FeedbackOutcome {
  const { status, body } = answer
  if (status === 201 && route === 'ratings') return { status: 'sent' }
  if (status === 201 && route === 'reports') return { status: 'reported', deletionCode: stringMember(body, 'deletionCode') }
  if (status === 204 && route === 'deletions') return { status: 'deleted' }
  if (status === 404 && route === 'deletions' && stringMember(body, 'code') === 'report-unknown') return { status: 'unknown-code' }
  if (status === 429) return { status: 'busy', retryAfterSeconds: retrySeconds(answer.retryAfter) }
  if (status === 507) return { status: 'full' }
  if (status === 400) {
    const member = stringMember(body, 'member')
    logger.warn(
      `The feedback service refused a submission to ${route}: ${stringMember(body, 'code') ?? 'not JSON'} at ${member ?? 'the body'}`
    )
    return { status: 'refused', member }
  }
  return { status: 'failed' }
}

/**
 * Posts one submission and reads the answer. It sends JSON with no
 * credentials and no referrer, so the service learns nothing of the visitor
 * beyond the body itself, and it never retries on its own: whether to send
 * again is the visitor's choice.
 *
 * @param route - Which of the service's routes to post to
 * @param body - The submission, already in its schema-1 shape
 * @param origin - The service's origin
 * @param fetcher - The fetch to send with
 * @returns The outcome; a network failure is `failed`
 */
async function submit(route: FeedbackRoute, body: Record<string, unknown>, origin: string, fetcher: Fetcher): Promise<FeedbackOutcome> {
  try {
    const response = await fetcher(`${origin}/v1/${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: stringify(body),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    })
    const parsed: unknown = await response.json().catch(() => null)
    return readAnswer(route, { status: response.status, retryAfter: response.headers.get('Retry-After'), body: parsed })
  } catch {
    return { status: 'failed' }
  }
}

/**
 * Sends a rating.
 *
 * @param rating - A page's usefulness or the website's satisfaction, with its stars
 * @param origin - The service's origin; the site's own by default
 * @param fetcher - The fetch to send with; the browser's by default
 * @returns The outcome: `sent`, or why not
 */
export function sendRating(rating: RatingInput, origin: string = FEEDBACK_ORIGIN, fetcher: Fetcher = fetch): Promise<FeedbackOutcome> {
  return submit('ratings', ratingBody(rating), origin, fetcher)
}

/**
 * Sends a report.
 *
 * @param report - The report as the visitor wrote it
 * @param origin - The service's origin; the site's own by default
 * @param fetcher - The fetch to send with; the browser's by default
 * @returns The outcome: `reported` with its deletion code, or why not
 */
export function sendReport(report: ReportInput, origin: string = FEEDBACK_ORIGIN, fetcher: Fetcher = fetch): Promise<FeedbackOutcome> {
  return submit('reports', reportBody(report), origin, fetcher)
}

/**
 * Asks for a report to be deleted.
 *
 * @param code - The deletion code the report was answered with
 * @param origin - The service's origin; the site's own by default
 * @param fetcher - The fetch to send with; the browser's by default
 * @returns The outcome: `deleted`, `unknown-code`, or why not
 */
export function sendDeletion(code: string, origin: string = FEEDBACK_ORIGIN, fetcher: Fetcher = fetch): Promise<FeedbackOutcome> {
  return submit('deletions', deletionBody(code), origin, fetcher)
}
