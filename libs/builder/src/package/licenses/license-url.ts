import type { PackageJson } from '../../models'
import { parseRepositoryUrl } from '@hyperfrontend/versioning/repository/parse'
import { createFileUrl } from '@hyperfrontend/versioning/repository/url'

const extractRepositoryUrl = (repository: PackageJson['repository']): string | null => {
  if (typeof repository === 'string') return repository
  if (repository && typeof repository === 'object') return repository.url
  return null
}

/**
 * Derives a canonical license-file URL for a dependency from its `package.json`
 * `repository` field and the discovered LICENSE filename.
 *
 * Returns `null` for missing repository fields, unparseable URLs, and platforms
 * with no known page for a file on the default branch.
 *
 * @param repository - Source `package.json` `repository` field (string or object form).
 * @param licenseFileName - Filename of the LICENSE inside the upstream repo.
 * @returns Resolved license URL, or `null` when one cannot be derived.
 *
 * @example Resolving a GitHub LICENSE URL from a string-form repository field
 * ```typescript
 * const url = constructLicenseUrl('https://github.com/x/y.git', 'LICENSE')
 * // → 'https://github.com/x/y/blob/HEAD/LICENSE'
 * ```
 */
export const constructLicenseUrl = (repository: PackageJson['repository'], licenseFileName: string): string | null => {
  const url = extractRepositoryUrl(repository)
  if (!url) return null
  const parsed = parseRepositoryUrl(url)
  if (!parsed) return null
  return createFileUrl(parsed, { revision: { kind: 'default' }, path: licenseFileName })
}
