import { posix } from 'node:path'

/**
 * Internal record of a file change.
 */
export interface ChangeRecord {
  /** Change type */
  type: 'CREATE' | 'UPDATE' | 'DELETE'
  /** New content (null for DELETE) */
  content: Buffer | null
  /** Original content for diffs */
  originalContent: Buffer | null
  /** Target permissions */
  permissions?: number
}

/**
 * Check whether a directory above a path has a buffered delete.
 *
 * @param changes - The tree's buffered changes, keyed by normalized path
 * @param normalPath - Normalized path to check
 * @returns True if the path lies inside a directory the tree has deleted
 *
 * @example A file inside a deleted directory
 * ```typescript
 * insideDeletedDirectory(changes, 'src/index.ts') // true once 'src' is deleted
 * ```
 */
export function insideDeletedDirectory(changes: ReadonlyMap<string, ChangeRecord>, normalPath: string): boolean {
  for (const [changedPath, change] of changes) {
    if (change.type === 'DELETE' && normalPath.startsWith(changedPath + posix.sep)) {
      return true
    }
  }
  return false
}

/**
 * Check whether a buffered write lies beneath a path, which makes the path a directory.
 *
 * @param changes - The tree's buffered changes, keyed by normalized path
 * @param normalPath - Normalized path to check
 * @returns True if a file beneath the path is created or updated
 *
 * @example A directory holding a written file
 * ```typescript
 * holdsBufferedWrite(changes, 'src') // true once 'src/index.ts' is written
 * ```
 */
export function holdsBufferedWrite(changes: ReadonlyMap<string, ChangeRecord>, normalPath: string): boolean {
  for (const [changedPath, change] of changes) {
    if (change.type !== 'DELETE' && changedPath.startsWith(normalPath + posix.sep)) {
      return true
    }
  }
  return false
}
