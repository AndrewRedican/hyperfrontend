'use client'

import type { FeedbackOutcome, ReportKind } from '@/lib/feedback/feedback-client'
import type { FormEvent } from 'react'
import { buildReportUrl } from '@/components/report-a-problem'
import { LONGEST_REPORT_TEXT, sendReport } from '@/lib/feedback/feedback-client'
import { failureMessage } from '@/lib/feedback/feedback-messages'
import { FEEDBACK_PRIVACY_HREF } from '@/lib/feedback/feedback-routes'
import Link from 'next/link'
import { useEffect, useId, useRef, useState } from 'react'
import { DeletionCode } from './deletion-code'

/** How many characters are left before the count of them is shown. */
const COUNT_FROM = 500

/** The question over the text box, by kind of report. */
const TEXT_LABELS: Record<ReportKind, string> = {
  problem: 'What is wrong?',
  suggestion: 'What would make it better?',
}

/** Props for {@link ReportDialog}. */
export interface ReportDialogProps {
  /** The page the report is about, or `null` for the website as a whole */
  surface: string | null
  /** The kind the form opens on */
  initialKind: ReportKind
  /** Whether the dialog is showing */
  open: boolean
  /** Called when the visitor closes it, by a button or Escape */
  onClose: () => void
}

/** Shared chrome for the dialog's text fields. */
const FIELD =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary-500 focus:outline-hidden focus:ring-2 focus:ring-primary-500/30 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100'

/** Shared chrome for the dialog's secondary buttons. */
const QUIET_BUTTON =
  'rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'

/**
 * The report form, in a native modal dialog: a problem or a suggestion, what
 * the visitor wants to say, and an address only if they ask for a reply.
 *
 * Nothing here shows until the visitor chooses to report, and nothing asks
 * for who they are: there is no name field, and the address sits behind an
 * unticked, optional "I'd like a reply". The form says what is sent before it
 * is sent. A native dialog holds focus, closes on Escape, and returns focus
 * to the control that opened it. Closing keeps the draft, so reopening finds
 * the words where they were; a report that went through clears it.
 *
 * When the service cannot take the report, the text stays, and the GitHub
 * issue form is offered with it carried over.
 * @param props - See {@link ReportDialogProps}.
 * @param props.surface - The page the report is about
 * @param props.initialKind - The kind the form opens on
 * @param props.open - Whether the dialog is showing
 * @param props.onClose - Called when the visitor closes it
 * @returns The dialog.
 */
export function ReportDialog({ surface, initialKind, open, onClose }: ReportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [kind, setKind] = useState<ReportKind>(initialKind)
  const [text, setText] = useState('')
  const [wantsReply, setWantsReply] = useState(false)
  const [contact, setContact] = useState('')
  const [sending, setSending] = useState(false)
  const [outcome, setOutcome] = useState<FeedbackOutcome | null>(null)
  const ids = { title: useId(), text: useId(), contact: useId(), status: useId() }

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  const close = () => {
    // why: a report that went through is done with; the next one starts blank, with its code gone from the screen
    if (outcome?.status === 'reported') {
      setText('')
      setWantsReply(false)
      setContact('')
      setOutcome(null)
    }
    onClose()
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSending(true)
    setOutcome(await sendReport({ kind, surface, text, contact: wantsReply ? contact : '' }))
    setSending(false)
  }

  const about = surface === null ? 'this website' : 'this page'
  const failure = outcome === null ? null : failureMessage('reports', outcome)
  const left = LONGEST_REPORT_TEXT - text.length

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={ids.title}
      onClose={close}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-0 text-slate-700 shadow-2xl backdrop:bg-slate-950/50 backdrop:backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
    >
      <div className="p-5 sm:p-6">
        <h2 id={ids.title} className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          Feedback on {about}
        </h2>

        {outcome?.status === 'reported' ? (
          <div role="status" className="mt-3 text-sm">
            <p>Thank you. Your report is in. Only the site&apos;s maintainer reads it.</p>
            <DeletionCode code={outcome.deletionCode} />
            <div className="mt-5 flex justify-end">
              <button type="button" onClick={close} className={QUIET_BUTTON}>
                Close
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="mt-4 flex flex-col gap-4 text-sm">
            <fieldset>
              <legend className="font-medium text-slate-900 dark:text-white">Is it a problem or a suggestion?</legend>
              <div className="mt-2 flex gap-2">
                {(['problem', 'suggestion'] as const).map((option) => (
                  <label
                    key={option}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 has-checked:border-primary-500 has-checked:bg-primary-50 has-checked:text-primary-700 dark:border-slate-600 dark:has-checked:border-primary-400 dark:has-checked:bg-primary-950/40 dark:has-checked:text-primary-300"
                  >
                    <input
                      type="radio"
                      name="kind"
                      value={option}
                      checked={kind === option}
                      onChange={() => setKind(option)}
                      className="accent-primary-600"
                    />
                    {option === 'problem' ? 'A problem' : 'A suggestion'}
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <label htmlFor={ids.text} className="font-medium text-slate-900 dark:text-white">
                {TEXT_LABELS[kind]}
              </label>
              <textarea
                id={ids.text}
                value={text}
                onChange={(event) => setText(event.target.value)}
                maxLength={LONGEST_REPORT_TEXT}
                required
                rows={5}
                className={`${FIELD} resize-y`}
              />
              {left <= COUNT_FROM ? <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{left} characters left</p> : null}
            </div>

            <div>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={wantsReply}
                  onChange={(event) => setWantsReply(event.target.checked)}
                  className="h-4 w-4 accent-primary-600"
                />
                I&apos;d like a reply <span className="text-slate-500 dark:text-slate-400">(optional)</span>
              </label>
              {wantsReply ? (
                <div className="mt-3 pl-6">
                  <label htmlFor={ids.contact} className="font-medium text-slate-900 dark:text-white">
                    Email address to reply to
                  </label>
                  <input
                    id={ids.contact}
                    type="email"
                    autoComplete="email"
                    value={contact}
                    onChange={(event) => setContact(event.target.value)}
                    className={FIELD}
                  />
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Used only to reply, and deleted before the report is.</p>
                </div>
              ) : null}
            </div>

            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Sent: what you write, its kind,{' '}
              {surface === null ? 'and nothing about which page you were on' : <>and this page&apos;s address ({surface})</>}
              {wantsReply ? ', with the address you give' : ''}. No account, cookie or identifier, and your network address is not kept.{' '}
              <Link href={FEEDBACK_PRIVACY_HREF} className="font-medium text-primary-600 hover:underline dark:text-primary-400">
                Privacy
              </Link>
            </p>

            <div id={ids.status} role="status" aria-live="polite" className="empty:hidden">
              {failure ? (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">{failure}</p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <a
                href={buildReportUrl({ subject: surface ?? 'the website', route: surface ?? '/', description: text })}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-slate-500 underline-offset-2 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-slate-100"
              >
                Open a GitHub issue instead ↗
              </a>
              <div className="flex gap-2">
                <button type="button" onClick={close} className={QUIET_BUTTON}>
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sending || text.trim() === '' || (wantsReply && contact.trim() === '')}
                  className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-500 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-primary-500 dark:hover:bg-primary-400"
                >
                  {sending ? 'Sending…' : 'Send'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </dialog>
  )
}
