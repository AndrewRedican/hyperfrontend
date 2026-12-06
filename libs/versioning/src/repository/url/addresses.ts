import type { FileTarget, WebAddresses } from '@hyperfrontend/forge/address'
import type { RepositoryConfig } from '../models/repository-config'
import { customAddresses } from '@hyperfrontend/forge/address'
import { addressesOf, isKnownHost, SCHEMES } from '@hyperfrontend/forge/hosts'

/**
 * Answers the addresses of a repository's pages, written the way its platform writes them.
 * The base URL is kept exactly as the configuration holds it, so every address starts with it.
 *
 * @param repository - Repository configuration containing platform and base URL
 * @returns The addresses of the repository, or null for a `custom` or an `unknown` platform, which has no built-in addresses
 *
 * @example Writing more than one address of the same repository
 * ```typescript
 * const addresses = addressesFor({ platform: 'gitlab', baseUrl: 'https://gitlab.com/group/project' })
 *
 * addresses?.commit('abc1234') // => 'https://gitlab.com/group/project/-/commit/abc1234'
 * addresses?.changeRequest('42') // => 'https://gitlab.com/group/project/-/merge_requests/42'
 *
 * addressesFor({ platform: 'unknown', baseUrl: 'https://git.example.com/team/project' }) // => null
 * ```
 */
export function addressesFor(repository: RepositoryConfig): WebAddresses | null {
  const { platform, baseUrl } = repository
  if (!isKnownHost(platform)) {
    return null
  }
  // how: the origin and the path are read from the base URL, and the platform the configuration names decides who writes the addresses
  const { host, path, base } = customAddresses({ base: baseUrl, numbering: SCHEMES[platform].numbering }, {}).repository
  return addressesOf({ host: { ...host, kind: platform }, path, base })
}

/**
 * Creates the URL of one commit's page.
 *
 * @param repository - Repository configuration containing platform and base URL
 * @param hash - Full or abbreviated commit hash
 * @returns The commit URL, or null when the platform has no built-in commit page
 *
 * @example Linking a commit on two platforms
 * ```typescript
 * createCommitUrl({ platform: 'github', baseUrl: 'https://github.com/owner/repo' }, 'abc1234')
 * // => 'https://github.com/owner/repo/commit/abc1234'
 *
 * createCommitUrl({ platform: 'bitbucket', baseUrl: 'https://bitbucket.org/owner/repo' }, 'abc1234')
 * // => 'https://bitbucket.org/owner/repo/commits/abc1234'
 * ```
 */
export function createCommitUrl(repository: RepositoryConfig, hash: string): string | null {
  return addressesFor(repository)?.commit(hash) ?? null
}

/**
 * Creates the URL of one issue's page.
 *
 * @param repository - Repository configuration containing platform and base URL
 * @param id - The issue's number, or its id on a platform that does not number issues
 * @returns The issue URL, or null when the platform has no built-in issue page
 *
 * @example Linking an issue, and a platform without a built-in issue page
 * ```typescript
 * createIssueUrl({ platform: 'gitlab', baseUrl: 'https://gitlab.com/group/project' }, 42)
 * // => 'https://gitlab.com/group/project/-/issues/42'
 *
 * createIssueUrl({ platform: 'azure-devops', baseUrl: 'https://dev.azure.com/org/project/_git/repo' }, 42)
 * // => null
 * ```
 */
export function createIssueUrl(repository: RepositoryConfig, id: number | string): string | null {
  return addressesFor(repository)?.issue(`${id}`) ?? null
}

/**
 * Creates the URL of the page that shows a file at a point in the repository's history.
 *
 * @param repository - Repository configuration containing platform and base URL
 * @param target - The file's path, the revision it is read at, and optionally the lines to point at
 * @returns The file URL, or null when the platform has no built-in file page for that revision
 *
 * @example Linking a file on the default branch, and lines of a file at a tag
 * ```typescript
 * const repository = { platform: 'github', baseUrl: 'https://github.com/owner/repo' } as const
 *
 * createFileUrl(repository, { revision: { kind: 'default' }, path: 'LICENSE' })
 * // => 'https://github.com/owner/repo/blob/HEAD/LICENSE'
 *
 * createFileUrl(repository, { revision: { kind: 'tag', name: 'v1.2.0' }, path: 'src/index.ts', lines: { from: 3, to: 9 } })
 * // => 'https://github.com/owner/repo/blob/v1.2.0/src/index.ts#L3-L9'
 * ```
 */
export function createFileUrl(repository: RepositoryConfig, target: FileTarget): string | null {
  return addressesFor(repository)?.file(target) ?? null
}
