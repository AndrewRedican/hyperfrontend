import type { TreeEntry } from '../git'
import { escapeHtml } from '../html'
import { addressOf, note } from './parts'

/** What a directory's page shows. */
export interface TreeView {
  /** The repository's path below the origin. */
  readonly base: string
  /** The revision as the address wrote it. */
  readonly revision: string
  /** The directory's segments, none for the root. */
  readonly path: readonly string[]
  /** The entries shown, in Git's order. */
  readonly entries: readonly TreeEntry[]
  /** Whether the directory holds more entries than are shown. */
  readonly more: boolean
}

/**
 * Writes where a page is: the revision, then each directory of the path as a link to its page, the last segment as text.
 *
 * @param base - The repository's path below the origin.
 * @param revision - The revision as the address wrote it.
 * @param path - The segments of the directory or the file.
 * @returns The links, parted by slashes, in a `nav`.
 *
 * @example The trail of a file
 * ```typescript
 * trail('/acme/widgets', 'main', ['docs', 'guide.md'])
 * // => '<nav class="path"><a href="/acme/widgets/tree/main">main</a> / <a href="/acme/widgets/tree/main/docs">docs</a> / guide.md</nav>'
 * ```
 */
export function trail(base: string, revision: string, path: readonly string[]): string {
  const steps = path.map((segment, index) =>
    index === path.length - 1
      ? escapeHtml(segment)
      : `<a href="${addressOf(base, 'tree', revision, path.slice(0, index + 1))}">${escapeHtml(segment)}</a>`
  )
  return `<nav class="path">${[`<a href="${addressOf(base, 'tree', revision, [])}">${escapeHtml(revision)}</a>`, ...steps].join(' / ')}</nav>`
}

/**
 * Writes one entry of a directory: a directory and a file as links to their pages, a symbolic link as a link to the page that shows its
 * target's text, and a submodule as its commit id without a link.
 *
 * @param view - The directory the entry is in.
 * @param entry - A file, a directory, a symbolic link or a submodule of it.
 * @returns The entry's row.
 */
function row(view: TreeView, entry: TreeEntry): string {
  const name = escapeHtml(entry.name)
  if (entry.type === 'commit') return `<tr class="submodule"><td>${name} <code class="id">${escapeHtml(entry.id)}</code></td><td></td></tr>`
  const kind = entry.type === 'tree' ? 'dir' : entry.mode === '120000' ? 'link' : 'file'
  const address = addressOf(view.base, entry.type === 'tree' ? 'tree' : 'blob', view.revision, [...view.path, entry.name])
  return `<tr class="${kind}"><td><a href="${address}">${name}</a></td><td class="size">${entry.size ?? ''}</td></tr>`
}

/**
 * Writes a directory at a revision: where it is, then its entries.
 *
 * @param view - The directory and its entries.
 * @returns The listing's HTML.
 *
 * @example The root of a branch
 * ```typescript
 * treeView({ base: '/acme/widgets', revision: 'main', path: [], entries, more: false })
 * ```
 */
export function treeView(view: TreeView): string {
  return [
    trail(view.base, view.revision, view.path),
    `<table class="tree">${view.entries.map((entry) => row(view, entry)).join('')}</table>`,
    view.more ? note('This directory holds more entries than the 5,000 shown.') : '',
  ].join('\n')
}
