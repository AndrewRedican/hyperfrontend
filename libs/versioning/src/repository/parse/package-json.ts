import type { RepositoryConfig } from '../models/repository-config'
import { fromPackageShorthand } from '@hyperfrontend/forge/hosts'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createRepositoryConfigFromUrl, parseRepositoryUrl } from './url'

/**
 * Repository field formats from package.json.
 *
 * Package.json supports multiple formats for the repository field:
 * - Shorthand: `"github:owner/repo"`
 * - URL string: `"https://github.com/owner/repo"`
 * - Object: `{ "type": "git", "url": "..." }`
 */
export interface PackageJsonRepository {
  /**
   * Repository type (typically "git").
   */
  readonly type?: string

  /**
   * Repository URL.
   */
  readonly url: string

  /**
   * Directory within the repository (for monorepos).
   */
  readonly directory?: string
}

/**
 * Minimal package.json structure for repository inference.
 */
export interface PackageJsonForRepository {
  /**
   * Repository field - can be a string or object.
   */
  readonly repository?: string | PackageJsonRepository
}

/**
 * Infers repository configuration from package.json content.
 *
 * Handles multiple formats:
 * - Shorthand: `"github:owner/repo"`, `"gitlab:group/project"`, `"bitbucket:team/repo"`
 * - Bare shorthand: `"owner/repo"` (defaults to GitHub)
 * - URL string: `"https://github.com/owner/repo"`
 * - Object with URL: `{ "type": "git", "url": "https://..." }`
 *
 * @param packageJsonContent - Raw JSON string content of package.json
 * @returns RepositoryConfig or null if repository cannot be inferred
 *
 * @example Inferring repository from package.json content
 * ```typescript
 * // Shorthand format
 * inferRepositoryFromPackageJson('{"repository": "github:owner/repo"}')
 * // → { platform: 'github', baseUrl: 'https://github.com/owner/repo' }
 *
 * // URL string
 * inferRepositoryFromPackageJson('{"repository": "https://github.com/owner/repo"}')
 * // → { platform: 'github', baseUrl: 'https://github.com/owner/repo' }
 *
 * // Object format
 * inferRepositoryFromPackageJson('{"repository": {"type": "git", "url": "https://github.com/owner/repo"}}')
 * // → { platform: 'github', baseUrl: 'https://github.com/owner/repo' }
 *
 * // Bare shorthand (defaults to GitHub)
 * inferRepositoryFromPackageJson('{"repository": "owner/repo"}')
 * // → { platform: 'github', baseUrl: 'https://github.com/owner/repo' }
 * ```
 */
export function inferRepositoryFromPackageJson(packageJsonContent: string): RepositoryConfig | null {
  if (!packageJsonContent || typeof packageJsonContent !== 'string') {
    return null
  }

  let packageJson: PackageJsonForRepository
  try {
    packageJson = parse(packageJsonContent)
  } catch {
    return null
  }

  return inferRepositoryFromPackageJsonObject(packageJson)
}

/**
 * Infers repository configuration from a parsed package.json object.
 *
 * This is useful when you already have the parsed object.
 *
 * @param packageJson - Parsed package.json object
 * @returns RepositoryConfig or null if repository cannot be inferred
 *
 * @example Inferring repository from parsed object
 * ```typescript
 * const pkg = { repository: 'github:owner/repo' }
 * inferRepositoryFromPackageJsonObject(pkg)
 * // → { platform: 'github', baseUrl: 'https://github.com/owner/repo' }
 * ```
 */
export function inferRepositoryFromPackageJsonObject(packageJson: PackageJsonForRepository): RepositoryConfig | null {
  const { repository } = packageJson

  if (!repository) {
    return null
  }

  if (typeof repository === 'string') {
    return parseRepositoryString(repository)
  }

  if (typeof repository === 'object' && repository.url) {
    return createRepositoryConfigFromUrl(repository.url)
  }

  return null
}

/**
 * Parses a repository string (shorthand or URL).
 *
 * Shorthand is npm's: `github:owner/repo`, `gitlab:`, `bitbucket:` and `gist:` by their prefix,
 * and a bare `owner/repo` as GitHub's.
 *
 * @param repoString - Repository string from package.json
 * @returns RepositoryConfig or null
 *
 * @internal
 */
function parseRepositoryString(repoString: string): RepositoryConfig | null {
  return createRepositoryConfigFromUrl(fromPackageShorthand(repoString) ?? repoString)
}

/**
 * Extracts the repository URL from package.json content.
 *
 * Unlike `inferRepositoryFromPackageJson`, this returns just the URL string
 * without creating a RepositoryConfig. Useful when you need the raw URL.
 *
 * @param packageJsonContent - Raw JSON string content of package.json
 * @returns Repository URL string or null if not found
 *
 * @example Extracting raw repository URL
 * ```typescript
 * extractRepositoryUrl('{"repository": {"url": "https://github.com/owner/repo"}}')
 * // → 'https://github.com/owner/repo'
 *
 * extractRepositoryUrl('{"repository": "github:owner/repo"}')
 * // → null (shorthand is not a URL)
 * ```
 */
export function extractRepositoryUrl(packageJsonContent: string): string | null {
  if (!packageJsonContent || typeof packageJsonContent !== 'string') {
    return null
  }

  let packageJson: PackageJsonForRepository
  try {
    packageJson = parse(packageJsonContent)
  } catch {
    return null
  }

  const { repository } = packageJson

  if (!repository) {
    return null
  }

  if (typeof repository === 'string') {
    if (repository.includes('://') || repository.startsWith('git@')) {
      const parsed = parseRepositoryUrl(repository)
      return parsed && parsed.platform !== 'unknown' ? parsed.baseUrl : null
    }
    const config = parseRepositoryString(repository)
    return config ? config.baseUrl : null
  }

  if (typeof repository === 'object' && repository.url) {
    const parsed = parseRepositoryUrl(repository.url)
    return parsed && parsed.platform !== 'unknown' ? parsed.baseUrl : null
  }

  return null
}
