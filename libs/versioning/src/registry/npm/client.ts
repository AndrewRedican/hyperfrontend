import type { PackageInfo } from '../models/package-info'
import type { Registry, RegistryConfig } from '../models/registry'
import type { VersionInfo, Maintainer } from '../models/version-info'
import type { Cache } from './cache'
import { execFileSync } from 'node:child_process'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { shimCommand } from '@hyperfrontend/project-scope/core/process'
import { createRegistryUnavailableError } from '../models/registry-error'
import { createCache } from './cache'
import { classifyNpmError } from './classify-error'

/**
 * Optional authentication token used when accessing private registries.
 */
type RegistryAuthToken = {
  /** Optional authentication token for private registries */
  authToken?: string
}

/**
 * Resolved configuration: every required field plus the optional auth token.
 */
type ResolvedRegistryConfig = Required<Omit<RegistryConfig, 'authToken'>> & RegistryAuthToken

/**
 * Internal state for the npm registry client.
 */
interface NpmRegistryState {
  /** Resolved configuration settings */
  readonly config: ResolvedRegistryConfig
  /** Cache instance for storing results */
  readonly cache: Cache
}

/**
 * Raw maintainer data from npm registry response.
 */
interface RawMaintainer {
  /** Maintainer name */
  name?: string
  /** Maintainer email address */
  email?: string
}

/**
 * Raw repository data from npm registry response.
 */
interface RawRepository {
  /** Repository URL */
  url?: string
  /** Repository type (e.g., 'git') */
  type?: string
}

/**
 * Creates an npm registry client.
 *
 * @param config - Registry configuration
 * @returns A Registry implementation for npm
 *
 * @example Creating an npm registry client
 * const registry = createNpmRegistry()
 * const version = await registry.getLatestVersion('@hyperfrontend/utils')
 */
export function createNpmRegistry(config: RegistryConfig = {}): Registry {
  const state: NpmRegistryState = {
    config: {
      url: config.url ?? 'https://registry.npmjs.org',
      timeout: config.timeout ?? 10000,
      cacheTtl: config.cacheTtl ?? 60000,
      authToken: config.authToken,
    },
    cache: createCache(config.cacheTtl ?? 60000),
  }

  return {
    name: 'npm',
    url: state.config.url,

    getLatestVersion: (packageName) => getLatestVersion(state, packageName),
    isVersionPublished: (packageName, version) => isVersionPublished(state, packageName, version),
    getPackageInfo: (packageName) => getPackageInfo(state, packageName),
    getVersionInfo: (packageName, version) => getVersionInfo(state, packageName, version),
    listVersions: (packageName) => listVersions(state, packageName),
  }
}

/** Node's own output limit for a child, kept for the queries whose answer is one value or one list. */
const DEFAULT_MAX_BUFFER = 1024 * 1024

/**
 * The version npm publishes on its own under a name whose first version was staged: a stub that holds the name and carries no
 * release, and what `latest` names until a real version is out.
 */
const STAGE_PLACEHOLDER = '0.0.0-stage'

/**
 * Runs `npm view` with the registry's timeout and returns what it prints.
 *
 * The log level is pinned on the command line, which outranks the environment
 * and every `.npmrc`. Under `loglevel=silent` (as `npm run -s` hands to every
 * child) npm still fails a missing package but prints no E404, and
 * {@link classifyNpmError} can tell absence only by that text.
 *
 * @param state - The registry's configuration and cache
 * @param args - The arguments after `npm view`, already escaped
 * @param maxBuffer - The most output accepted, in bytes
 * @returns The standard output
 */
function npmView(state: NpmRegistryState, args: readonly string[], maxBuffer: number): string {
  const npm = shimCommand('npm', ['view', ...args, '--loglevel=error'])
  return execFileSync(npm.file, npm.args, {
    encoding: 'utf-8',
    timeout: state.config.timeout,
    stdio: ['pipe', 'pipe', 'pipe'],
    shell: npm.shell,
    maxBuffer,
  })
}

/**
 * Gets the latest published version of a package. A name that holds only npm's staging placeholder has published nothing, so its
 * next release is its first.
 *
 * @param state - Internal registry client state
 * @param packageName - Name of the package to query
 * @returns The latest version string, or null if not found
 */
async function getLatestVersion(state: NpmRegistryState, packageName: string): Promise<string | null> {
  const cacheKey = `latest:${packageName}`
  const cached = state.cache.get<string | null>(cacheKey)
  if (cached !== undefined) return cached

  try {
    const safeName = escapePackageName(packageName)
    const result = npmView(state, [safeName, 'version'], DEFAULT_MAX_BUFFER).trim()

    const version = result === STAGE_PLACEHOLDER ? null : result || null
    state.cache.set(cacheKey, version)
    return version
  } catch (error) {
    rejectWhenUnavailable(packageName, 'getLatestVersion', error)
    state.cache.set(cacheKey, null)
    return null
  }
}

/**
 * Rethrows a lookup failure unless the registry proved the package is absent.
 *
 * An absent package is an answer and the caller reports it through its normal
 * return value. Anything else means the registry did not answer, and no release
 * decision may rest on a guess, so the run stops.
 *
 * @param packageName - Package the lookup was for
 * @param operation - Client operation that failed
 * @param error - The error thrown by the invocation
 * @throws {Error} A {@link RegistryUnavailableError} when the registry did not answer
 */
function rejectWhenUnavailable(packageName: string, operation: string, error: unknown): void {
  const failure = classifyNpmError(error)

  if (failure.kind === 'absent') return

  throw createRegistryUnavailableError({
    registry: 'npm',
    packageName,
    operation,
    reason: failure.reason,
    detail: failure.detail,
  })
}

/**
 * Checks if a specific version is published.
 *
 * @param state - Internal registry client state
 * @param packageName - Name of the package to check
 * @param version - Semver version string to verify
 * @returns True if the version is published
 */
async function isVersionPublished(state: NpmRegistryState, packageName: string, version: string): Promise<boolean> {
  const cacheKey = `published:${packageName}@${version}`
  const cached = state.cache.get<boolean>(cacheKey)
  if (cached !== undefined) return cached

  try {
    const safeName = escapePackageName(packageName)
    const safeVersion = escapeVersion(version)
    const result = npmView(state, [`${safeName}@${safeVersion}`, 'version'], DEFAULT_MAX_BUFFER).trim()

    const published = result === version
    state.cache.set(cacheKey, published)
    return published
  } catch (error) {
    rejectWhenUnavailable(packageName, 'isVersionPublished', error)
    state.cache.set(cacheKey, false)
    return false
  }
}

/**
 * Gets full package information.
 *
 * @param state - Internal registry client state
 * @param packageName - Name of the package to query
 * @returns Package info, or null if not found
 */
async function getPackageInfo(state: NpmRegistryState, packageName: string): Promise<PackageInfo | null> {
  const cacheKey = `info:${packageName}`
  const cached = state.cache.get<PackageInfo | null>(cacheKey)
  if (cached !== undefined) return cached

  try {
    const safeName = escapePackageName(packageName)
    const result = npmView(state, [safeName, '--json'], 10 * 1024 * 1024)

    const data = parse(result)

    const info: PackageInfo = {
      name: data.name,
      description: data.description,
      latestVersion: data.version,
      versions: isArray(data.versions) ? data.versions : [data.version],
      license: data.license,
      repository: extractRepoUrl(data.repository),
      homepage: data.homepage,
      maintainers: (data.maintainers ?? []).map((m: RawMaintainer | string): Maintainer => {
        if (typeof m === 'string') {
          return { name: m }
        }
        return { name: m.name ?? '', email: m.email }
      }),
      keywords: data.keywords,
      lastModified: data.time?.modified,
    }

    state.cache.set(cacheKey, info)
    return info
  } catch (error) {
    rejectWhenUnavailable(packageName, 'getPackageInfo', error)
    state.cache.set(cacheKey, null)
    return null
  }
}

/**
 * Gets version-specific information.
 *
 * @param state - Internal registry client state
 * @param packageName - Name of the package to query
 * @param version - Semver version string to look up
 * @returns Version info, or null if not found
 */
async function getVersionInfo(state: NpmRegistryState, packageName: string, version: string): Promise<VersionInfo | null> {
  const cacheKey = `versionInfo:${packageName}@${version}`
  const cached = state.cache.get<VersionInfo | null>(cacheKey)
  if (cached !== undefined) return cached

  try {
    const safeName = escapePackageName(packageName)
    const safeVersion = escapeVersion(version)
    const result = npmView(state, [`${safeName}@${safeVersion}`, '--json'], 5 * 1024 * 1024)

    const data = parse(result)

    const info: VersionInfo = {
      version: data.version,
      publishedAt: data.time ?? createDate().toISOString(),
      tarball: data.dist?.tarball ?? '',
      integrity: data.dist?.integrity,
      dependencies: data.dependencies,
      devDependencies: data.devDependencies,
      peerDependencies: data.peerDependencies,
      optionalDependencies: data.optionalDependencies,
      engines: data.engines,
      nodeVersion: data._nodeVersion,
      npmVersion: data._npmVersion,
      gitHead: data.gitHead,
    }

    state.cache.set(cacheKey, info)
    return info
  } catch (error) {
    rejectWhenUnavailable(packageName, 'getVersionInfo', error)
    state.cache.set(cacheKey, null)
    return null
  }
}

/**
 * Lists all published versions.
 *
 * @param state - Internal registry client state
 * @param packageName - Name of the package to query
 * @returns Array of version strings
 */
async function listVersions(state: NpmRegistryState, packageName: string): Promise<readonly string[]> {
  const cacheKey = `versions:${packageName}`
  const cached = state.cache.get<string[]>(cacheKey)
  if (cached !== undefined) return cached

  try {
    const safeName = escapePackageName(packageName)
    const result = npmView(state, [safeName, 'versions', '--json'], DEFAULT_MAX_BUFFER)

    const versions = parse(result)
    const versionList = isArray(versions) ? versions : [versions]
    state.cache.set(cacheKey, versionList)
    return versionList
  } catch (error) {
    rejectWhenUnavailable(packageName, 'listVersions', error)
    state.cache.set(cacheKey, [])
    return []
  }
}

/**
 * Maximum allowed package name length (npm limit).
 */
const MAX_PACKAGE_NAME_LENGTH = 214

/**
 * Escapes a package name for safe use in shell commands.
 * Uses character-by-character validation to prevent injection.
 *
 * @param name - Package name to escape
 * @returns Safe package name
 * @throws {Error} If package name contains invalid characters
 *
 * @example Validating package names for shell safety
 * ```typescript
 * escapePackageName('@scope/package') // => '@scope/package'
 * escapePackageName('simple-pkg') // => 'simple-pkg'
 * escapePackageName('pkg$invalid') // throws - '$' is invalid
 * ```
 */
export function escapePackageName(name: string): string {
  if (!name || typeof name !== 'string') {
    throw createError('Package name is required')
  }

  if (name.length > MAX_PACKAGE_NAME_LENGTH) {
    throw createError(`Package name exceeds maximum length of ${MAX_PACKAGE_NAME_LENGTH}`)
  }

  const safe: string[] = []

  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i)

    if (
      (code >= 97 && code <= 122) ||
      (code >= 65 && code <= 90) ||
      (code >= 48 && code <= 57) ||
      code === 64 ||
      code === 47 ||
      code === 45 ||
      code === 95 ||
      code === 46
    ) {
      safe.push(name[i] as string)
    } else {
      throw createError(`Invalid character in package name at position ${i}: "${name[i]}"`)
    }
  }

  return safe.join('')
}

/**
 * Maximum allowed version string length.
 */
const MAX_VERSION_LENGTH = 256

/**
 * Escapes a version string for safe use in shell commands.
 *
 * @param version - Version string to escape
 * @returns Safe version string
 * @throws {Error} If version contains invalid characters
 *
 * @example Validating version strings for shell safety
 * ```typescript
 * escapeVersion('1.2.3') // => '1.2.3'
 * escapeVersion('1.0.0-beta.1') // => '1.0.0-beta.1'
 * escapeVersion('1.0.0+build') // => '1.0.0+build'
 * ```
 */
export function escapeVersion(version: string): string {
  if (!version || typeof version !== 'string') {
    throw createError('Version is required')
  }

  if (version.length > MAX_VERSION_LENGTH) {
    throw createError(`Version exceeds maximum length of ${MAX_VERSION_LENGTH}`)
  }

  const safe: string[] = []

  for (let i = 0; i < version.length; i++) {
    const code = version.charCodeAt(i)

    if (
      (code >= 48 && code <= 57) ||
      (code >= 97 && code <= 122) ||
      (code >= 65 && code <= 90) ||
      code === 46 ||
      code === 45 ||
      code === 43
    ) {
      safe.push(version[i] as string)
    } else {
      throw createError(`Invalid character in version at position ${i}: "${version[i]}"`)
    }
  }

  return safe.join('')
}

/**
 * Extracts repository URL from npm package repository field.
 *
 * @param repository - Repository field from package.json (string or object)
 * @returns Repository URL, or undefined if not found
 */
function extractRepoUrl(repository: unknown): string | undefined {
  if (typeof repository === 'string') return repository

  if (repository && typeof repository === 'object') {
    const repo = repository as RawRepository
    if (repo.url) {
      let url = repo.url
      if (url.startsWith('git+')) {
        url = url.slice(4)
      }
      if (url.endsWith('.git')) {
        url = url.slice(0, -4)
      }
      return url
    }
  }

  return undefined
}
