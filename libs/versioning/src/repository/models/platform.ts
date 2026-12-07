import type { KnownHost } from '@hyperfrontend/forge/hosts'
import { hostOf, HOSTNAMES, isKnownHost } from '@hyperfrontend/forge/hosts'

/**
 * A git hosting platform whose addresses are built in: GitHub, GitLab, Bitbucket, Azure DevOps, Forgejo (Codeberg is an instance) and Forge.
 *
 * Each platform writes a compare link its own way:
 * - `github`, `forgejo`, `forge`: `{baseUrl}/compare/{fromCommit}...{toCommit}`
 * - `gitlab`: `{baseUrl}/-/compare/{fromCommit}...{toCommit}`
 * - `bitbucket`: `{baseUrl}/compare/{toCommit}..{fromCommit}` (reversed order)
 * - `azure-devops`: `{baseUrl}/compare?version=GT{toCommit}&compareVersion=GT{fromCommit}`
 */
export type KnownPlatform = KnownHost

/**
 * Platform identifier.
 *
 * - Known platforms have built-in compare URL formatters
 * - `custom` requires a custom `formatCompareUrl` function
 * - `unknown` indicates platform could not be determined (no URL generation)
 */
export type RepositoryPlatform = KnownPlatform | 'custom' | 'unknown'

/**
 * Checks if a platform identifier is a known platform with built-in support.
 *
 * @param platform - Platform identifier to check
 * @returns True if the platform is a known platform
 *
 * @example Checking if platform has built-in support
 * ```typescript
 * isKnownPlatform('github')     // true
 * isKnownPlatform('forgejo')    // true
 * isKnownPlatform('custom')     // false
 * isKnownPlatform('unknown')    // false
 * ```
 */
export function isKnownPlatform(platform: RepositoryPlatform): platform is KnownPlatform {
  return isKnownHost(platform)
}

/**
 * Known platform hostnames mapped to their platform type.
 * Used for automatic platform detection from repository URLs.
 *
 * Holds the hostnames a platform owns outright, such as `github.com` and `codeberg.org`.
 * A self-hosted instance is recognised by `detectPlatformFromHostname`, from the platform's word in its hostname.
 */
export const PLATFORM_HOSTNAMES: ReadonlyMap<string, KnownPlatform> = HOSTNAMES

/**
 * Detects platform from a hostname.
 *
 * First checks for exact match in known platforms, then applies heuristics
 * for self-hosted instances (e.g., `github.company.com` → `github`).
 *
 * @param hostname - Hostname to detect platform from (e.g., "github.com")
 * @returns Detected platform or 'unknown' if not recognized
 *
 * @example Detecting platform from hostname
 * ```typescript
 * detectPlatformFromHostname('github.com')           // 'github'
 * detectPlatformFromHostname('gitlab.mycompany.com') // 'gitlab'
 * detectPlatformFromHostname('codeberg.org')         // 'forgejo'
 * detectPlatformFromHostname('custom-git.internal')  // 'unknown'
 * ```
 */
export function detectPlatformFromHostname(hostname: string): RepositoryPlatform {
  return hostOf(hostname) ?? 'unknown'
}
