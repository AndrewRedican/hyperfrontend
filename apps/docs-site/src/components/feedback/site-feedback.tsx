'use client'

import { FEEDBACK_ORIGIN } from '@/lib/site'
import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { SuggestIcon } from './feedback-icons'
import { ReportDialog } from './report-dialog'
import { StarRating } from './star-rating'
import { useRating } from './use-rating'

/** Props for {@link SiteFeedback}. */
export interface SiteFeedbackProps {
  /** Classes for the row, such as the footer's text size */
  className?: string
}

/**
 * Rates the website as a whole, apart from any one page, and offers a
 * suggestion about it: the site-level half of the site's feedback, for the
 * footer.
 *
 * Its rating answers a different question from a page's and the service
 * tallies the two apart, so the wording names the website, never the page.
 * In a build with feedback switched off it renders nothing.
 * @param props - See {@link SiteFeedbackProps}.
 * @param props.className - Classes for the row
 * @returns The rating and the suggestion control, or nothing.
 * @example
 * ```tsx
 * <SiteFeedback className="text-sm" />
 * ```
 */
export function SiteFeedback({ className = '' }: SiteFeedbackProps) {
  if (FEEDBACK_ORIGIN === '') return null
  return <WebsiteRating className={className} />
}

/**
 * The website's rating and suggestion control.
 * @param props - See {@link SiteFeedbackProps}.
 * @param props.className - Classes for the row
 * @returns The control.
 */
function WebsiteRating({ className }: Required<SiteFeedbackProps>) {
  const questionId = useId()
  const { sending, sent, failure, rate } = useRating((stars) => ({ question: 'satisfaction', stars }))
  const [suggesting, setSuggesting] = useState(false)
  const [opened, setOpened] = useState(false)

  return (
    // why: every part keeps the stars' 2rem line, so the question, the thanks and the suggestion sit level with the stars while the scale's words hang below them
    <section aria-labelledby={questionId} className={`flex flex-wrap items-start gap-x-4 gap-y-1 ${className}`}>
      <p id={questionId} className="leading-8 text-slate-500 dark:text-slate-400">
        Rate this website as a whole
      </p>
      {sent ? null : <StarRating labelledBy={questionId} subject="this website" low="Poor" high="Excellent" busy={sending} onRate={rate} />}
      <p role="status" aria-live="polite" className="leading-8 empty:hidden">
        {sent ? <span className="text-slate-600 dark:text-slate-300">Thanks for rating the website.</span> : null}
        {failure ? <span className="text-amber-700 dark:text-amber-300">{failure}</span> : null}
      </p>
      <button
        type="button"
        onClick={() => {
          setOpened(true)
          setSuggesting(true)
        }}
        className="inline-flex min-h-8 items-center gap-1.5 rounded-md text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
      >
        <SuggestIcon className="h-4 w-4 shrink-0" />
        Suggest an improvement
      </button>
      {opened
        ? createPortal(
            <ReportDialog surface={null} initialKind="suggestion" open={suggesting} onClose={() => setSuggesting(false)} />,
            document.body
          )
        : null}
    </section>
  )
}
