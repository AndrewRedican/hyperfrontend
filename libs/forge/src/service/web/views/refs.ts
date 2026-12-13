import type { RefTip } from '../git'
import { escapeHtml } from '../html'
import { addressOf, note, when } from './parts'

/** What a page of branches or of tags shows. */
export interface RefsView {
  /** The repository's path below the origin. */
  readonly base: string
  /** The page's heading: `Branches` or `Tags`. */
  readonly heading: string
  /** The refs shown, newest first. */
  readonly refs: readonly RefTip[]
  /** Whether the repository holds more than are shown. */
  readonly more: boolean
}

/**
 * Writes the branches or the tags of a repository, newest first: each name as a link to its files, its tip's id and its date.
 *
 * @param view - The heading and the refs.
 * @returns The page's HTML.
 *
 * @example A repository's tags
 * ```typescript
 * refsView({ base: '/acme/widgets', heading: 'Tags', refs, more: false })
 * ```
 */
export function refsView(view: RefsView): string {
  const rows = view.refs.map(
    (ref) =>
      `<tr><td><a href="${addressOf(view.base, 'tree', ref.name, [])}">${escapeHtml(ref.name)}</a></td><td class="id"><code>${escapeHtml(ref.id)}</code></td><td class="time">${when(ref.created === 0 ? null : ref.created)}</td></tr>`
  )
  return [
    `<h2>${escapeHtml(view.heading)}</h2>`,
    rows.length === 0 ? note('None yet.') : `<table class="refs">${rows.join('')}</table>`,
    view.more ? note('More than the 1,000 shown.') : '',
  ].join('\n')
}
