'use client'

import type { DocumentDescriptor } from '@/lib/document-model'
import { ACTION_CLASSES } from '@/components/document/action-styles'
import { DocumentActions } from '@/components/document/document-actions'
import { DestinationIcon } from '@/components/document/document-icons'
import { DOWNLOADS_DOCUMENT } from '@/lib/download-analytics/document'
import { directoryPage } from '@/lib/repository'
import { STATISTICS_ORIGIN } from '@/lib/site'

/** The page as the document actions address it. */
const DESCRIPTOR: DocumentDescriptor = DOWNLOADS_DOCUMENT

/** Where the committed history lives, for a reader who wants to audit it. */
const DATASET_URL = directoryPage('apps/docs-site/data/npm-downloads')

/**
 * The document-level actions of the downloads page: the set every document
 * offers, then the two ways to the figures themselves.
 *
 * The Markdown the actions hand over is the page's full written counterpart:
 * the totals and every package's figures as tables, and the method, limits
 * and sources the page itself leaves out.
 * @returns The action list.
 * @example
 * ```tsx
 * <DocumentShell sections={sections} actions={<DownloadsActions />}>{page}</DocumentShell>
 * ```
 */
export function DownloadsActions() {
  return (
    <DocumentActions descriptor={DESCRIPTOR}>
      <a href={`${STATISTICS_ORIGIN}/v1/downloads`} target="_blank" rel="noopener noreferrer" className={ACTION_CLASSES}>
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M8 4H7a2 2 0 0 0-2 2v4l-2 2 2 2v4a2 2 0 0 0 2 2h1M16 4h1a2 2 0 0 1 2 2v4l2 2-2 2v4a2 2 0 0 1-2 2h-1"
          />
        </svg>
        History as JSON
      </a>
      <a href={DATASET_URL} target="_blank" rel="noopener noreferrer" className={ACTION_CLASSES}>
        <DestinationIcon id="github" className="h-4 w-4" />
        Data on GitHub
      </a>
    </DocumentActions>
  )
}
