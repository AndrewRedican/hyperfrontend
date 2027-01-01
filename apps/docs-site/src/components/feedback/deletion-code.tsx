'use client'

import { FEEDBACK_DELETION_ROUTE } from '@/lib/feedback/feedback-routes'
import { SUPPORT_EMAIL } from '@/lib/site'
import Link from 'next/link'
import { useState } from 'react'

/** Props for {@link DeletionCode}. */
export interface DeletionCodeProps {
  /** The code the service answered the report with, or `null` when its answer carried none */
  code: string | null
}

/**
 * A report's deletion code, shown once, with a way to copy it and where to
 * use it.
 *
 * The service keeps only a digest of the code and cannot send it again, so
 * the thanks says to keep it. Without a code, deletion is by mail to the
 * support address, which is also the way for a code that was lost.
 * @param props - See {@link DeletionCodeProps}.
 * @param props.code - The deletion code
 * @returns The code and its instructions.
 */
export function DeletionCode({ code }: DeletionCodeProps) {
  const [copied, setCopied] = useState<boolean | null>(null)

  if (code === null) {
    return (
      <p className="mt-3">
        To have it deleted later, email{' '}
        <a href={`mailto:${SUPPORT_EMAIL}`} className="font-medium text-primary-600 hover:underline dark:text-primary-400">
          {SUPPORT_EMAIL}
        </a>{' '}
        saying when you sent it.
      </p>
    )
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
    } catch {
      // why: the code stays on screen and selectable, so a refused clipboard only needs saying
      setCopied(false)
    }
  }

  return (
    <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-950">
      <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Deletion code</p>
      <div className="mt-1 flex items-center gap-2">
        {/* why: inline code keeps to one line site-wide; the fold opt-in lets this long, unbroken code wrap inside its box instead of running under the button */}
        <code data-code-wrap="fold" className="min-w-0 flex-1 select-all font-mono text-sm text-slate-900 dark:text-slate-100">
          {code}
        </code>
        <button
          type="button"
          onClick={copy}
          className="shrink-0 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-primary-400 hover:text-primary-700 dark:border-slate-600 dark:text-slate-200 dark:hover:border-primary-500 dark:hover:text-primary-300"
        >
          {copied === true ? 'Copied' : copied === false ? 'Copy failed' : 'Copy'}
        </button>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
        Keep it if you might want this report deleted: it is shown only now and cannot be sent again. Use it on the{' '}
        <Link href={FEEDBACK_DELETION_ROUTE} className="font-medium text-primary-600 hover:underline dark:text-primary-400">
          deletion page
        </Link>
        .
      </p>
    </div>
  )
}
