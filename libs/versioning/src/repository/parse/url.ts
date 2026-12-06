import type { DeclaredHosts } from '@hyperfrontend/forge/hosts'
import type { RepositoryPlatform } from '../models/platform'
import type { RepositoryConfig } from '../models/repository-config'
import { baseOf, parseRemote } from '@hyperfrontend/forge/address'
import { hostOf, repositoryAt } from '@hyperfrontend/forge/hosts'
import { createRepositoryConfig } from '../models/repository-config'

/**
 * Parsed repository information extracted from a git URL.
 */
export interface ParsedRepository {
  /**
   * Detected platform type.
   */
  readonly platform: RepositoryPlatform

  /**
   * Base URL for the repository (without trailing slashes or .git suffix).
   *
   * @example
   * - GitHub: `"https://github.com/owner/repo"`
   * - GitLab: `"https://gitlab.com/group/project"`
   * - Azure DevOps: `"https://dev.azure.com/org/project/_git/repo"`
   */
  readonly baseUrl: string
}

/**
 * Parses a git URL and extracts platform and base URL.
 *
 * Supports multiple URL formats:
 * - `https://github.com/owner/repo`
 * - `https://github.com/owner/repo.git`
 * - `git+https://github.com/owner/repo.git`
 * - `git://github.com/owner/repo.git`
 * - `git@github.com:owner/repo.git` (SSH format)
 * - `ssh://git@github.com/owner/repo.git`
 *
 * Handles self-hosted instances by detecting platform from hostname:
 * - `github.mycompany.com` → `github`
 * - `gitlab.internal.com` → `gitlab`
 *
 * Handles Azure DevOps URL formats:
 * - `https://dev.azure.com/org/project/_git/repo`
 * - `https://org.visualstudio.com/project/_git/repo`
 *
 * A port is read for what it is. The port of an HTTP URL is part of the base URL. The port of an
 * `ssh://` URL is SSH's own, so the base URL is `https` on the default port.
 *
 * A host whose name says nothing, such as a Forge instance or a Forgejo on a neutral hostname, is known when it is declared.
 * A URL on a host no platform claims and nobody declared still parses, with the platform `unknown`.
 *
 * @param gitUrl - Git repository URL in any supported format
 * @param hosts - Hosts the caller knows, by hostname in lower case, which a name alone would not reveal
 * @returns Parsed repository info with platform and base URL, or null if parsing fails
 *
 * @example Parsing various git URL formats
 * ```typescript
 * // GitHub HTTPS
 * parseRepositoryUrl('https://github.com/owner/repo')
 * // → { platform: 'github', baseUrl: 'https://github.com/owner/repo' }
 *
 * // SSH format
 * parseRepositoryUrl('git@github.com:owner/repo.git')
 * // → { platform: 'github', baseUrl: 'https://github.com/owner/repo' }
 *
 * // Azure DevOps
 * parseRepositoryUrl('https://dev.azure.com/org/proj/_git/repo')
 * // → { platform: 'azure-devops', baseUrl: 'https://dev.azure.com/org/proj/_git/repo' }
 *
 * // Self-hosted GitLab
 * parseRepositoryUrl('https://gitlab.mycompany.com/team/project')
 * // → { platform: 'gitlab', baseUrl: 'https://gitlab.mycompany.com/team/project' }
 * ```
 *
 * @example Ports, over HTTP and over SSH
 * ```typescript
 * parseRepositoryUrl('https://gitlab.mycompany.com:8443/team/project.git')
 * // → { platform: 'gitlab', baseUrl: 'https://gitlab.mycompany.com:8443/team/project' }
 *
 * parseRepositoryUrl('ssh://git@gitlab.mycompany.com:2222/team/project.git')
 * // → { platform: 'gitlab', baseUrl: 'https://gitlab.mycompany.com/team/project' }
 * ```
 *
 * @example A Forge instance, which only a declaration names, with its web origin
 * ```typescript
 * const hosts = { 'git.example.com': { kind: 'forge', origin: 'http://git.example.com:8080' } } as const
 *
 * parseRepositoryUrl('git@git.example.com:team/project.git', hosts)
 * // → { platform: 'forge', baseUrl: 'http://git.example.com:8080/team/project' }
 *
 * parseRepositoryUrl('git@git.example.com:team/project.git')
 * // → { platform: 'unknown', baseUrl: 'https://git.example.com/team/project' }
 * ```
 */
export function parseRepositoryUrl(gitUrl: string, hosts?: DeclaredHosts): ParsedRepository | null {
  if (!gitUrl || typeof gitUrl !== 'string') {
    return null
  }

  const remote = parseRemote(gitUrl)
  if (remote === null) {
    return null
  }

  const platform = hostOf(remote.hostname, hosts)
  if (platform === null) {
    return { platform: 'unknown', baseUrl: baseOf(remote) }
  }

  // why: a platform that claims the host and refuses the path, as Azure DevOps does without a repository, leaves the URL unparsed
  const repository = repositoryAt(gitUrl, hosts)
  return repository === null ? null : { platform, baseUrl: repository.base }
}

/**
 * Creates a RepositoryConfig from a git URL.
 *
 * This is a convenience function that combines `parseRepositoryUrl` with
 * `createRepositoryConfig` to produce a ready-to-use configuration.
 *
 * @param gitUrl - Git repository URL in any supported format
 * @param hosts - Hosts the caller knows, by hostname in lower case, which a name alone would not reveal
 * @returns RepositoryConfig or null if URL cannot be parsed
 *
 * @example Creating config from git URLs
 * ```typescript
 * const config = createRepositoryConfigFromUrl('https://github.com/owner/repo'))
 * // → { platform: 'github', baseUrl: 'https://github.com/owner/repo' }
 *
 * const config = createRepositoryConfigFromUrl('git@gitlab.com:group/project.git')
 * // → { platform: 'gitlab', baseUrl: 'https://gitlab.com/group/project' }
 * ```
 *
 * @example A self-managed Forgejo whose hostname does not carry the word
 * ```typescript
 * createRepositoryConfigFromUrl('https://code.example.com/team/project.git', { 'code.example.com': { kind: 'forgejo' } })
 * // → { platform: 'forgejo', baseUrl: 'https://code.example.com/team/project' }
 *
 * createRepositoryConfigFromUrl('https://code.example.com/team/project.git')
 * // → null
 * ```
 */
export function createRepositoryConfigFromUrl(gitUrl: string, hosts?: DeclaredHosts): RepositoryConfig | null {
  const parsed = parseRepositoryUrl(gitUrl, hosts)

  if (!parsed) {
    return null
  }

  if (parsed.platform === 'unknown') {
    return null
  }

  return createRepositoryConfig({
    platform: parsed.platform,
    baseUrl: parsed.baseUrl,
  })
}
