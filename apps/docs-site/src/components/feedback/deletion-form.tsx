'use client'

import type { FeedbackOutcome } from '@/lib/feedback/feedback-client'
import type { FormEvent } from 'react'
import { sendDeletion } from '@/lib/feedback/feedback-client'
import { failureMessage } from '@/lib/feedback/feedback-messages'
import { useId, useState } from 'react'

/**
 * Deletes a report by the code it was answered with.
 *
 * The code is all it takes: no account, name or address. A wrong code and a
 * report already gone get the same answer, because the service cannot tell
 * them apart and says nothing about which reports exist.
 * @returns The form.
 */
export function DeletionForm() {
  const fieldId = useId()
  const [code, setCode] = useState('')
  const [sending, setSending] = useState(false)
  const [outcome, setOutcome] = useState<FeedbackOutcome | null>(null)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSending(true)
    setOutcome(await sendDeletion(code))
    setSending(false)
  }

  if (outcome?.status === 'deleted') {
    return (
      <p role="status" className="mt-6 rounded-lg bg-green-50 px-4 py-3 text-green-800 dark:bg-green-950/40 dark:text-green-200">
        The report is deleted. Nothing of it is kept, and there is no backup to restore it from.
      </p>
    )
  }

  const failure = outcome === null ? null : failureMessage('deletions', outcome)
  return (
    <form onSubmit={submit} className="mt-6 flex flex-col gap-3">
      <label htmlFor={fieldId} className="font-medium text-slate-900 dark:text-white">
        Deletion code
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          id={fieldId}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder="fb-…"
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-primary-500 focus:outline-hidden focus:ring-2 focus:ring-primary-500/30 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100"
        />
        <button
          type="submit"
          disabled={sending || code.trim() === ''}
          className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-500 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-primary-500 dark:hover:bg-primary-400"
        >
          {sending ? 'Deleting…' : 'Delete the report'}
        </button>
      </div>
      <p role="status" aria-live="polite" className="empty:hidden">
        {failure ? (
          <span className="block rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            {failure}
          </span>
        ) : null}
      </p>
    </form>
  )
}
