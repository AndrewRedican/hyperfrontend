import type { Revision } from '@hyperfrontend/forge/address'
import type { RepositoryPlatform } from '../models/platform'
import type { RepositoryConfig } from '../models/repository-config'
import { addressesFor } from './addresses'

/**
 * Options for creating a compare URL.
 */
export interface CreateCompareUrlOptions {
  /**
   * Repository configuration containing platform and base URL.
   */
  readonly repository: RepositoryConfig

  /**
   * Source commit hash for comparison (older version).
   * Must be a full or abbreviated commit hash.
   */
  readonly fromCommit: string

  /**
   * Target commit hash for comparison (newer version).
   * Must be a full or abbreviated commit hash.
   */
  readonly toCommit: string
}

/**
 * Creates a platform-specific compare URL for viewing changes between two commits.
 *
 * Each platform has a different URL format:
 * - **GitHub**, **Forgejo**, **Forge**: `{baseUrl}/compare/{fromCommit}...{toCommit}` (three dots)
 * - **GitLab**: `{baseUrl}/-/compare/{fromCommit}...{toCommit}` (three dots, `/-/` prefix)
 * - **Bitbucket**: `{baseUrl}/compare/{toCommit}..{fromCommit}` (two dots, reversed order)
 * - **Azure DevOps**: `{baseUrl}/compare?version=GT{toCommit}&compareVersion=GT{fromCommit}` (query params)
 *
 * A character a URL cannot hold, such as a space or a `#`, is percent-encoded.
 *
 * For `custom` platforms, a `formatCompareUrl` function must be provided in the repository config.
 * For `unknown` platforms, returns `null`.
 *
 * @param options - Compare URL options including repository, fromCommit, and toCommit
 * @returns The compare URL string, or null if URL cannot be generated
 *
 * @example Creating platform-specific compare URLs
 * ```typescript
 * // GitHub
 * createCompareUrl({
 *   repository: { platform: 'github', baseUrl: 'https://github.com/owner/repo' },
 *   fromCommit: 'abc1234',
 *   toCommit: 'def5678'
 * })
 * // → 'https://github.com/owner/repo/compare/abc1234...def5678'
 *
 * // GitLab
 * createCompareUrl({
 *   repository: { platform: 'gitlab', baseUrl: 'https://gitlab.com/group/project' },
 *   fromCommit: 'abc1234',
 *   toCommit: 'def5678'
 * })
 * // → 'https://gitlab.com/group/project/-/compare/abc1234...def5678'
 *
 * // Bitbucket (reversed order)
 * createCompareUrl({
 *   repository: { platform: 'bitbucket', baseUrl: 'https://bitbucket.org/owner/repo' },
 *   fromCommit: 'abc1234',
 *   toCommit: 'def5678'
 * })
 * // → 'https://bitbucket.org/owner/repo/compare/def5678..abc1234'
 *
 * // Azure DevOps
 * createCompareUrl({
 *   repository: { platform: 'azure-devops', baseUrl: 'https://dev.azure.com/org/proj/_git/repo' },
 *   fromCommit: 'abc1234',
 *   toCommit: 'def5678'
 * })
 * // → 'https://dev.azure.com/org/proj/_git/repo/compare?version=GTdef5678&compareVersion=GTabc1234'
 *
 * // Custom formatter
 * createCompareUrl({
 *   repository: {
 *     platform: 'custom',
 *     baseUrl: 'https://my-git.internal/repo',
 *     formatCompareUrl: (from, to) => `https://my-git.internal/diff/${from}/${to}`
 *   },
 *   fromCommit: 'abc1234',
 *   toCommit: 'def5678'
 * })
 * // → 'https://my-git.internal/diff/abc1234/def5678'
 * ```
 */
export function createCompareUrl(options: CreateCompareUrlOptions): string | null {
  const { repository, fromCommit, toCommit } = options

  if (!repository || !fromCommit || !toCommit) {
    return null
  }

  if (repository.formatCompareUrl) {
    return repository.formatCompareUrl(fromCommit, toCommit)
  }

  const addresses = addressesFor(repository)
  if (addresses === null) {
    return null
  }

  return addresses.compare(sideOf(repository.platform, fromCommit), sideOf(repository.platform, toCommit))
}

/**
 * Describes one side of a comparison to the address model.
 *
 * @param platform - The platform the comparison is written for
 * @param commit - The side, as the caller gave it
 * @returns The side as a revision of the kind the platform's compare link is written with
 *
 * @internal
 */
function sideOf(platform: RepositoryPlatform, commit: string): Revision {
  // why: Azure DevOps marks each side of a compare link with its kind, and this function has always written the mark of a tag there
  return platform === 'azure-devops' ? { kind: 'tag', name: commit } : { kind: 'commit', id: commit }
}
