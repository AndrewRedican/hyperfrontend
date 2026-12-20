'use client'

import type { SizeDocs } from '@/lib/size/docs'
import type { SizeReportView, SizeVersion } from '@/lib/size/report'
import { ACTION_CLASSES } from '@/components/document/action-styles'
import { AssistantIcon, CheckIcon, CopyIcon, DestinationIcon, RawFileIcon } from '@/components/document/document-icons'
import { npmPackageUrl } from '@/lib/npm-url'
import { SITE_URL, STATISTICS_ORIGIN } from '@/lib/site'
import { reportMarkdown } from '@/lib/size/markdown'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { createObjectURL, revokeObjectURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** How long the copy confirmation stays up before the button reverts. */
const CONFIRMATION_MS = 2000

/** How long an opened Markdown view keeps its address before it is released. */
const VIEW_LIFETIME_MS = 60_000

/** What the copy control is saying. */
type CopyState = 'idle' | 'copied' | 'failed'

/** The copy control's label in each state. */
const COPY_LABELS: Readonly<Record<CopyState, string>> = {
  idle: 'Copy as Markdown',
  copied: 'Copied to clipboard',
  failed: 'Could not copy',
}

/** Props for {@link SizeActions}. */
export interface SizeActionsProps {
  /** The version's size analysis on the page */
  report: SizeReportView
  /** Every measured version, newest first */
  versions: readonly SizeVersion[]
  /** The package's documentation index */
  docs: SizeDocs
}

/**
 * The document-level actions of a size page, the same offer every document makes: take it as Markdown, or hand it to an assistant.
 *
 * The page is drawn from a report asked of the statistics service, so its
 * Markdown is written from that report where it is read, and holds every row
 * the page folds away: each export of each entry point and each file. An
 * assistant is handed the report's own address, which is always the version
 * on the page and never a copy that went stale.
 * @param props - See {@link SizeActionsProps}.
 * @param props.report - The version's size analysis on the page
 * @param props.versions - Every measured version
 * @param props.docs - The package's documentation index
 * @returns The action list.
 */
export function SizeActions({ report, versions, docs }: SizeActionsProps) {
  const [copyState, setCopyState] = useState<CopyState>('idle')
  const address = `${STATISTICS_ORIGIN}/v1/sizes/${report.name}/${report.version}`
  const markdown = (): string => reportMarkdown(report, versions, docs, { site: SITE_URL, report: address })
  const prompt = encodeURIComponent(
    `Read ${address}, the size report of ${report.name} ${report.version} as JSON, and use it as context for my questions about the package's size.`
  )

  useEffect(() => {
    if (copyState === 'idle') return
    const timer = setTimeout(() => setCopyState('idle'), CONFIRMATION_MS)
    return () => clearTimeout(timer)
  }, [copyState])

  const copy = (): void => {
    navigator.clipboard.writeText(markdown()).then(
      () => setCopyState('copied'),
      () => setCopyState('failed')
    )
  }
  const view = (): void => {
    // why: text/plain is drawn in a tab by every browser, where text/markdown is downloaded by some
    const url = createObjectURL(new Blob([markdown()], { type: 'text/plain;charset=utf-8' }))
    window.open(url, '_blank', 'noopener')
    setTimeout(() => revokeObjectURL(url), VIEW_LIFETIME_MS)
  }

  return (
    <div className="flex flex-col gap-0.5">
      <button type="button" onClick={copy} className={`copy-control ${ACTION_CLASSES}`}>
        {copyState === 'copied' ? <CheckIcon className="h-4 w-4 text-green-600 dark:text-green-400" /> : <CopyIcon className="h-4 w-4" />}
        {COPY_LABELS[copyState]}
      </button>
      <button type="button" onClick={view} className={ACTION_CLASSES}>
        <RawFileIcon className="h-4 w-4" />
        View as Markdown
      </button>
      <a href={`https://chatgpt.com/?hints=search&q=${prompt}`} target="_blank" rel="noopener noreferrer" className={ACTION_CLASSES}>
        <AssistantIcon id="chatgpt" className="h-4 w-4" />
        Open in ChatGPT
      </a>
      <a href={`https://claude.ai/new?q=${prompt}`} target="_blank" rel="noopener noreferrer" className={ACTION_CLASSES}>
        <AssistantIcon id="claude" className="h-4 w-4" />
        Open in Claude
      </a>
      <a href={address} target="_blank" rel="noopener noreferrer" className={ACTION_CLASSES}>
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M8 4H7a2 2 0 0 0-2 2v4l-2 2 2 2v4a2 2 0 0 0 2 2h1M16 4h1a2 2 0 0 1 2 2v4l2 2-2 2v4a2 2 0 0 1-2 2h-1"
          />
        </svg>
        Report as JSON
      </a>
      {docs.packageHref === null ? null : (
        <Link href={docs.packageHref} className={ACTION_CLASSES}>
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5v-15ZM5 19.5A1.5 1.5 0 0 0 6.5 21H19M9 7.5h6"
            />
          </svg>
          Documentation
        </Link>
      )}
      <a href={`${npmPackageUrl(report.name)}/v/${report.version}`} target="_blank" rel="noopener noreferrer" className={ACTION_CLASSES}>
        <DestinationIcon id="npm" className="h-4 w-4" />
        View on npm
      </a>
    </div>
  )
}
