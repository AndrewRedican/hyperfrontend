import type { RepositoryRecord } from '../../registry/documents'
import { escapeHtml } from '../html'
import { icon } from '../icons'
import { iconOf, purposeOf } from '../roles'
import { addressOf, note } from './parts'

/** A file a newcomer is pointed to. */
export interface StartPick {
  /** The file's segments. */
  readonly path: readonly string[]
  /** The file's mode as Git writes it. */
  readonly mode: string
}

/**
 * Writes the line a repository says about itself.
 *
 * @param record - The repository's record.
 * @returns The line, or the empty text for a repository without one.
 *
 * @example A repository with a description
 * ```typescript
 * ledeView(record) // => '<p class="lede">Widgets for the command line.</p>'
 * ```
 */
export function ledeView(record: RepositoryRecord): string {
  return record.description === null ? '' : `<p class="lede">${escapeHtml(record.description)}</p>`
}

/**
 * Writes where to start in a repository: the files most likely to help someone new to it, each with what it is and where it lies.
 *
 * @param base - The repository's path below the origin.
 * @param revision - The revision as the address wrote it.
 * @param picks - The files, the most helpful first.
 * @returns The list, or the empty text for none.
 *
 * @example One pick below docs
 * ```typescript
 * startView('/acme/widgets', 'main', [{ path: ['docs', 'guide.md'], mode: '100644' }])
 * ```
 */
export function startView(base: string, revision: string, picks: readonly StartPick[]): string {
  if (picks.length === 0) return ''
  const cards = picks.map(({ path, mode }) => {
    const name = path[path.length - 1] as string
    const why = [purposeOf(name), path.length === 1 ? '' : `${path.slice(0, -1).join('/')}/`].filter((part) => part !== '').join(' · ')
    return `<li><a href="${addressOf(base, 'blob', revision, path)}"><span class="name">${icon(iconOf(path, 'blob', mode))}${escapeHtml(name)}</span>${why === '' ? '' : `<span class="why">${escapeHtml(why)}</span>`}</a></li>`
  })
  return `<h2 class="label">Start here</h2><ul class="start">${cards.join('')}</ul>`
}

/**
 * Writes the page of a repository that holds no commit: how to clone it, and how to push one that exists.
 *
 * @param record - The repository's record.
 * @param clone - The address it is cloned from.
 * @returns The two commands.
 *
 * @example A repository nothing was pushed to
 * ```typescript
 * emptyView(record, 'https://git.example/acme/empty.git')
 * ```
 */
export function emptyView(record: RepositoryRecord, clone: string): string {
  const address = escapeHtml(clone)
  return [
    note('This repository holds no commit yet.'),
    `<h2 class="label">Clone it</h2><div class="clone"><code data-copy>git clone ${address}</code></div>`,
    `<h2 class="label">Or push a repository you already have</h2><div class="clone"><code data-copy>git push ${address} HEAD:refs/heads/${escapeHtml(record.defaultBranch)}</code></div>`,
  ].join('')
}
