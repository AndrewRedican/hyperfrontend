import type { GitCommit } from './models/commit'
import type { GitRef } from './models/ref'
import type { GitTag } from './models/tag'
import type { CreateCommitOptions } from './operations/commit'
import type { FileChange, GitCommitWithFiles } from './operations/diff'
import type { GitLogOptions } from './operations/log'
import type { CreateTagOptions } from './operations/manage-tags'
import type { GitOperationState } from './operations/operation-state'
import type { ListTagsOptions } from './operations/query-tags'
import type { RestoreOutcome, SetAsideStagedOptions, StagedSetAside } from './operations/set-aside'
import type { StageOptions, DiscardChangesOptions } from './operations/stage'
import type { RepositoryStatus } from './operations/status'
import type { GitCommandOptions, GitFetchOptions, GitPushOptions } from './remote'
import { commit, amendCommit, createEmptyCommit } from './operations/commit'
import { getChangedFilesBetween, getChangedFilesBetweenWithStatus, getCommitWithFiles } from './operations/diff'
import { getHead, getCurrentBranch, hasUntrackedFiles } from './operations/head-info'
import { getCommitLog, getCommitsBetween, getCommitsSince, getCommit, commitExists, commitReachableFromHead } from './operations/log'
import { createTag, deleteTag, pushTag } from './operations/manage-tags'
import { getOperationState, isOperationInProgress } from './operations/operation-state'
import { getTags, getTag, tagExists, getLatestTag, getTagsForPackage } from './operations/query-tags'
import { recoverStaged, setAsideStaged } from './operations/set-aside'
import { stage, unstage, stageAll, hasStagedChanges, hasUnstagedChanges, discardChanges, discardAllChanges } from './operations/stage'
import {
  getStatus,
  isClean,
  isGitRepository,
  getRepositoryRoot,
  getHeadHash,
  getHeadShortHash,
  hasConflicts,
  getAheadCount,
  getBehindCount,
  needsPush,
  needsPull,
  getStagedFiles,
  getModifiedFiles,
  getUntrackedFiles,
} from './operations/status'
import { getRefs, getBranches, getRemoteBranches, fetch, pull, push, getRemoteUrl } from './remote'

/**
 * Git client configuration.
 */
export interface GitClientConfig {
  /** Working directory */
  readonly cwd?: string

  /** Default timeout in milliseconds */
  readonly timeout?: number

  /**
   * Whether to throw on errors. `createGitClient` does not read it: each operation
   * documents whether it throws or returns an empty result.
   */
  readonly throwOnError?: boolean
}

/**
 * Git client interface.
 *
 * Provides a unified interface for all git operations
 * within a specific working directory.
 */
export interface GitClient {
  /** Working directory */
  readonly cwd: string

  /** Default timeout */
  readonly timeout: number

  /**
   * Gets the commit log.
   */
  getCommitLog(options?: Omit<GitLogOptions, 'cwd'>): readonly GitCommit[]

  /**
   * Gets commits between two references.
   */
  getCommitsBetween(from: string, to?: string, options?: Omit<GitLogOptions, 'cwd' | 'from' | 'to'>): readonly GitCommit[]

  /**
   * Gets commits since a reference.
   */
  getCommitsSince(since: string, options?: Omit<GitLogOptions, 'cwd' | 'from'>): readonly GitCommit[]

  /**
   * Gets a single commit by hash.
   */
  getCommit(hash: string): GitCommit | null

  /**
   * Checks if a commit exists.
   */
  commitExists(hash: string): boolean

  /**
   * Checks if a commit is reachable from HEAD (i.e., is an ancestor of HEAD).
   *
   * Use this to verify an external commit reference before using it for
   * range queries. Detects if history was rewritten after the reference was recorded.
   */
  commitReachableFromHead(hash: string): boolean

  /**
   * Gets files changed between two refs.
   */
  getChangedFilesBetween(base: string, head?: string): readonly string[]

  /**
   * Gets files changed between two refs with status.
   */
  getChangedFilesBetweenWithStatus(base: string, head?: string): readonly FileChange[]

  /**
   * Gets a commit with its changed files.
   */
  getCommitWithFiles(hash: string): GitCommitWithFiles | null

  /**
   * Gets all tags.
   */
  getTags(options?: Omit<ListTagsOptions, 'cwd'>): readonly GitTag[]

  /**
   * Gets a specific tag.
   */
  getTag(name: string): GitTag | null

  /**
   * Creates a tag.
   */
  createTag(name: string, options?: Omit<CreateTagOptions, 'cwd'>): GitTag

  /**
   * Deletes a tag.
   */
  deleteTag(name: string): boolean

  /**
   * Checks if a tag exists.
   */
  tagExists(name: string): boolean

  /**
   * Gets the latest tag.
   */
  getLatestTag(options?: Omit<ListTagsOptions, 'cwd'>): GitTag | null

  /**
   * Gets tags for a specific package.
   */
  getTagsForPackage(packageName: string, options?: Omit<ListTagsOptions, 'cwd'>): readonly GitTag[]

  /**
   * Pushes a tag to remote.
   */
  pushTag(name: string, remote?: string): boolean

  /**
   * Creates a commit.
   */
  createCommit(message: string, options?: Omit<CreateCommitOptions, 'cwd'>): GitCommit

  /**
   * Stages files for commit.
   */
  stage(files: readonly string[], options?: Omit<StageOptions, 'cwd'>): boolean

  /**
   * Unstages files.
   */
  unstage(files: readonly string[]): boolean

  /**
   * Stages all changes.
   */
  stageAll(): boolean

  /**
   * Amends the last commit.
   */
  amendCommit(message: string, options?: Omit<CreateCommitOptions, 'cwd' | 'amend'>): GitCommit

  /**
   * Creates an empty commit.
   */
  createEmptyCommit(message: string, options?: Omit<CreateCommitOptions, 'cwd' | 'allowEmpty'>): GitCommit

  /**
   * Gets the HEAD commit hash.
   */
  getHead(): string | null

  /**
   * Gets the current branch name.
   */
  getCurrentBranch(): string | null

  /**
   * Checks whether the index differs from HEAD, in the whole index or only in the named paths.
   *
   * Paths are relative to the client's working directory, written with `/`, and matched by
   * Git; a directory covers everything under it. Left out, the whole index counts; an empty
   * list names nothing and answers false. When Git cannot answer (outside a repository, a path
   * outside it), the answer is true.
   *
   * @param files - Paths to limit the check to
   * @returns True if a named path, or any path when none are named, is staged with a change
   * @throws {Error} When a path holds a character the client refuses, as `stage` does
   */
  hasStagedChanges(files?: readonly string[]): boolean

  /**
   * Checks if there are unstaged changes.
   */
  hasUnstagedChanges(): boolean

  /**
   * Sets aside everything staged outside the kept paths, until the answer's `restore` puts it
   * back. Paths are relative to the client's working directory and matched by Git; an empty
   * list keeps nothing. A file under the Git directory records the snapshot until then, and
   * what an earlier run left set aside is put back first.
   *
   * @param options - The paths kept
   * @returns The snapshot, or null when nothing was set aside, what was recovered, and the way to put it back
   * @throws {Error} During a merge, rebase, cherry-pick, revert or bisect with something to set
   *   aside, for a path marked skip-worktree or assume-unchanged, or when Git refuses
   */
  setAsideStaged(options: Omit<SetAsideStagedOptions, 'cwd' | 'timeout'>): StagedSetAside

  /**
   * Puts back what a lost run left set aside, where the index still holds what HEAD held then.
   *
   * @returns The paths put back and the paths left as they are, or null when nothing was left
   * @throws {Error} When the snapshot's file or its trees cannot be read
   */
  recoverStaged(): RestoreOutcome | null

  /**
   * Discards uncommitted changes to tracked files.
   *
   * **Warning:** Destructive operation: discarded changes cannot be recovered.
   */
  discardChanges(options?: Omit<DiscardChangesOptions, 'cwd'>): boolean

  /**
   * Discards all changes and unstages all files.
   *
   * **Warning:** Destructive operation: discarded changes cannot be recovered.
   */
  discardAllChanges(): boolean

  /**
   * Checks if there are untracked files.
   */
  hasUntrackedFiles(): boolean

  /**
   * Gets the full repository status.
   */
  getStatus(): RepositoryStatus

  /**
   * Checks if the working tree is clean.
   */
  isClean(): boolean

  /**
   * Checks if this is a git repository.
   */
  isGitRepository(): boolean

  /**
   * Gets the repository root.
   */
  getRepositoryRoot(): string | null

  /**
   * Gets the HEAD hash.
   */
  getHeadHash(): string | null

  /**
   * Gets the short HEAD hash.
   */
  getHeadShortHash(): string | null

  /**
   * Checks if there are merge conflicts.
   */
  hasConflicts(): boolean

  /**
   * Gets the number of commits ahead of upstream.
   */
  getAheadCount(): number

  /**
   * Gets the number of commits behind upstream.
   */
  getBehindCount(): number

  /**
   * Checks if push is needed.
   */
  needsPush(): boolean

  /**
   * Checks if pull is needed.
   */
  needsPull(): boolean

  /**
   * Gets staged file paths.
   */
  getStagedFiles(): readonly string[]

  /**
   * Gets modified file paths.
   */
  getModifiedFiles(): readonly string[]

  /**
   * Gets untracked file paths.
   */
  getUntrackedFiles(): readonly string[]

  /**
   * Gets the current git operation state.
   *
   * Detects if git is in the middle of an incomplete operation such as
   * a rebase or merge.
   */
  getOperationState(): GitOperationState

  /**
   * Checks if an operation (rebase, merge) is in progress.
   */
  isOperationInProgress(): boolean

  /**
   * Gets all refs (branches, tags, remotes).
   */
  getRefs(): readonly GitRef[]

  /**
   * Gets local branches.
   */
  getBranches(): readonly GitRef[]

  /**
   * Gets remote tracking branches.
   */
  getRemoteBranches(remote?: string): readonly GitRef[]

  /**
   * Fetches from remote.
   */
  fetch(remote?: string, options?: GitFetchOptions): boolean

  /**
   * Pulls from remote.
   */
  pull(remote?: string, branch?: string): boolean

  /**
   * Pushes to remote.
   */
  push(remote?: string, branch?: string, options?: GitPushOptions): boolean

  /**
   * Gets the URL of a remote.
   *
   * @param remoteName - Name of the remote (defaults to 'origin')
   * @returns The remote URL, or null if not found
   */
  getRemoteUrl(remoteName?: string): string | null
}

/**
 * Default git client configuration.
 */
export const DEFAULT_GIT_CLIENT_CONFIG: Required<Omit<GitClientConfig, 'cwd'>> & Pick<GitCommandOptions, 'cwd'> = {
  cwd: /*#__PURE__*/ process.cwd(),
  timeout: 30000,
  throwOnError: true,
}

/**
 * Creates a git client for a specific working directory.
 *
 * @param config - Client configuration
 * @returns GitClient instance
 *
 * @example Create a git client for a repository
 * const git = createGitClient({ cwd: '/path/to/repo' })
 * const status = git.getStatus()
 * const commits = git.getCommitsSince('v1.0.0')
 */
export function createGitClient(config: GitClientConfig = {}): GitClient {
  const cwd = config.cwd ?? process.cwd()
  const timeout = config.timeout ?? DEFAULT_GIT_CLIENT_CONFIG.timeout

  const opts = { cwd, timeout }

  return {
    cwd,
    timeout,

    getCommitLog: (options) => getCommitLog({ ...opts, ...options }),
    getCommitsBetween: (from, to, options) => getCommitsBetween(from, to, { ...opts, ...options }),
    getCommitsSince: (since, options) => getCommitsSince(since, { ...opts, ...options }),
    getCommit: (hash) => getCommit(hash, opts),
    commitExists: (hash) => commitExists(hash, opts),
    commitReachableFromHead: (hash) => commitReachableFromHead(hash, opts),

    getChangedFilesBetween: (base, head) => getChangedFilesBetween(base, head, opts),
    getChangedFilesBetweenWithStatus: (base, head) => getChangedFilesBetweenWithStatus(base, head, opts),
    getCommitWithFiles: (hash) => getCommitWithFiles(hash, opts),

    getTags: (options) => getTags({ ...opts, ...options }),
    getTag: (name) => getTag(name, opts),
    createTag: (name, options) => createTag(name, { ...opts, ...options }),
    deleteTag: (name) => deleteTag(name, opts),
    tagExists: (name) => tagExists(name, opts),
    getLatestTag: (options) => getLatestTag({ ...opts, ...options }),
    getTagsForPackage: (packageName, options) => getTagsForPackage(packageName, { ...opts, ...options }),
    pushTag: (name, remote) => pushTag(name, remote, opts),

    createCommit: (message, options) => commit(message, { ...opts, ...options }),
    stage: (files, options) => stage(files, { ...opts, ...options }),
    unstage: (files) => unstage(files, opts),
    stageAll: () => stageAll(opts),
    amendCommit: (message, options) => amendCommit(message, { ...opts, ...options }),
    createEmptyCommit: (message, options) => createEmptyCommit(message, { ...opts, ...options }),
    getHead: () => getHead(opts),
    getCurrentBranch: () => getCurrentBranch(opts),
    hasStagedChanges: (files) => hasStagedChanges({ ...opts, files }),
    hasUnstagedChanges: () => hasUnstagedChanges(opts),
    setAsideStaged: (options) => setAsideStaged({ ...opts, ...options }),
    recoverStaged: () => recoverStaged(opts),
    discardChanges: (options) => discardChanges({ ...opts, ...options }),
    discardAllChanges: () => discardAllChanges(opts),
    hasUntrackedFiles: () => hasUntrackedFiles(opts),

    getStatus: () => getStatus(opts),
    isClean: () => isClean(opts),
    isGitRepository: () => isGitRepository(opts),
    getRepositoryRoot: () => getRepositoryRoot(opts),
    getHeadHash: () => getHeadHash(opts),
    getHeadShortHash: () => getHeadShortHash(opts),
    hasConflicts: () => hasConflicts(opts),
    getAheadCount: () => getAheadCount(opts),
    getBehindCount: () => getBehindCount(opts),
    needsPush: () => needsPush(opts),
    needsPull: () => needsPull(opts),
    getStagedFiles: () => getStagedFiles(opts),
    getModifiedFiles: () => getModifiedFiles(opts),
    getUntrackedFiles: () => getUntrackedFiles(opts),

    getOperationState: () => getOperationState(opts),
    isOperationInProgress: () => isOperationInProgress(opts),

    getRefs: () => getRefs(opts),
    getBranches: () => getBranches(opts),
    getRemoteBranches: (remote) => getRemoteBranches(opts, remote),
    fetch: (remote, options) => fetch(opts, remote, options),
    pull: (remote, branch) => pull(opts, remote, branch),
    push: (remote, branch, options) => push(opts, remote, branch, options),
    getRemoteUrl: (remoteName) => getRemoteUrl(opts, remoteName),
  }
}
