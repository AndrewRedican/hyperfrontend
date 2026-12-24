import type { RefTip } from '../git'
import { escapeHtml } from '../html'
import { icon } from '../icons'
import { addressOf, note, timeOf } from './parts'

/** A repository's branches or its tags. */
export interface RefsView {
  /** The repository's path below the origin. */
  readonly base: string
  /** Which refs these are. */
  readonly kind: 'branches' | 'tags'
  /** The refs shown, in the order of the page. */
  readonly refs: readonly RefTip[]
  /** Whether the repository holds more than are shown. */
  readonly more: boolean
  /** The repository's trunk. */
  readonly trunk: string
  /** The present, in milliseconds. */
  readonly now: number
}

/**
 * Writes a branch's or a tag's name as an address holds it: every segment encoded, its slashes kept, since a comparison reads the two
 * names from the path as they are.
 *
 * @param name - The name, such as `feature/pages`.
 * @returns The name for a path.
 */
function segmentsOf(name: string): string {
  return name
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

/**
 * Writes a repository's branches or tags as rows. A branch says when it last moved and leads to its comparison with the trunk, which is
 * first and marked; a tag says when it was made and leads to what changed since the next tag below it. Only a ref that names a commit is
 * compared, and only with one that names a commit: a tag of a tree or a file has no changes to show.
 *
 * @param view - The branches or tags to list and how they are ordered.
 * @returns The list, or a line for none.
 *
 * @example The tags of a repository
 * ```typescript
 * refsView({ base: '/acme/widgets', kind: 'tags', refs, more: false, trunk: 'main', now })
 * ```
 */
export function refsView(view: RefsView): string {
  if (view.refs.length === 0) return note(view.kind === 'branches' ? 'No branch yet.' : 'No tag yet.')
  const rows = view.refs.map((ref, index) => {
    const trunk = view.kind === 'branches' && ref.name === view.trunk
    const below = view.refs.slice(index + 1).find((tag) => tag.commit)?.name ?? null
    const other = !ref.commit ? null : view.kind === 'branches' ? (trunk ? null : view.trunk) : below
    const compare =
      other === null
        ? ''
        : `<a class="wide" href="${escapeHtml(view.base)}/compare/${escapeHtml(`${segmentsOf(other)}...${segmentsOf(ref.name)}`)}">${view.kind === 'branches' ? 'Compare with the trunk' : `Changes since ${escapeHtml(other)}`}</a>`
    return `<li class="row"><a class="name" href="${addressOf(view.base, 'tree', ref.name, [])}">${icon(view.kind === 'tags' ? 'tag' : trunk ? 'trunk' : 'branch')}<span>${escapeHtml(ref.name)}</span></a>${trunk ? '<span class="chip">trunk</span>' : ''}<span class="meta">${ref.created === 0 ? '' : timeOf(ref.created, view.now)}${compare}<code class="id wide">${escapeHtml(ref.id.slice(0, 10))}</code></span></li>`
  })
  return `<ul class="rows">${rows.join('')}</ul>${view.more ? note('More than the 1,000 shown.') : ''}`
}
