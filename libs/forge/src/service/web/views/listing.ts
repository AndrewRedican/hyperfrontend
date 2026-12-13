import type { RepositoryRecord } from '../../registry/documents'
import type { Collaboration } from '../../registry/profiles'
import { escapeHtml } from '../html'
import { note } from './parts'

/** What a page of repositories shows. */
export interface ListingView {
  /** The page's heading. */
  readonly heading: string
  /** The repositories the signed-in person collaborates on; none for nobody. */
  readonly own: readonly Collaboration[]
  /** The repositories of this page the caller can read, by path. */
  readonly repositories: readonly RepositoryRecord[]
  /** The path the next page starts after, or `null` on the last. */
  readonly next: string | null
}

/**
 * Writes a link to a repository by its path.
 *
 * @param record - The repository's record.
 * @returns An anchor whose text is the path.
 */
function linkTo(record: RepositoryRecord): string {
  const path = escapeHtml(`${record.namespace}/${record.name}`)
  return `<a href="/${path}">${path}</a>`
}

/**
 * Writes a page of repositories: first those the signed-in person collaborates on, each with what they may do, then the page's own, each
 * with its visibility and its description, and a link to the next page while there is one.
 *
 * @param view - The heading, the repositories and the next page.
 * @returns The page's HTML.
 *
 * @example The last page of a namespace
 * ```typescript
 * listingView({ heading: 'acme', own: [], repositories: [record], next: null })
 * ```
 */
export function listingView(view: ListingView): string {
  const own = view.own.map(({ record, access }) => `<li>${linkTo(record)} <span class="access">${access}</span></li>`).join('')
  const listed = view.repositories
    .map(
      (record) =>
        `<li>${linkTo(record)} <span class="visibility">${record.visibility}</span>${record.description === null ? '' : ` <span class="description">${escapeHtml(record.description)}</span>`}</li>`
    )
    .join('')
  return [
    `<h1>${escapeHtml(view.heading)}</h1>`,
    own === '' ? '' : `<h2>Your repositories</h2><ul class="repositories">${own}</ul>`,
    listed === '' ? note('No repositories to show on this page.') : `<ul class="repositories">${listed}</ul>`,
    view.next === null ? '' : `<nav class="pages"><a href="?after=${escapeHtml(encodeURIComponent(view.next))}">Next</a></nav>`,
  ].join('\n')
}
