import type { GitCommitOptions } from './commit'
import { execFileSync } from 'node:child_process'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { LITERAL_PATHSPECS } from './argument-checks'
import { DEFAULT_COMMIT_OPTIONS, escapeFilePath } from './commit'

/**
 * Options for discarding changes.
 */
export interface DiscardChangesOptions extends GitCommitOptions {
  /**
   * Files or directories to discard. If empty/undefined, discards ALL changes.
   * Paths are relative to the working directory.
   */
  readonly files?: readonly string[]
}

/**
 * Options for staging files.
 */
export interface StageOptions extends GitCommitOptions {
  /** Stage all changes (including untracked) */
  readonly all?: boolean

  /** Update tracked files only */
  readonly update?: boolean

  /** Force add (ignore gitignore) */
  readonly force?: boolean

  /** Throw Git's own message when it refuses, instead of answering false */
  readonly throwOnRefusal?: boolean
}

/** What a failed Git process carries beside its message. */
interface GitFailure {
  /** What Git wrote to its standard error */
  readonly stderr?: unknown
}

/**
 * Stages files for commit.
 *
 * @param files - Array of file paths relative to working directory
 * @param options - Configuration for the staging operation
 * @returns True if staging succeeded; false when Git refuses, unless `throwOnRefusal` is set
 * @throws {Error} With Git's message when Git refuses and `throwOnRefusal` is set
 *
 * @example Stage files for commit
 * stage(['package.json', 'CHANGELOG.md'])
 * stage(['.'], { all: true })
 *
 * @example Learn why Git refused
 * stage(['missing.txt'], { throwOnRefusal: true })
 * // throws - Git refused to stage missing.txt: fatal: pathspec 'missing.txt' did not match any files
 */
export function stage(files: readonly string[], options: StageOptions = {}): boolean {
  const opts = { ...DEFAULT_COMMIT_OPTIONS, ...options }
  const args: string[] = [LITERAL_PATHSPECS, 'add']

  if (opts.all) {
    args.push('-A')
  } else if (opts.update) {
    args.push('-u')
  }

  if (opts.force) {
    args.push('-f')
  }

  args.push('--', ...files.map((file) => escapeFilePath(file)))

  try {
    execFileSync('git', args, {
      encoding: 'utf-8',
      cwd: opts.cwd,
      timeout: opts.timeout,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    return true
  } catch (error) {
    if (!opts.throwOnRefusal) return false
    const said = String((error as GitFailure).stderr ?? '').trim() || (error as Error).message
    throw createError(`Git refused to stage ${files.join(', ')}: ${said}`)
  }
}

/**
 * Unstages files.
 *
 * @param files - Array of file paths to remove from staging area
 * @param options - Configuration for the unstage operation
 * @returns True if unstaging succeeded
 *
 * @example Unstage files from the index
 * unstage(['package.json'])
 */
export function unstage(files: readonly string[], options: GitCommitOptions = {}): boolean {
  const opts = { ...DEFAULT_COMMIT_OPTIONS, ...options }
  const args: string[] = [LITERAL_PATHSPECS, 'reset', 'HEAD', '--']

  for (const file of files) {
    args.push(escapeFilePath(file))
  }

  try {
    execFileSync('git', args, {
      encoding: 'utf-8',
      cwd: opts.cwd,
      timeout: opts.timeout,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    return true
  } catch {
    return false
  }
}

/**
 * Stages all changes (tracked and untracked).
 *
 * @param options - Configuration for the staging operation
 * @returns True if all changes were successfully added to the index
 *
 * @example Stage all tracked and untracked changes
 * stageAll() // stages all tracked and untracked changes
 */
export function stageAll(options: GitCommitOptions = {}): boolean {
  return stage(['.'], { ...options, all: true })
}

/**
 * Options for checking the index for staged changes.
 */
export interface HasStagedChangesOptions extends GitCommitOptions {
  /**
   * Paths the check is limited to, relative to the working directory and written with `/`.
   * A directory covers everything under it. Left out, the whole index is compared with HEAD;
   * an empty list names nothing, so nothing in it can be staged.
   */
  readonly files?: readonly string[]
}

/**
 * Checks whether the index differs from HEAD, in the whole index or only in the named paths.
 *
 * Git itself matches the paths, from the working directory: a workspace below the repository
 * root names its files from its own directory, and how that directory is spelled (a Windows
 * short name, a symbolic link) does not enter the match. A staged addition, change or
 * deletion of a named path counts; a named path Git does not know counts as unchanged. Git for
 * Windows also reads `\` as a separator; Git elsewhere does not, so there
 * `libs\test\package.json` does not name `libs/test/package.json`.
 *
 * When Git cannot answer, as outside a repository or for a path outside it, the answer is
 * true: a caller that commits when something is staged then meets Git's own failure, rather
 * than skipping as if nothing were staged.
 *
 * @param options - Working directory, timeout, and the paths to limit the check to
 * @returns True if a named path, or any path when none are named, is staged with a change
 * @throws {Error} When a path is empty, too long, or holds a character outside letters,
 *   digits, `/`, `\`, `-`, `_`, `.` and space
 *
 * @example Ignoring what someone else staged
 * ```typescript
 * // why: another file was staged before the release ran; only the release's own files decide
 * stage(['libs/test/package.json', 'libs/test/CHANGELOG.md'])
 * hasStagedChanges({ files: ['libs/test/package.json', 'libs/test/CHANGELOG.md'] })
 * // => false when both files already hold what HEAD holds
 * hasStagedChanges()
 * // => true: the whole index holds the other file
 * ```
 *
 * @example An empty list is not the whole index
 * ```typescript
 * hasStagedChanges({ files: [] })
 * // => false, whatever is staged
 * ```
 */
export function hasStagedChanges(options: HasStagedChangesOptions = {}): boolean {
  const { files, ...rest } = options
  const opts = { ...DEFAULT_COMMIT_OPTIONS, ...rest }

  if (files && files.length === 0) {
    return false
  }

  const args = ['diff', '--cached', '--quiet']
  if (files) {
    args.unshift(LITERAL_PATHSPECS)
    args.push('--', ...files.map((file) => escapeFilePath(file)))
  }

  try {
    execFileSync('git', args, {
      encoding: 'utf-8',
      cwd: opts.cwd,
      timeout: opts.timeout,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    return false
  } catch {
    return true
  }
}

/**
 * Checks if there are unstaged changes (working tree dirty).
 *
 * @param options - Configuration for the operation
 * @returns True if there are unstaged changes in the working tree
 *
 * @example Check for unstaged changes before staging
 * if (hasUnstagedChanges()) { stage(['.']) }
 */
export function hasUnstagedChanges(options: GitCommitOptions = {}): boolean {
  const opts = { ...DEFAULT_COMMIT_OPTIONS, ...options }

  try {
    execFileSync('git', ['diff', '--quiet'], {
      encoding: 'utf-8',
      cwd: opts.cwd,
      timeout: opts.timeout,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    return false
  } catch {
    return true
  }
}

/**
 * Discards uncommitted changes to tracked files.
 *
 * Uses `git checkout -- <files>` to restore files from HEAD.
 * Returns true if successful, false otherwise (silent failure pattern).
 *
 * **Warning:** Destructive operation: discarded changes cannot be recovered.
 *
 * @param options - Configuration including optional file list
 * @returns True if discard succeeded
 *
 * @example Discard changes in tracked files
 * // Discard all changes
 * discardChanges()
 *
 * // Discard specific files
 * discardChanges({ files: ['package.json', 'CHANGELOG.md'] })
 *
 * @example Typical rollback pattern
 * // Typical rollback pattern
 * if (hasUnstagedChanges()) {
 *   discardChanges()
 * }
 * if (hasStagedChanges()) {
 *   unstage(['.'])
 * }
 */
export function discardChanges(options: DiscardChangesOptions = {}): boolean {
  const opts = { ...DEFAULT_COMMIT_OPTIONS, ...options }

  const args: string[] = ['checkout', '--']

  if (opts.files && opts.files.length > 0) {
    args.unshift(LITERAL_PATHSPECS)
    for (const file of opts.files) {
      args.push(escapeFilePath(file))
    }
  } else {
    args.push('.')
  }

  try {
    execFileSync('git', args, {
      encoding: 'utf-8',
      cwd: opts.cwd,
      timeout: opts.timeout,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    return true
  } catch {
    return false
  }
}

/**
 * Discards all uncommitted changes and unstages all files.
 *
 * Combines `discardChanges()` + `unstage(['.'])` for complete working tree reset.
 *
 * **Warning:** Destructive operation: discarded changes cannot be recovered.
 *
 * @param options - Configuration for the operation
 * @returns True if both operations succeeded
 *
 * @example Reset working directory to match HEAD
 * ```typescript
 * // Reset working directory to match HEAD
 * if (discardAllChanges()) {
 *   console.log('Working tree reset to HEAD')
 * }
 * ```
 */
export function discardAllChanges(options: GitCommitOptions = {}): boolean {
  const discarded = discardChanges(options)
  const unstaged = unstage(['.'], options)
  return discarded && unstaged
}
