import type { FlowConfig } from '@hyperfrontend/versioning/flow/models'

/** What a `version-check` target configures: how commits are attributed to the project, and whether the check stands down on a version commit. */
export interface VersionCheckExecutorOptions {
  /**
   * Scope filtering configuration for commit classification and changelog generation.
   *
   * Controls how commits are filtered and classified for this project:
   * - `strategy`: Filtering strategy ('hybrid', 'scope-only', 'file-only', 'inferred')
   * - `includeScopes`: Additional scopes to always include
   * - `excludeScopes`: Scopes to exclude even if files match
   * - `trackDependencyChanges`: Include dependency commits as indirect
   * - `infrastructure`: Infrastructure path and scope tracking
   */
  scopeFiltering?: FlowConfig['scopeFiltering']
  /**
   * Upper bound on the commit window the flow analyzes for bumps and changelogs.
   *
   * @default 500
   */
  maxCommitFallback?: FlowConfig['maxCommitFallback']
  /**
   * Pass without checking when the head commit is this project's own version commit.
   *
   * @default true
   */
  skipIfVersionCommit?: boolean
  /**
   * Enable verbose output for debugging. Shows additional details about validation.
   *
   * @default false
   */
  verbose?: boolean
  /**
   * Suppress all non-error output.
   *
   * @default false
   */
  quiet?: boolean
  /**
   * Repository resolution for changelog compare URLs.
   *
   * - `'disabled'`: No compare URLs generated
   * - `'inferred'`: Auto-detect from the project's package.json or git remote
   * - Object: Fine-grained control with mode and options, among them `hosts` for hosts whose names do not say what they run
   *
   * When unset, the repository the workspace's root manifest states is used, and where it
   * states none the repository is inferred.
   */
  repository?: FlowConfig['repository']
}
