/**
 * Repository configuration with platform detection, URL parsing, and generation of compare, commit, issue and file URLs.
 *
 * @module @hyperfrontend/versioning/repository
 */
export type {
  DeclaredHost,
  DeclaredHosts,
  KnownPlatform,
  RepositoryPlatform,
  RepositoryInferenceSource,
  RepositoryResolution,
  RepositoryResolutionMode,
  CompareUrlFormatter,
  CreateRepositoryConfigOptions,
  RepositoryConfig,
} from './models'
export type { PackageJsonForRepository, PackageJsonRepository, ParsedRepository } from './parse'
export type { CreateCompareUrlOptions, FileTarget, LineRange, Revision } from './url'
export {
  createDisabledResolution,
  createExplicitResolution,
  createInferredResolution,
  createRepositoryConfig,
  DEFAULT_INFERENCE_ORDER,
  detectPlatformFromHostname,
  isKnownPlatform,
  isRepositoryConfig,
  isRepositoryResolution,
  PLATFORM_HOSTNAMES,
} from './models'
export {
  createRepositoryConfigFromUrl,
  extractRepositoryUrl,
  inferRepositoryFromPackageJson,
  inferRepositoryFromPackageJsonObject,
  parseRepositoryUrl,
} from './parse'
export { createCommitUrl, createCompareUrl, createFileUrl, createIssueUrl } from './url'
