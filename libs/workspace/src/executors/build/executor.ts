/**
 * The `build` executor: builds a library into a publishable package with
 * `@hyperfrontend/builder`. The packages the workspace's own projects carry are first-party: they
 * are bundled where a format asks for it and left out of the published dependencies. The
 * repository, bugs, homepage and author of the package come from the workspace's root manifest
 * wherever the root states them, whatever the package's own manifest states, and the repository
 * gains the package's directory.
 *
 * @module executors/build/executor
 */

import type { AssetSpec, BinConfig, BuildConfig, CjsConfig, EsmConfig, IifeConfig, MemoryMonitorOptions, UmdConfig } from '@hyperfrontend/builder/models'
import type { Executor } from '../../runner/contract'
import { build } from '@hyperfrontend/builder'
import { byNames } from '@hyperfrontend/builder/presets'
import { join } from '@hyperfrontend/project-scope/core'
import { logger } from '../shared/logger'
import { inheritedFrom } from './inherited-fields'
import { rootAssetSpecs } from './root-assets'
import { workspacePackages } from './workspace-packages'

/**
 * Schema-validated executor options. Mirrors `BuildConfig` from
 * `@hyperfrontend/builder/models` minus what the executor decides for every
 * workspace (`isWorkspacePackage`, `filterWorkspaceDepsFromOutput`,
 * `inheritFieldsFrom`, `thirdPartyLicenses`, `memoryMonitor`).
 */
export interface BuildExecutorOptions {
  /** Output directory, relative to the workspace root. Defaults to `dist/<project root>`. */
  outputPath?: string
  /** Path to tsconfig, relative to the workspace root. Defaults to `<project root>/tsconfig.lib.json`. */
  tsConfig?: string
  /** Files at the workspace root copied into the package when they exist, such as a licence. `FUNDING.md` is copied only into a package that declares `funding`. */
  rootAssets?: string[]
  /** Additional asset specs to copy in addition to the project's README and changelog and the root assets. */
  assets?: AssetSpec[]
  /** Global externals applied to every format. */
  external?: string[]
  /** ESM output configuration. Omit to skip. */
  esm?: EsmConfig | EsmConfig[]
  /** CommonJS output configuration. Omit to skip. */
  cjs?: CjsConfig | CjsConfig[]
  /** IIFE bundle configuration, for browsers. Omit to skip. */
  iife?: IifeConfig | IifeConfig[]
  /** UMD bundle configuration, for browsers and module loaders alike. Omit to skip. */
  umd?: UmdConfig | UmdConfig[]
  /** Override path for the `unpkg` field of `package.json`. Defaults to the first UMD bundle's `index.umd.min.js`. */
  unpkg?: string
  /** Override path for the `jsdelivr` field of `package.json`. Defaults to the first UMD bundle's `index.umd.min.js`. */
  jsdelivr?: string
  /** Bin declarations to synthesize alongside the library, each built from `src/bin/<name>.ts` into a CommonJS or ES module bin, and optionally a Node SEA binary per platform. */
  bin?: BinConfig[]
  /**
   * Hoist first-party modules shared across entry bundles into `_shared/` chunks. Set false to keep
   * each entry self-contained.
   *
   * @default true
   */
  dedupeSharedInternals?: boolean
  /**
   * Enable verbose / debug logging.
   *
   * @default false
   */
  verbose?: boolean
  /**
   * Empty the output directory before emitting. Only an empty directory or a previous build of this
   * package is removed; set false when several builds share one output directory.
   *
   * @default true
   */
  clean?: boolean
}

/** The files of a project copied into its package. */
const PROJECT_ASSETS: readonly string[] = ['README.md', 'CHANGELOG.md']

/** When the build warns about its memory. */
const MEMORY_THRESHOLDS: MemoryMonitorOptions = { warningMB: 512, criticalMB: 768, growthMB: 50 }

/**
 * Builds a library into a publishable package.
 *
 * @param options - The formats, entries, assets and bins to build
 * @param context - The workspace, the project and the target the task runs on
 * @returns Whether the build succeeded
 *
 * @example A `build` target writing ESM, CommonJS and a browser bundle
 * ```json
 * {
 *   "targets": {
 *     "build": {
 *       "executor": "@hyperfrontend/workspace:build",
 *       "options": {
 *         "esm": { "bundleWorkspaceDeps": true },
 *         "cjs": { "bundleWorkspaceDeps": true },
 *         "umd": { "entry": ".", "globalName": "AcmeCore" },
 *         "rootAssets": ["LICENSE", "FUNDING.md"]
 *       }
 *     }
 *   }
 * }
 * ```
 * Run with `npx hf run lib-core:build`; the package lands in `dist/libs/core` unless `outputPath` says otherwise.
 */
export const buildExecutor: Executor<BuildExecutorOptions> = async (options, context) => {
  const { projectName, root: workspaceRoot } = context

  logger.setLogLevel(options.verbose ? 'debug' : 'log')

  if (!projectName) {
    logger.error('Project name is required')
    return { success: false }
  }

  const projectConfig = context.projects[projectName]
  if (!projectConfig) {
    logger.error(`Could not find project configuration for ${projectName}`)
    return { success: false }
  }

  const projectRoot = join(workspaceRoot, projectConfig.root)
  const config: BuildConfig = {
    projectRoot,
    workspaceRoot,
    outputPath: options.outputPath ? join(workspaceRoot, options.outputPath) : undefined,
    tsConfig: options.tsConfig ? join(workspaceRoot, options.tsConfig) : undefined,
    isWorkspacePackage: byNames(workspacePackages(workspaceRoot, context.projects)),
    filterWorkspaceDepsFromOutput: true,
    assets: [
      { from: projectRoot, files: [...PROJECT_ASSETS] },
      ...rootAssetSpecs(workspaceRoot, options.rootAssets ?? []),
      ...(options.assets ?? []),
    ],
    external: options.external,
    esm: options.esm,
    cjs: options.cjs,
    iife: options.iife,
    umd: options.umd,
    unpkg: options.unpkg,
    jsdelivr: options.jsdelivr,
    bin: options.bin,
    dedupeSharedInternals: options.dedupeSharedInternals,
    thirdPartyLicenses: true,
    memoryMonitor: MEMORY_THRESHOLDS,
    verbose: options.verbose,
    clean: options.clean,
  }

  try {
    // why: the source of the inherited fields may be a file written under the workspace's state directory, and a workspace that cannot be written to fails this build like any other error
    await build({ ...config, inheritFieldsFrom: inheritedFrom(workspaceRoot, projectConfig.root) })
    return { success: true }
  } catch (error) {
    logger.error(`Failed to build ${projectName}`)
    if (error instanceof Error) {
      logger.error(`Error: ${error.message}`)
      if (error.stack) logger.debug(`Stack trace:\n${error.stack}`)
    } else {
      logger.error(String(error))
    }
    return { success: false }
  }
}
