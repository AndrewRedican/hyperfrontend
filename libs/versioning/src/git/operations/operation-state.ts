import type { GitCommitOptions } from './commit'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { DEFAULT_COMMIT_OPTIONS } from './commit'

/**
 * Reasons why git may be in an unstable operation state.
 *
 * These correspond to state files that git creates during multi-step operations:
 *
 * - `'rebase-interactive'`: `.git/rebase-merge` exists (interactive rebase paused)
 * - `'rebase-apply'`: `.git/rebase-apply` exists (mailbox-based rebase or `git am`)
 * - `'merge-in-progress'`: `.git/MERGE_HEAD` exists (merge awaiting conflict resolution)
 * - `'cherry-pick-in-progress'`: `.git/CHERRY_PICK_HEAD` exists (a pick awaiting its commit)
 * - `'revert-in-progress'`: `.git/REVERT_HEAD` exists (a revert awaiting its commit)
 * - `'sequencer-in-progress'`: `.git/sequencer` exists (a series of picks or reverts paused)
 * - `'bisect-in-progress'`: `.git/BISECT_LOG` exists (a bisect under way)
 */
export type GitOperationStateReason =
  | 'rebase-interactive'
  | 'rebase-apply'
  | 'merge-in-progress'
  | 'cherry-pick-in-progress'
  | 'revert-in-progress'
  | 'sequencer-in-progress'
  | 'bisect-in-progress'

/**
 * Per-check details captured while inspecting git's operation state.
 *
 * Each flag corresponds to one of the `.git/` state files probed by
 * {@link getOperationState}; useful for diagnostics or when multiple
 * states could theoretically overlap.
 */
export interface GitOperationStateDetails {
  /** True if an interactive/merge rebase is in progress */
  readonly rebaseMerge: boolean
  /** True if a non-interactive rebase is in progress */
  readonly rebaseApply: boolean
  /** True if a merge is in progress */
  readonly mergeHead: boolean
  /** True if a cherry-pick awaits its commit */
  readonly cherryPickHead: boolean
  /** True if a revert awaits its commit */
  readonly revertHead: boolean
  /** True if a series of picks or reverts is paused */
  readonly sequencer: boolean
  /** True if a bisect is under way */
  readonly bisectLog: boolean
}

/**
 * Result of checking git's operation state.
 */
export interface GitOperationState {
  /** True if git is mid-operation (rebase, merge, etc.) */
  readonly inProgress: boolean

  /**
   * Which operation is in progress, if any.
   * Returns the first detected state (exit-early pattern).
   */
  readonly reason: GitOperationStateReason | null

  /**
   * Detailed state for each check performed.
   * Useful for diagnostics or when multiple states could theoretically overlap.
   */
  readonly details: GitOperationStateDetails
}

/**
 * Options for operation state check.
 */
export type GitOperationStateOptions = GitCommitOptions

/**
 * Default options for operation state checks.
 */
export const DEFAULT_OPERATION_STATE_OPTIONS: Required<Omit<GitOperationStateOptions, 'cwd'>> = {
  timeout: DEFAULT_COMMIT_OPTIONS.timeout,
}

/**
 * Detects if git is mid-operation (rebase, merge, patch apply, cherry-pick, revert, a paused series of them, bisect).
 *
 * Uses filesystem checks on `.git/` state files rather than git commands.
 * This is more reliable because file existence checks are atomic OS syscalls
 * that work even when the git index is corrupted or git commands would hang.
 *
 * Handles worktrees, submodules, and `$GIT_DIR` overrides via `git rev-parse --git-dir`.
 *
 * @param options - Configuration for the state check
 * @returns Operation state with reason if in progress
 *
 * @example Detect if git is mid-operation
 * const state = getOperationState()
 * if (state.inProgress) {
 *   console.warn(`Cannot proceed: git ${state.reason} in progress`)
 * }
 */
export function getOperationState(options: GitOperationStateOptions = {}): GitOperationState {
  const opts = { ...DEFAULT_OPERATION_STATE_OPTIONS, ...options }

  try {
    const gitDir = execFileSync('git', ['rev-parse', '--git-dir'], {
      cwd: opts.cwd,
      encoding: 'utf-8',
      timeout: opts.timeout,
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim()

    const basePath = opts.cwd ?? process.cwd()
    // why: git prints the worktree git dir as an absolute path, which resolve honours while join would nest it under cwd.
    const rebaseMerge = existsSync(resolve(basePath, gitDir, 'rebase-merge'))
    const rebaseApply = existsSync(resolve(basePath, gitDir, 'rebase-apply'))
    const mergeHead = existsSync(resolve(basePath, gitDir, 'MERGE_HEAD'))
    const cherryPickHead = existsSync(resolve(basePath, gitDir, 'CHERRY_PICK_HEAD'))
    const revertHead = existsSync(resolve(basePath, gitDir, 'REVERT_HEAD'))
    const sequencer = existsSync(resolve(basePath, gitDir, 'sequencer'))
    const bisectLog = existsSync(resolve(basePath, gitDir, 'BISECT_LOG'))

    let reason: GitOperationStateReason | null = null
    if (rebaseMerge) reason = 'rebase-interactive'
    else if (rebaseApply) reason = 'rebase-apply'
    else if (mergeHead) reason = 'merge-in-progress'
    else if (cherryPickHead) reason = 'cherry-pick-in-progress'
    else if (revertHead) reason = 'revert-in-progress'
    else if (sequencer) reason = 'sequencer-in-progress'
    else if (bisectLog) reason = 'bisect-in-progress'

    return {
      inProgress: reason !== null,
      reason,
      details: { rebaseMerge, rebaseApply, mergeHead, cherryPickHead, revertHead, sequencer, bisectLog },
    }
  } catch {
    return {
      inProgress: false,
      reason: null,
      details: {
        rebaseMerge: false,
        rebaseApply: false,
        mergeHead: false,
        cherryPickHead: false,
        revertHead: false,
        sequencer: false,
        bisectLog: false,
      },
    }
  }
}

/**
 * Checks if git is in the middle of an incomplete operation.
 *
 * Convenience wrapper around `getOperationState()` for simple checks.
 * Use `getOperationState()` directly when you need to know *which*
 * operation is in progress.
 *
 * @param options - Configuration for the state check
 * @returns True if rebase, merge, or other operation is incomplete
 *
 * @example Check for incomplete operations
 * if (isOperationInProgress()) {
 *   throw new Error('Complete or abort the current git operation first')
 * }
 */
export function isOperationInProgress(options: GitOperationStateOptions = {}): boolean {
  return getOperationState(options).inProgress
}
