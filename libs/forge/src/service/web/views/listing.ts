import type { RepositoryRecord } from '../../registry/documents'
import type { Collaboration } from '../../registry/profiles'
import { escapeHtml } from '../html'
import { icon } from '../icons'
import { note } from './parts'

/** The home page, or a namespace's. */
export interface ListingView {
  /** The page's heading: the instance's name, or the namespace. */
  readonly heading: string
  /** The line under the heading, or `null`. */
  readonly intro: string | null
  /** The repositories the signed-in person collaborates on; none for nobody. */
  readonly own: readonly Collaboration[]
  /** The repositories of this page the caller can read, by path. */
  readonly repositories: readonly RepositoryRecord[]
  /** The path the next page starts after, or `null` on the last. */
  readonly next: string | null
}

/**
 * Writes one repository's row: where it comes from as its icon, its path, what it says about itself, and whether it is private or shared
 * with the reader.
 *
 * @param record - The repository's record.
 * @param access - What the reader may do as a collaborator, or `null`.
 * @returns One list item.
 */
function row(record: RepositoryRecord, access: string | null): string {
  const path = escapeHtml(`${record.namespace}/${record.name}`)
  const marks = [
    record.visibility === 'private' ? `<span class="chip notice">${icon('private')}Private</span>` : '',
    record.mirror === null ? '' : `<span class="chip">${record.mirror.direction === 'pull' ? 'Mirror' : 'Mirrored out'}</span>`,
    access === null ? '' : `<span class="chip">You may ${access}</span>`,
  ].join('')
  return `<li class="row big">${icon(record.mirror === null ? 'native' : 'mirror')}<div class="text"><a class="name" href="/${path}">${path}</a>${record.description === null ? '' : `<span class="say">${escapeHtml(record.description)}</span>`}</div>${marks === '' ? '' : `<span class="meta">${marks}</span>`}</li>`
}

/**
 * Writes the home page or a namespace's: a heading for a reader who hears the page (the top of every page already shows the same name),
 * the instance's line of introduction, the repositories the reader collaborates on, then every repository of the page they may read.
 *
 * @param view - What the page lists.
 * @returns The page's body.
 *
 * @example A home page without an introduction
 * ```typescript
 * listingView({ heading: 'Acme Forge', intro: null, own: [], repositories, next: null })
 * ```
 */
export function listingView(view: ListingView): string {
  const own = view.own.map(({ record, access }) => row(record, access)).join('')
  const listed = view.repositories.map((record) => row(record, null)).join('')
  return [
    `<h1 class="vh">${escapeHtml(view.heading)}</h1>${view.intro === null ? '' : `<p class="lede intro">${escapeHtml(view.intro)}</p>`}`,
    own === '' ? '' : `<h2 class="label">Shared with you</h2><ul class="rows">${own}</ul>`,
    `<h2 class="label">Repositories</h2>${listed === '' ? note('No repository to show here.') : `<ul class="rows">${listed}</ul>`}`,
    view.next === null ? '' : `<nav class="pages"><a class="btn" href="?after=${escapeHtml(encodeURIComponent(view.next))}">More</a></nav>`,
  ].join('\n')
}
