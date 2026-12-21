import { execFileSync } from 'node:child_process'

/**
 * Whether any of some files differs from what `HEAD` holds: changed, staged, deleted, or new and
 * not yet tracked. A file ignored by git counts as unchanged.
 *
 * @param workspaceRoot - The repository's root, absolute
 * @param files - The files to compare, workspace-relative
 * @returns True when git reports a change to at least one of them
 *
 * @example Telling a rewritten changelog from one written back as it was
 * ```typescript
 * changedFromHead('/path/to/workspace', ['libs/core/package.json', 'libs/core/CHANGELOG.md'])
 * // => false when both hold what the last commit holds
 * ```
 */
export function changedFromHead(workspaceRoot: string, files: readonly string[]): boolean {
  if (files.length === 0) return false
  const status = execFileSync('git', ['status', '--porcelain', '-z', '--', ...files], {
    cwd: workspaceRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  return status !== ''
}
