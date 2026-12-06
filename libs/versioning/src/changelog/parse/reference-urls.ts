import type { DeclaredHosts } from '@hyperfrontend/forge/hosts'
import type { IssueRef } from '../models/commit-ref'
import { parseRepositoryUrl } from '../../repository/parse/url'
import { addressesFor } from '../../repository/url/addresses'

/**
 * The links a changelog's references point at, for one repository.
 */
export interface ReferenceUrls {
  /**
   * Answers the URL of a commit's page.
   *
   * @param hash - The commit hash as the changelog wrote it
   * @returns The URL, or undefined when the repository's platform has no commit page to link
   */
  commit(hash: string): string | undefined

  /**
   * Answers the URL of an issue's or a pull request's page.
   *
   * @param number - The number the changelog wrote
   * @param type - Whether the wording around the number named a pull request
   * @returns The URL, or undefined when the repository's platform has no such page to link
   */
  reference(number: number, type: IssueRef['type']): string | undefined
}

// note: What a changelog parsed without a repository links its references to: nothing.
const NO_URLS: ReferenceUrls = { commit: () => undefined, reference: () => undefined }

/**
 * Answers how a changelog's commit, issue and pull request references are linked for the repository at a base URL.
 *
 * The platform is read from the base URL's hostname and writes its own shapes: a commit is `/commit/` on GitHub,
 * `/-/commit/` on GitLab and `/commits/` on Bitbucket. Where a platform counts issues and pull requests together, as GitHub does,
 * both link to the issue page; where it counts them apart, as GitLab does, a pull request links to its own page.
 * A base URL on a host no platform claims and nobody declared gets GitHub's shapes.
 *
 * @param baseUrl - The repository's base URL, or nothing for a changelog that names no repository
 * @param hosts - Hosts the caller knows, by hostname in lower case, which a name alone would not reveal
 * @returns The two link writers for that repository
 *
 * @example Linking the same references on two platforms
 * ```typescript
 * const onGitHub = referenceUrlsAt('https://github.com/owner/repo')
 * onGitHub.commit('abc1234') // => 'https://github.com/owner/repo/commit/abc1234'
 * onGitHub.reference(42, 'pull-request') // => 'https://github.com/owner/repo/issues/42'
 *
 * const onGitLab = referenceUrlsAt('https://gitlab.com/group/project')
 * onGitLab.commit('abc1234') // => 'https://gitlab.com/group/project/-/commit/abc1234'
 * onGitLab.reference(42, 'pull-request') // => 'https://gitlab.com/group/project/-/merge_requests/42'
 * ```
 */
export function referenceUrlsAt(baseUrl: string | undefined, hosts?: DeclaredHosts): ReferenceUrls {
  if (!baseUrl) {
    return NO_URLS
  }

  const addresses = addressesFor({ platform: parseRepositoryUrl(baseUrl, hosts)?.platform ?? 'unknown', baseUrl })
  if (addresses === null) {
    // why: a base URL on a host no platform claims keeps the shapes these links have always had
    return { commit: (hash) => `${baseUrl}/commit/${hash}`, reference: (number) => `${baseUrl}/issues/${number}` }
  }

  const countedApart = addresses.repository.host.numbering === 'separate'
  return {
    commit: (hash) => addresses.commit(hash) ?? undefined,
    reference: (number, type) =>
      (countedApart && type === 'pull-request' ? addresses.changeRequest(`${number}`) : addresses.issue(`${number}`)) ?? undefined,
  }
}
