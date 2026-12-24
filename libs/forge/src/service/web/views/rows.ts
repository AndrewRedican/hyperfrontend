import type { Changeset, Touch } from '../changes'
import type { TreeEntry } from '../git'
import type { Stance } from '../prefs'
import type { Role } from '../roles'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { heatOf } from '../changes'
import { escapeHtml } from '../html'
import { icon } from '../icons'
import { helpOf, iconOf, purposeOf, ROLE_LABELS, roleOf } from '../roles'
import { addressOf, heatMark, note, sizeOf, timeOf } from './parts'

/** The entries of one directory as a stance lists them. */
export interface RowsView {
  /** The repository's path below the origin. */
  readonly base: string
  /** The revision as the address wrote it, which every link of a row keeps. */
  readonly revision: string
  /** The commit the revision names, which the address of a fragment pins. */
  readonly commit: string
  /** The directory's segments, none for the root. */
  readonly path: readonly string[]
  /** The entries shown. */
  readonly entries: readonly TreeEntry[]
  /** The stance, which decides the order and what a row says. */
  readonly stance: Stance
  /** When each path was last touched within the changesets read. */
  readonly touches: ReadonlyMap<string, Touch>
  /** The changesets read, newest first. */
  readonly sets: readonly Changeset[]
  /** The present, in milliseconds. */
  readonly now: number
  /** The name of the file being read beside the listing, or `null`. */
  readonly current: string | null
  /** Whether the listing is a page's own and may group and fold away; a fragment is one flat list. */
  readonly whole: boolean
}

/** An entry with what its row is ordered and written by. */
interface Placed {
  /** The entry. */
  readonly entry: TreeEntry
  /** Its path from the root. */
  readonly path: readonly string[]
  /** Whether it is a directory. */
  readonly directory: boolean
  /** Its role. */
  readonly role: Role
  /** When it was last touched within the changesets read, or nothing. */
  readonly touch: Touch | undefined
}

// note: The order of the roles on a page that is read to understand: what explains first, what is machinery last.
const READ_ORDER: readonly Role[] = /*#__PURE__*/ freeze([
  'prose',
  'source',
  'test',
  'legal',
  'data',
  'asset',
  'automation',
  'settings',
  'generated',
])

// note: The roles a reader who wants to understand is not shown until asked.
const MACHINERY: readonly Role[] = /*#__PURE__*/ freeze(['automation', 'settings', 'generated'])

/**
 * Compares two names without regard to case, and by case where they are otherwise the same.
 *
 * @param left - One name.
 * @param right - Another.
 * @returns Negative, zero or positive, as a sort wants it.
 */
function byName(left: string, right: string): number {
  const one = left.toLowerCase()
  const other = right.toLowerCase()
  return one < other ? -1 : one > other ? 1 : left < right ? -1 : left > right ? 1 : 0
}

/**
 * Orders entries by structure: directories, then files, each by name.
 *
 * @param left - One entry.
 * @param right - Another.
 * @returns Negative, zero or positive.
 */
function byStructure(left: Placed, right: Placed): number {
  return Number(right.directory) - Number(left.directory) || byName(left.entry.name, right.entry.name)
}

/**
 * Writes one row.
 *
 * @param view - The listing.
 * @param placed - The entry.
 * @returns The list item.
 */
function row(view: RowsView, placed: Placed): string {
  const { entry, path, directory, touch } = placed
  const name = `${icon(iconOf(path, entry.type, entry.mode))}<span>${escapeHtml(entry.name)}</span>`
  if (entry.type === 'commit')
    return `<li class="row submodule"><span class="name">${name}</span><span class="say">Another repository, at <code class="id">${escapeHtml(entry.id.slice(0, 10))}</code></span></li>`
  const pinned = `${view.base}/${directory ? 'fold' : 'peek'}/${view.commit}/${path.map((segment) => encodeURIComponent(segment)).join('/')}`
  const fragment = directory
    ? ` data-fold="${escapeHtml(`${pinned}?at=${encodeURIComponent(view.revision)}&as=${view.stance}`)}"`
    : ` data-peek="${escapeHtml(pinned)}"`
  const changed = touch === undefined ? undefined : view.sets[touch.set]
  const says =
    view.stance === 'read'
      ? directory
        ? ''
        : purposeOf(entry.name)
      : view.stance === 'trace' && changed !== undefined
        ? changed.subject
        : ''
  const meta =
    view.stance === 'inspect'
      ? entry.size === null
        ? ''
        : sizeOf(entry.size)
      : view.stance === 'trace' && changed !== undefined
        ? timeOf(changed.time, view.now)
        : ''
  return [
    `<li class="row ${directory ? 'dir' : entry.mode === '120000' ? 'link' : 'file'}"${fragment}>`,
    `<a class="name" href="${addressOf(view.base, directory ? 'tree' : 'blob', view.revision, path)}"${entry.name === view.current ? ' aria-current="page"' : ''}>${name}</a>`,
    heatMark(heatOf(view.touches, path.join('/'), directory)),
    says === '' ? '' : `<span class="say">${escapeHtml(says)}</span>`,
    meta === '' ? '' : `<span class="meta">${meta}</span>`,
    '</li>',
  ].join('')
}

/**
 * Writes a list of rows.
 *
 * @param view - The listing.
 * @param placed - The entries, in order.
 * @returns The list, or nothing for no entries.
 */
function list(view: RowsView, placed: readonly Placed[]): string {
  return placed.length === 0 ? '' : `<ul class="rows">${placed.map((one) => row(view, one)).join('')}</ul>`
}

/**
 * Writes a directory's entries as a list, never a table, in the order of the reader's stance. To understand: grouped by what each entry
 * is for, the most helpful first, with machinery behind one disclosure. To inspect: the structure, directories first, each file with its
 * size. To trace: what changed most lately first, each with the change that touched it, and what the changesets read left alone behind
 * one disclosure. A directory's row carries the address its entries unfold from, a file's the address of its preview.
 *
 * @param view - The entries and the stance.
 * @returns The lists.
 *
 * @example The root of a repository, to inspect
 * ```typescript
 * rowsView({ base: '/acme/widgets', revision: 'main', commit, path: [], entries, stance: 'inspect', touches, sets, now, current: null, whole: true })
 * ```
 */
export function rowsView(view: RowsView): string {
  const placed = view.entries.map((entry): Placed => {
    const path = [...view.path, entry.name]
    const directory = entry.type === 'tree'
    return {
      entry,
      path,
      directory,
      role: roleOf(path, directory),
      touch: view.touches.get(directory ? `${path.join('/')}/` : path.join('/')),
    }
  })
  if (placed.length === 0) return note('This directory is empty.')
  if (view.stance === 'inspect') return list(view, [...placed].sort(byStructure))
  if (view.stance === 'trace') {
    const touched = placed.filter((one) => one.touch !== undefined)
    const rest = placed.filter((one) => one.touch === undefined).sort(byStructure)
    const lately = list(
      view,
      touched.sort((left, right) => (left.touch as Touch).set - (right.touch as Touch).set || byStructure(left, right))
    )
    if (!view.whole || rest.length === 0) return `${lately}${list(view, rest)}`
    return `${lately === '' ? note('Nothing here changed in the changesets read.') : lately}<details class="more"><summary>${rest.length} untouched in the last ${view.sets.length} changesets</summary>${list(view, rest)}</details>`
  }
  const ordered = [...placed].sort(
    (left, right) =>
      READ_ORDER.indexOf(left.role) - READ_ORDER.indexOf(right.role) ||
      Number(right.directory) - Number(left.directory) ||
      helpOf(right.path) - helpOf(left.path) ||
      byName(left.entry.name, right.entry.name)
  )
  if (!view.whole) return list(view, ordered)
  const shown = ordered.filter((one) => !MACHINERY.includes(one.role))
  const machinery = ordered.filter((one) => MACHINERY.includes(one.role))
  const groups = READ_ORDER.filter((role) => shown.some((one) => one.role === role)).map(
    (role) =>
      `<h3 class="label">${ROLE_LABELS[role]}</h3>${list(
        view,
        shown.filter((one) => one.role === role)
      )}`
  )
  const kinds = MACHINERY.filter((role) => machinery.some((one) => one.role === role)).map((role) => ROLE_LABELS[role].toLowerCase())
  return `${groups.join('')}${machinery.length === 0 ? '' : `<details class="more"><summary>${machinery.length} more: ${kinds.join(', ')}</summary>${list(view, machinery)}</details>`}`
}
