import { escapeHtml } from '../html'
import { icon } from '../icons'
import { addressOf } from './parts'

/** Where a page of a repository's files is: the revision and the path below it. */
export interface PathView {
  /** The repository's path below the origin. */
  readonly base: string
  /** The revision as the address wrote it. */
  readonly revision: string
  /** The segments, none for the root. */
  readonly path: readonly string[]
  /** Whether the revision is the repository's trunk. */
  readonly trunk: boolean
}

/**
 * Writes where a page is: the revision, marked when it is the trunk, and the path to the directory or the file, each step but the last a
 * link to its directory.
 *
 * @param view - The revision and the path.
 * @returns The trail.
 *
 * @example A file two directories down
 * ```typescript
 * pathView({ base: '/acme/widgets', revision: 'main', path: ['src', 'lib', 'render.ts'], trunk: true })
 * ```
 */
export function pathView(view: PathView): string {
  const steps = view.path.map((segment, index) =>
    index === view.path.length - 1
      ? `<span class="here">${escapeHtml(segment)}</span>`
      : `<a href="${addressOf(view.base, 'tree', view.revision, view.path.slice(0, index + 1))}">${escapeHtml(segment)}</a>`
  )
  const revision = `<a class="rev" href="${addressOf(view.base, 'tree', view.revision, [])}" title="${view.trunk ? 'The trunk' : 'A revision that is not the trunk'}">${icon(view.trunk ? 'trunk' : 'branch')}${escapeHtml(view.revision)}</a>`
  return `<nav class="path" aria-label="Path">${[revision, ...steps].join('<span class="sep">/</span>')}</nav>`
}
