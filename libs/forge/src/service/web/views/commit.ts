import type { ForgeChangeClass } from '../conventions'
import type { CommitDetail, DiffText } from '../git'
import { escapeHtml } from '../html'
import { icon } from '../icons'
import { chipsOf } from './changes'
import { diffView } from './diff'
import { authorOf, timeOf } from './parts'

/** One commit's page. */
export interface CommitView {
  /** The repository's path below the origin. */
  readonly base: string
  /** The commit's id. */
  readonly id: string
  /** The commit as its object states it. */
  readonly detail: CommitDetail
  /** Its diff against its first parent, or against nothing for a commit without one. */
  readonly diff: DiffText
  /** The class of its first line; `null` for a commit without one. */
  readonly klass: ForgeChangeClass | null
  /** The present, in milliseconds. */
  readonly now: number
}

/**
 * Writes a commit's page: its first line as the heading with what kind of change it is, who wrote it and when, who committed it where
 * that is someone else, its id, its parents and the way to its files; the rest of its message; and its diff against its first parent.
 *
 * @param view - What the page shows of one commit.
 * @returns The page's body.
 *
 * @example A commit the conventions do not class
 * ```typescript
 * commitView({ base: '/acme/widgets', id, detail, diff, klass: null, now })
 * ```
 */
export function commitView(view: CommitView): string {
  const base = escapeHtml(view.base)
  const { detail } = view
  const feed = detail.message.indexOf('\n')
  const subject = feed === -1 ? detail.message : detail.message.slice(0, feed)
  const rest = feed === -1 ? '' : detail.message.slice(feed + 1).trim()
  const facts = [
    `<li class="fact">${authorOf(detail.author.name)}</li>`,
    detail.author.time === null ? '' : `<li class="fact">${timeOf(detail.author.time, view.now)}</li>`,
    detail.committer.name === detail.author.name ? '' : `<li class="fact">Committed by ${authorOf(detail.committer.name)}</li>`,
    `<li class="fact">${icon('commit')}<code class="id">${escapeHtml(view.id)}</code></li>`,
    ...detail.parents.map(
      (parent) =>
        `<li class="fact">Parent <a href="${base}/commit/${escapeHtml(parent)}"><code class="id">${escapeHtml(parent.slice(0, 10))}</code></a></li>`
    ),
    `<li class="fact"><a href="${base}/tree/${escapeHtml(view.id)}">Files at this commit</a></li>`,
  ]
  return [
    `<h2>${chipsOf(view.klass, detail.parents.length > 1)} ${escapeHtml(subject)}</h2>`,
    `<ul class="facts">${facts.join('')}</ul>`,
    rest === '' ? '' : `<pre class="message">${escapeHtml(rest)}</pre>`,
    diffView(view.diff),
  ].join('\n')
}
