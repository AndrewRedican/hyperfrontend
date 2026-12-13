import type { CommitSummary } from '../git'
import { escapeHtml } from '../html'
import { note, when } from './parts'

/** What a page of commits shows. */
export interface CommitsView {
  /** The repository's path below the origin. */
  readonly base: string
  /** The revision as the address wrote it. */
  readonly revision: string
  /** The commits of this page, newest first. */
  readonly commits: readonly CommitSummary[]
  /** The page's number, from 1. */
  readonly page: number
  /** Whether a page of older commits follows. */
  readonly older: boolean
}

/**
 * Writes a list of commits: each one's id as a link to its page, its subject, its author's name and its time. An email is never shown.
 *
 * @param base - The repository's path below the origin.
 * @param commits - The commits, newest first.
 * @returns The list as a table.
 *
 * @example The commits a comparison lists
 * ```typescript
 * commitRows('/acme/widgets', [{ id: '4f2a…', author: 'Ada', time: 1796774400, subject: 'Add the pages' }])
 * ```
 */
export function commitRows(base: string, commits: readonly CommitSummary[]): string {
  const rows = commits.map(
    (commit) =>
      `<tr><td class="id"><a href="${escapeHtml(base)}/commit/${escapeHtml(commit.id)}"><code>${escapeHtml(commit.id.slice(0, 10))}</code></a></td><td class="subject">${escapeHtml(commit.subject)}</td><td class="author">${escapeHtml(commit.author)}</td><td class="time">${when(commit.time)}</td></tr>`
  )
  return `<table class="commits">${rows.join('')}</table>`
}

/**
 * Writes a page of the commits of a revision, with the links to the pages of newer and older ones.
 *
 * @param view - The revision, the commits and the page.
 * @returns The page's HTML.
 *
 * @example The first page of a branch
 * ```typescript
 * commitsView({ base: '/acme/widgets', revision: 'main', commits, page: 1, older: true })
 * ```
 */
export function commitsView(view: CommitsView): string {
  const links = [
    view.page > 1 ? `<a href="?page=${view.page - 1}">Newer</a>` : '',
    view.older ? `<a href="?page=${view.page + 1}">Older</a>` : '',
  ].filter((link) => link !== '')
  return [
    `<h2>Commits of ${escapeHtml(view.revision)}</h2>`,
    view.commits.length === 0 ? note('No commits on this page.') : commitRows(view.base, view.commits),
    links.length === 0 ? '' : `<nav class="pages">${links.join(' ')}</nav>`,
  ].join('\n')
}
