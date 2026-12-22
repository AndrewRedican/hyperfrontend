import type { ForgeChangeClass } from '../conventions'
import type { CommitSummary } from '../git'
import { escapeHtml } from '../html'
import { chipsOf } from './changes'
import { authorOf, note, timeOf } from './parts'

/** Commits as a page lists them. */
export interface CommitsView {
  /** The repository's path below the origin. */
  readonly base: string
  /** The commits shown, newest first. */
  readonly commits: readonly CommitSummary[]
  /** Reads the class of a commit's first line; `null` for a commit without one. */
  readonly classOf: (subject: string) => ForgeChangeClass | null
  /** The present, in milliseconds. */
  readonly now: number
}

/**
 * Writes commits as rows: what kind of change each is, its first line as the way to the commit, who wrote it, when, and its id.
 *
 * @param view - The commits.
 * @returns The list, or a line for none.
 *
 * @example The commits of a page
 * ```typescript
 * commitRows({ base: '/acme/widgets', commits, classOf: conventions.classOf, now })
 * ```
 */
export function commitRows(view: CommitsView): string {
  if (view.commits.length === 0) return note('No commits to show.')
  const base = escapeHtml(view.base)
  const rows = view.commits.map(
    (commit) =>
      `<li class="row">${chipsOf(view.classOf(commit.subject), false)}<a class="name" href="${base}/commit/${escapeHtml(commit.id)}"><span>${escapeHtml(commit.subject)}</span></a><span class="meta">${authorOf(commit.author)}${timeOf(commit.time, view.now)}<code class="id wide">${escapeHtml(commit.id.slice(0, 10))}</code></span></li>`
  )
  return `<ul class="rows">${rows.join('')}</ul>`
}

/**
 * Writes the links between the pages of a list: to the newer page and to the older one, each where there is one.
 *
 * @param page - The page's number, from 1.
 * @param older - Whether an older page follows.
 * @param query - What every link carries besides the page, already encoded and ending in `&`, or the empty text.
 * @returns The links, or the empty text for a list of one page.
 *
 * @example A middle page
 * ```typescript
 * pagerView(2, true, '') // => '<nav class="pages"><a class="btn" href="?page=1">Newer</a><a class="btn" href="?page=3">Older</a></nav>'
 * ```
 */
export function pagerView(page: number, older: boolean, query: string): string {
  const links = [
    page > 1 ? `<a class="btn" href="?${query}page=${page - 1}">Newer</a>` : '',
    older ? `<a class="btn" href="?${query}page=${page + 1}">Older</a>` : '',
  ].join('')
  return links === '' ? '' : `<nav class="pages">${links}</nav>`
}
