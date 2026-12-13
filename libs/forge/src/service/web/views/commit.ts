import type { CommitDetail, DiffText } from '../git'
import { escapeHtml } from '../html'
import { diffView } from './diff'
import { when } from './parts'

/** What a commit's page shows. */
export interface CommitView {
  /** The repository's path below the origin. */
  readonly base: string
  /** The commit's id. */
  readonly id: string
  /** The commit as its object states it. */
  readonly detail: CommitDetail
  /** Its diff against its first parent, or against nothing for a commit without one. */
  readonly diff: DiffText
}

/**
 * Writes one commit: its id, who authored and committed it and when, its parents and its tree as links, its message, and its diff
 * against its first parent. An email is never shown.
 *
 * @param view - The commit and its diff.
 * @returns The page's HTML.
 *
 * @example A commit's page
 * ```typescript
 * commitView({ base: '/acme/widgets', id, detail, diff })
 * ```
 */
export function commitView(view: CommitView): string {
  const base = escapeHtml(view.base)
  const { detail } = view
  const parents = detail.parents.map((parent) => `<a href="${base}/commit/${escapeHtml(parent)}"><code>${escapeHtml(parent)}</code></a>`)
  return [
    `<h2>Commit <code class="id">${escapeHtml(view.id)}</code></h2>`,
    `<dl class="commit"><dt>Author</dt><dd>${escapeHtml(detail.author.name)} ${when(detail.author.time)}</dd><dt>Committer</dt><dd>${escapeHtml(detail.committer.name)} ${when(detail.committer.time)}</dd><dt>Parents</dt><dd>${parents.join(' ')}</dd><dt>Tree</dt><dd><a href="${base}/tree/${escapeHtml(view.id)}">Files at this commit</a></dd></dl>`,
    `<pre class="message">${escapeHtml(detail.message)}</pre>`,
    diffView(view.diff),
  ].join('\n')
}
