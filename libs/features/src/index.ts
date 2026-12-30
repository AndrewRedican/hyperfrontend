/**
 * Embed another team's app in your page over a typed, supervised channel, with each app shipped as one package a host installs.
 *
 * @module @hyperfrontend/features
 */
export type { EmbedderSource, ServeConfig, ServeHeaderRule } from '@hyperfrontend/server/policy'
export type { AsyncIteratorExecutor, GeneratorCallback, PromiseExecutor, Tree } from './nx/model'
export type { EventHandler } from './shared/event-emitter'
export type { PresentPayload, ViewportPayload } from './shared/presentation'
export type { RequestHandler, RequestOptions } from './shared/request'
export type {
  ActionDescription,
  AuthoredDisplayConfig,
  BackdropBehavior,
  BoxPosition,
  DevAppConfig,
  DevConfig,
  DialogBoxConfig,
  DismissSource,
  DisplayConfig,
  ExperiencePlugin,
  ExperiencePluginContext,
  FeatureCoep,
  FeatureConfig,
  FeatureContract,
  FeatureDescriptor,
  FeatureIsolation,
  FeatureOptions,
  FeaturePermission,
  FixedEmbedSize,
  FramedDisplayConfig,
  FramedDisplayMode,
  PopupWindowConfig,
  ReopenOptions,
  ReopenPolicy,
  ResolvedFeatureConfig,
  SameOriginIsolation,
  SandboxOptions,
  SecurityProtocol,
  ShellOptions,
  UnresponsiveFrame,
  UnresponsiveInfo,
  UnresponsivePolicy,
  WindowedDisplayMode,
} from './shared/types'
export { defineServeConfig } from '@hyperfrontend/server/policy'
export { validateContract, validateFeatureConfig, validatePayload } from './shared/contract'
export { defineConfig, defineDevConfig } from './shared/define-config'
export { sdkInfo } from './shared/sdk-info'
export { DisplayMode } from './shared/types'
