/**
 * What the page tells a visitor when a rating, report or deletion did not go through, one sentence per outcome.
 *
 * @module lib/feedback/feedback-messages
 */

import type { FeedbackOutcome, FeedbackRoute } from './feedback-client'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { SUPPORT_EMAIL } from '../site'

/**
 * When to try again, from the seconds a `Retry-After` gave.
 *
 * @param seconds - The seconds, or `null` when the service gave none
 * @returns The phrase, read after "Try again"
 *
 * @example
 * ```typescript
 * retryPhrase(null)  // 'later'
 * retryPhrase(30)    // 'in a minute'
 * retryPhrase(1500)  // 'in about 25 minutes'
 * retryPhrase(7200)  // 'in about 2 hours'
 * ```
 */
export function retryPhrase(seconds: number | null): string {
  if (seconds === null) return 'later'
  if (seconds < 90) return 'in a minute'
  if (seconds < 5400) return `in about ${round(seconds / 60)} minutes`
  return `in about ${round(seconds / 3600)} hours`
}

/** What could not be sent, as each route's failure names it. */
const FAILED: Record<FeedbackRoute, string> = {
  ratings: 'Your rating could not be sent. Try again in a moment.',
  reports: 'Your report could not be sent. What you wrote is still here: try again, or open it as a GitHub issue instead.',
  deletions: `The request could not be sent. Try again later, or email ${SUPPORT_EMAIL}.`,
}

/** What a refusal of one member asks the visitor to correct. */
const MEMBER_FIXES: Readonly<Record<string, string>> = {
  text: 'Write a few words before sending.',
  contact: 'Check the email address, or untick “I’d like a reply”.',
  code: 'That is not a whole deletion code. Paste all of it: it starts with fb- and has three parts.',
}

/**
 * The sentence a visitor reads when a submission did not go through. A
 * refusal the visitor can correct, such as an address they mistyped, says
 * what to correct; any other refusal is the site's fault, and reads as a
 * failure to send.
 *
 * @param route - What was submitted
 * @param outcome - What became of it
 * @returns The sentence, or `null` for an outcome that went through
 *
 * @example
 * ```typescript
 * failureMessage('ratings', { status: 'busy', retryAfterSeconds: 600 })
 * // 'Too many were sent from your network just now. Try again in about 10 minutes.'
 * failureMessage('reports', { status: 'refused', member: 'contact' })
 * // 'Check the email address, or untick “I’d like a reply”.'
 * ```
 */
export function failureMessage(route: FeedbackRoute, outcome: FeedbackOutcome): string | null {
  switch (outcome.status) {
    case 'busy':
      return `Too many were sent from your network just now. Try again ${retryPhrase(outcome.retryAfterSeconds)}.`
    case 'full':
      return 'Feedback is paused for now, so this was not sent. Thank you for trying.'
    case 'unknown-code':
      return 'No report has that code. It may already be deleted, or past the time reports are kept.'
    case 'refused':
      return (outcome.member !== null && route !== 'ratings' ? MEMBER_FIXES[outcome.member] : undefined) ?? FAILED[route]
    case 'failed':
      return FAILED[route]
    default:
      return null
  }
}
