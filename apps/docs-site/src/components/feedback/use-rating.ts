'use client'

import type { FeedbackOutcome, RatingInput, Stars } from '@/lib/feedback/feedback-client'
import { sendRating } from '@/lib/feedback/feedback-client'
import { failureMessage } from '@/lib/feedback/feedback-messages'
import { useState } from 'react'

/** A rating control's state and its one action. */
export interface RatingState {
  /** Whether a rating is on its way */
  sending: boolean
  /** Whether the service took a rating */
  sent: boolean
  /** What to tell the visitor about a rating that did not go through, or `null` */
  failure: string | null
  /** Sends the stars the visitor chose */
  rate: (stars: Stars) => Promise<void>
}

/**
 * Holds one rating control's state: whether its rating is on its way, went
 * through, or failed, and why.
 *
 * "Rated" lives here and nowhere else: no cookie, no storage key and no
 * visitor id remember it, so it lasts as long as the control does. A failed
 * rating leaves the stars in place to try again; nothing retries on its own.
 * @param rating - Builds the rating from the chosen stars
 * @returns The state and the action that sends a rating.
 */
export function useRating(rating: (stars: Stars) => RatingInput): RatingState {
  const [sending, setSending] = useState(false)
  const [outcome, setOutcome] = useState<FeedbackOutcome | null>(null)

  const rate = async (stars: Stars) => {
    setSending(true)
    setOutcome(await sendRating(rating(stars)))
    setSending(false)
  }

  return {
    sending,
    sent: outcome?.status === 'sent',
    failure: outcome === null ? null : failureMessage('ratings', outcome),
    rate,
  }
}
