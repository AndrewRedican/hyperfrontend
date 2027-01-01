'use client'

import type { Stars } from '@/lib/feedback/feedback-client'
import { useId, useState } from 'react'
import { StarIcon } from './feedback-icons'

/** The five ratings, lowest first. */
const STARS: readonly Stars[] = [1, 2, 3, 4, 5]

/** Props for {@link StarRating}. */
export interface StarRatingProps {
  /** The id of the question the stars answer, which names their group */
  labelledBy: string
  /** What is being rated, read into every star's name: "this page" or "this website" */
  subject: string
  /** What one star means, shown under the first star */
  low: string
  /** What five stars mean, shown under the last star */
  high: string
  /** Whether a rating is being sent, which holds the stars still */
  busy: boolean
  /** Called with the stars the visitor chose */
  onRate: (stars: Stars) => void
}

/**
 * Five star buttons that send a rating the moment one is chosen.
 *
 * Buttons rather than a radio group: arrowing through a radio group selects
 * as it moves, and selecting is sending here, so a keyboard visitor would send
 * every rating they passed. Each button names its whole rating, "Rate this
 * page 4 out of 5", so a screen reader never hears a bare number, and pointing
 * at or focusing a star lights the stars up to it, which shows the direction
 * of the scale before anything is sent. The words under the ends say what the
 * scale measures.
 * @param props - See {@link StarRatingProps}.
 * @param props.labelledBy - The id of the question
 * @param props.subject - What is being rated
 * @param props.low - What one star means
 * @param props.high - What five stars mean
 * @param props.busy - Whether a rating is being sent
 * @param props.onRate - Called with the chosen stars
 * @returns The stars.
 */
export function StarRating({ labelledBy, subject, low, high, busy, onRate }: StarRatingProps) {
  const [lit, setLit] = useState(0)
  const scaleId = useId()

  return (
    <div role="group" aria-labelledby={labelledBy} aria-describedby={scaleId} className="inline-flex flex-col">
      <p id={scaleId} className="sr-only">
        1 star is {low.toLowerCase()}, 5 stars is {high.toLowerCase()}.
      </p>
      <div className="-ml-1.5 flex" onMouseLeave={() => setLit(0)}>
        {STARS.map((stars) => (
          <button
            key={stars}
            type="button"
            disabled={busy}
            aria-label={`Rate ${subject} ${stars} out of 5`}
            onClick={() => onRate(stars)}
            onMouseEnter={() => setLit(stars)}
            onFocus={() => setLit(stars)}
            onBlur={() => setLit(0)}
            className="grid h-8 w-8 place-items-center pointer-coarse:h-10 pointer-coarse:w-10 rounded-md text-slate-400 transition-colors hover:text-amber-500 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500 disabled:cursor-wait disabled:opacity-60 dark:text-slate-500 dark:hover:text-amber-400"
          >
            <StarIcon filled={stars <= lit} className={`h-5 w-5 ${stars <= lit ? 'text-amber-500 dark:text-amber-400' : ''}`} />
          </button>
        ))}
      </div>
      <div aria-hidden="true" className="flex justify-between text-[11px] leading-tight text-slate-400 dark:text-slate-500">
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </div>
  )
}
