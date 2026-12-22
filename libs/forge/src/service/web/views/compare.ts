import type { ForgeChangeClass } from '../conventions'
import type { CommitSummary, DiffText } from '../git'
import { escapeHtml } from '../html'
import { commitRows } from './commits'
import { diffView } from './diff'
import { note } from './parts'

/** A comparison's page. */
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
  /** Reads the class of a commit's first line; `null` for a commit without one. */
  readonly classOf: (subject: string) => ForgeChangeClass | null
  /** The present, in milliseconds. */
  readonly now: number
}

/**
 * Writes a comparison: what one side has that the other has not, as commits and as one diff from where the two parted.
 *
 * @param view - The comparison.
 * @returns The page's body.
 *
 * @example Two tags a release apart
 * ```typescript
 * compareView({ base: '/acme/widgets', from: 'v0.2.0', to: 'v1.0.0', commits, more: false, diff, classOf: conventions.classOf, now })
 * ```
 */
export function compareView(view: CompareView): string {
  return [
    `<h2><code>${escapeHtml(view.from)}</code> to <code>${escapeHtml(view.to)}</code></h2>`,
    `<h3 class="label">${view.commits.length}${view.more ? '+' : ''} ${view.commits.length === 1 ? 'commit' : 'commits'}</h3>`,
    commitRows(view),
    view.more ? note('More commits than the 250 listed.') : '',
    '<h3 class="label">What changed</h3>',
    view.diff === null ? note('These histories share no commit, so there is no diff.') : diffView(view.diff),
  ].join('\n')
}
