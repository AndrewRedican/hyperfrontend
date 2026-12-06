/**
 * Repository types for platforms, resolutions, and configuration with factory functions.
 *
 * @module @hyperfrontend/versioning/repository/models
 */
export type { DeclaredHost, DeclaredHosts } from '@hyperfrontend/forge/hosts'
export type { KnownPlatform, RepositoryPlatform } from './platform'
export type { CompareUrlFormatter, RepositoryConfig, CreateRepositoryConfigOptions } from './repository-config'
export type { RepositoryResolutionMode, RepositoryInferenceSource, RepositoryResolution } from './resolution'
export { isKnownPlatform, detectPlatformFromHostname, PLATFORM_HOSTNAMES } from './platform'
export { createRepositoryConfig, isRepositoryConfig } from './repository-config'
export {
  createDisabledResolution,
  createExplicitResolution,
  createInferredResolution,
  isRepositoryResolution,
  DEFAULT_INFERENCE_ORDER,
} from './resolution'
