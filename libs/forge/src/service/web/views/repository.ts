import type { RepositoryRecord } from '../../registry/documents'
import { escapeHtml } from '../html'
import { note } from './parts'

/**
 * Writes what a repository's own page says above its files: its description, and the address it is cloned from.
 *
 * @param record - The repository's record.
 * @param clone - The address Git clones it from.
 * @returns The description and the clone address.
 *
 * @example A repository's summary
 * ```typescript
 * summaryView(record, 'https://forge.example.com/acme/widgets.git')
 * ```
 */
export function summaryView(record: RepositoryRecord, clone: string): string {
  return [
    record.description === null ? '' : `<p class="description">${escapeHtml(record.description)}</p>`,
    `<p class="clone">Clone <code>${escapeHtml(clone)}</code></p>`,
  ].join('\n')
}

/**
 * Writes the page of a repository nothing was pushed to yet: how to clone it, and how to push a first branch to it.
 *
 * @param record - The repository's record.
 * @param clone - The address Git clones it from.
 * @returns The instructions.
 *
 * @example A repository without a commit
 * ```typescript
 * emptyView(record, 'https://forge.example.com/acme/widgets.git')
 * ```
 */
export function emptyView(record: RepositoryRecord, clone: string): string {
  const address = escapeHtml(clone)
  const branch = escapeHtml(record.defaultBranch)
  return [
    note('This repository is empty.'),
    `<p>Clone it:</p><pre class="clone">git clone ${address}</pre>`,
    `<p>Or push a repository you already have:</p><pre class="clone">git push ${address} HEAD:refs/heads/${branch}</pre>`,
  ].join('\n')
}
