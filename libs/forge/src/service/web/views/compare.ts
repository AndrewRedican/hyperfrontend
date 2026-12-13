import type { CommitSummary, DiffText } from '../git'
import { escapeHtml } from '../html'
import { commitRows } from './commits'
import { diffView } from './diff'
import { note } from './parts'

/** What a comparison's page shows. */
export interface CompareView {
  /** The repository's path below the origin. */
  readonly base: string
  /** The side compared from, as the address wrote it. */
  readonly from: string
  /** The side compared to, as the address wrote it. */
  readonly to: string
  /** The commits reachable from `to` and not from `from`, newest first, at most 250. */
  readonly commits: readonly CommitSummary[]
  /** Whether there are more such commits than are listed. */
  readonly more: boolean
  /** The diff from the two sides' common ancestor to `to`, or `null` for histories that share no commit. */
  readonly diff: DiffText | null
}

/**
 * Writes a comparison: the commits one side has and the other has not, then the diff from their common ancestor, or the line that says
 * the histories share none.
 *
 * @param view - The two sides, the commits and the diff.
 * @returns The page's HTML.
 *
 * @example Two unrelated histories
 * ```typescript
 * compareView({ base: '/acme/widgets', from: 'main', to: 'import', commits, more: false, diff: null })
 * ```
 */
export function compareView(view: CompareView): string {
  return [
    `<h2>${escapeHtml(view.from)}...${escapeHtml(view.to)}</h2>`,
    view.commits.length === 0 ? note('No commits to show.') : commitRows(view.base, view.commits),
    view.more ? note('More commits than the 250 listed.') : '',
    view.diff === null ? note('These histories share no commit, so there is no diff.') : diffView(view.diff),
  ].join('\n')
}
