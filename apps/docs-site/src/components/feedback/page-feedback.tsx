'use client'

import { ACTION_CLASSES } from '@/components/document/action-styles'
import { feedbackSurface } from '@/lib/feedback/feedback-surface'
import { FEEDBACK_ORIGIN } from '@/lib/site'
import { usePathname } from 'next/navigation'
import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { FlagIcon } from './feedback-icons'
import { ReportDialog } from './report-dialog'
import { StarRating } from './star-rating'
import { useRating } from './use-rating'

/** Props for {@link PageFeedback}. */
export interface PageFeedbackProps {
  /** Classes for the control's outer box, such as the rule that sets it apart on a page without a companion; applied only when it draws */
  className?: string
}

/**
 * Asks how useful the current page was, and offers to report a problem with
 * it: the page-level half of the site's feedback, which a document's
 * companion, a demo's page and a product's page each carry.
 *
 * The page it is about is its canonical path, derived from the address, so a
 * surface needs no wiring of its own and names the page exactly as analytics
 * does. On a path the feedback service does not take, or in a build with
 * feedback switched off, it renders nothing. Moving to another page starts
 * afresh: the control is keyed by the page, so a rating never carries over.
 * @param props - See {@link PageFeedbackProps}.
 * @param props.className - Classes for the outer box
 * @returns The rating and the report control, or nothing.
 * @example
 * ```tsx
 * <PageFeedback />
 * <PageFeedback className="mt-8 border-t border-slate-200 pt-6 dark:border-slate-800" />
 * ```
 */
export function PageFeedback({ className = '' }: PageFeedbackProps = {}) {
  const surface = useFeedbackSurface()
  return surface === null ? null : <SurfaceFeedback key={surface} surface={surface} className={className} />
}

/**
 * The surface the current page's feedback names, for a layout that makes room
 * for {@link PageFeedback} only where it will draw.
 * @returns The surface, or `null` where feedback is switched off or the service does not take the page.
 */
export function useFeedbackSurface(): string | null {
  const surface = feedbackSurface(usePathname() ?? '')
  return FEEDBACK_ORIGIN === '' ? null : surface
}

/** Props for {@link SurfaceFeedback}. */
interface SurfaceFeedbackProps {
  /** The page the feedback is about */
  surface: string
  /** Classes for the outer box */
  className: string
}

/**
 * One page's rating and report control.
 * @param props - See {@link SurfaceFeedbackProps}.
 * @param props.surface - The page the feedback is about
 * @param props.className - Classes for the outer box
 * @returns The control.
 */
function SurfaceFeedback({ surface, className }: SurfaceFeedbackProps) {
  const questionId = useId()
  const { sending, sent, failure, rate } = useRating((stars) => ({ question: 'usefulness', surface, stars }))
  const [reporting, setReporting] = useState(false)
  const [opened, setOpened] = useState(false)

  return (
    <section aria-labelledby={questionId} className={`flex flex-col gap-1.5 ${className}`}>
      <p id={questionId} className="px-2 text-sm font-medium text-slate-700 dark:text-slate-200">
        Was this page useful?
      </p>
      {sent ? null : (
        <div className="px-2">
          <StarRating labelledBy={questionId} subject="this page" low="Not useful" high="Very useful" busy={sending} onRate={rate} />
        </div>
      )}
      <p role="status" aria-live="polite" className="px-2 text-xs leading-relaxed empty:hidden">
        {sent ? <span className="text-slate-600 dark:text-slate-300">Thanks for rating this page.</span> : null}
        {failure ? <span className="text-amber-700 dark:text-amber-300">{failure}</span> : null}
      </p>
      <button
        type="button"
        onClick={() => {
          setOpened(true)
          setReporting(true)
        }}
        className={ACTION_CLASSES}
      >
        <FlagIcon className="h-4 w-4" />
        Report a problem
      </button>
      {/* why: the dialog is portalled to the body so the companion's sticky, scrolling column, or the folded panel's hidden state, never clips or hides it */}
      {opened
        ? createPortal(
            <ReportDialog surface={surface} initialKind="problem" open={reporting} onClose={() => setReporting(false)} />,
            document.body
          )
        : null}
    </section>
  )
}
