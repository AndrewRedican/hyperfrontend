import type { Changeset, TouchedFile } from '../changes'
import type { ForgeChangeClass } from '../conventions'
import { escapeHtml } from '../html'
import { addressOf, authorOf, countsOf, heatMark, note, timeOf } from './parts'

/** Changesets as a page lists them. */
export interface ChangesView {
  /** The repository's path below the origin. */
  readonly base: string
  /** The changesets shown, newest first. */
  readonly sets: readonly Changeset[]
  /** Reads the class of a commit's first line; `null` for a commit without one. */
  readonly classOf: (subject: string) => ForgeChangeClass | null
  /** The present, in milliseconds. */
  readonly now: number
}

/** The most files of one changeset a page lists: the ones it changed most, so a merge of hundreds of files stays a short list. */
export const MOST_TOUCHED_SHOWN = 20

/**
 * Counts the lines a changeset changed in a file, for ordering: a binary file, whose lines Git does not count, stands between a small
 * change and a large one.
 *
 * @param file - One file of a changeset.
 * @returns The lines added and removed together, or 9 for a binary file.
 */
function weightOf(file: TouchedFile): number {
  return file.added === null || file.removed === null ? 9 : file.added + file.removed
}

/**
 * Writes the labels of a commit: its class by the instance's conventions, whether it breaks, and whether it is a merge.
 *
 * @param klass - The commit's class, or `null`.
 * @param merge - Whether the commit has more than one parent.
 * @returns The labels, or the empty text.
 *
 * @example A feature that breaks
 * ```typescript
 * chipsOf({ type: 'feat', breaking: true }, false)
 * // => '<span class="chip">feat</span><span class="chip break">breaking</span>'
 * ```
 */
export function chipsOf(klass: ForgeChangeClass | null, merge: boolean): string {
  return [
    klass === null ? '' : `<span class="chip">${klass.type}</span>`,
    klass?.breaking === true ? '<span class="chip break">breaking</span>' : '',
    merge ? '<span class="chip">merge</span>' : '',
  ].join('')
}

/**
 * Writes changesets as rows that open: each says what kind of change it is, its first line, who made it and when, and how much it
 * touched; opened, it lists the files with how much of each changed.
 *
 * @param view - The changesets.
 * @returns The list, or a line for none.
 *
 * @example The changesets of a page
 * ```typescript
 * changeRows({ base: '/acme/widgets', sets, classOf: conventions.classOf, now })
 * ```
 */
export function changeRows(view: ChangesView): string {
  if (view.sets.length === 0) return note('No changes to show.')
  const base = escapeHtml(view.base)
  const rows = view.sets.map((set) => {
    const commit = `${base}/commit/${escapeHtml(set.id)}`
    const head = `<li class="row"><details class="change"><summary>${chipsOf(view.classOf(set.subject), set.parents.length > 1)}<span class="subject">${escapeHtml(set.subject)}</span><span class="meta">${authorOf(set.author)}${timeOf(set.time, view.now)}`
    const id = `<a href="${commit}"><code class="id">${escapeHtml(set.id.slice(0, 10))}</code></a></span></summary>`
    const files = set.files
    if (files === null)
      return `${head}${id}${note(`The files of this change are on <a href="${commit}">its own page</a>: a page of changes reads only so many.`)}</details></li>`
    const added = files.reduce((sum, file) => sum + (file.added ?? 0), 0)
    const removed = files.reduce((sum, file) => sum + (file.removed ?? 0), 0)
    const most = [...files].sort((left, right) => weightOf(right) - weightOf(left) || (left.path < right.path ? -1 : 1))
    const touched = most.slice(0, MOST_TOUCHED_SHOWN).map((file) => {
      const lines = weightOf(file)
      return `<li>${heatMark(lines <= 8 ? 1 : lines <= 64 ? 2 : 3)}<a href="${addressOf(view.base, 'blob', set.id, file.path.split('/'))}">${escapeHtml(file.path)}</a><span class="counts">${countsOf(file.added, file.removed)}</span></li>`
    })
    return [
      `${head}<span class="wide">${files.length} ${files.length === 1 ? 'file' : 'files'} ${countsOf(added, removed)}</span>${id}`,
      `<ul class="touched">${touched.join('')}</ul>${files.length > MOST_TOUCHED_SHOWN ? note(`${files.length - MOST_TOUCHED_SHOWN} more files are on the commit's page.`) : ''}</details></li>`,
    ].join('')
  })
  return `<ul class="rows">${rows.join('')}</ul>`
}
