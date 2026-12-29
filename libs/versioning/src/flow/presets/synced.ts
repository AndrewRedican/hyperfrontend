import type { VersionFlow } from '../models/flow'
import type { FlowStep } from '../models/step'
import type { FlowConfig } from '../models/types'
import { join } from 'node:path'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createFlow } from '../models/flow'
import { createStep, createSkippedResult } from '../models/step'
import {
  createAnalyzeCommitsStep,
  createCalculateBumpStep,
  createCheckIdempotencyStep,
  createFetchRegistryStep,
  createGenerateChangelogStep,
  createGitCommitStep,
  createResolveRepositoryStep,
  createTagStep,
  createWriteChangelogStep,
} from '../steps'
import { CONVENTIONAL_FLOW_CONFIG } from './conventional'

/**
 * Default configuration for synced flow.
 */
export const SYNCED_FLOW_CONFIG: FlowConfig = {
  ...CONVENTIONAL_FLOW_CONFIG,
  preset: 'synced',
  tagFormat: 'v${version}',
  commitMessage: 'chore: release version ${version}',
}

/**
 * Creates a step that writes the next version into the workspace root's
 * `package.json`. Package manifests below the root are left as they are.
 *
 * @returns A FlowStep that sets the root package version
 *
 * @example Syncing all packages to the same version
 * ```typescript
 * import { createSyncAllPackagesStep } from '@hyperfrontend/versioning'
 *
 * const step = createSyncAllPackagesStep()
 * const result = await step.execute(context)
 *
 * // The root package.json, when it was updated
 * console.log(result.stateUpdates?.modifiedFiles)
 * ```
 */
export function createSyncAllPackagesStep(): FlowStep {
  return createStep(
    'sync-all-packages',
    'Sync All Package Versions',
    async (ctx) => {
      const { tree, workspaceRoot, state, logger } = ctx
      const { nextVersion, bumpType } = state

      if (!nextVersion || bumpType === 'none') {
        return createSkippedResult('No version bump needed')
      }

      const rootPackageJson = join(workspaceRoot, 'package.json')
      const modifiedFiles: string[] = []

      try {
        const content = tree.read(rootPackageJson, 'utf-8')
        if (content) {
          const pkg = parse(content) as Record<string, unknown>
          pkg['version'] = nextVersion
          tree.write(rootPackageJson, stringify(pkg, null, 2) + '\n')
          modifiedFiles.push(rootPackageJson)
          logger.info(`Updated root package.json to ${nextVersion}`)
        }
      } catch (error) {
        logger.warn(`Could not update root package.json: ${error}`)
      }

      return {
        status: 'success',
        stateUpdates: {
          modifiedFiles: [...(state.modifiedFiles ?? []), ...modifiedFiles],
        },
        message: `Synced ${modifiedFiles.length} package(s) to version ${nextVersion}`,
      }
    },
    {
      dependsOn: ['calculate-bump'],
    }
  )
}

/**
 * Creates the combined-changelog step of the synced flows. It writes nothing:
 * it succeeds when there is a version to release and skips otherwise, and the
 * changelog itself comes from the generate-changelog and write-changelog steps.
 *
 * @returns A FlowStep marking where a combined changelog is prepared
 *
 * @example Generating a combined changelog for all packages
 * ```typescript
 * import { createCombinedChangelogStep } from '@hyperfrontend/versioning'
 *
 * const step = createCombinedChangelogStep()
 * const result = await step.execute(context)
 *
 * console.log(result.message)
 * ```
 */
export function createCombinedChangelogStep(): FlowStep {
  return createStep(
    'combined-changelog',
    'Generate Combined Changelog',
    async (ctx) => {
      const { config, state, logger } = ctx
      const { nextVersion, bumpType } = state

      if (!nextVersion || bumpType === 'none' || config.skipChangelog) {
        return createSkippedResult('No changelog to generate')
      }

      logger.info('Generating combined changelog for workspace')

      return {
        status: 'success',
        message: 'Combined changelog preparation complete',
      }
    },
    {
      dependsOn: ['check-idempotency'],
    }
  )
}

/**
 * Creates a synced versioning flow.
 *
 * This flow maintains the same version across all packages
 * in a monorepo. When any package changes, all packages
 * get the same new version.
 *
 * Flow steps:
 * 1. Fetch published version from registry
 * 2. Analyze commits across all packages
 * 3. Calculate version bump (highest needed)
 * 4. Check if version already published
 * 5. Sync all package versions
 * 6. Generate combined changelog
 * 7. Write changelog to root
 * 8. Create git commit
 * 9. Create single git tag
 *
 * @param config - Optional configuration overrides
 * @returns A VersionFlow configured for synced versioning
 *
 * @example Creating a synced versioning flow
 * ```typescript
 * import { createSyncedFlow, executeFlow } from '@hyperfrontend/versioning'
 *
 * const flow = createSyncedFlow()
 * const result = await executeFlow(flow, 'workspace', '/workspace')
 *
 * // All packages now share the same version
 * console.log(`Released v${result.state.nextVersion}`)
 * ```
 */
export function createSyncedFlow(config?: Partial<FlowConfig>): VersionFlow {
  const mergedConfig = { ...SYNCED_FLOW_CONFIG, ...config }

  return createFlow(
    'synced',
    'Synced Versioning Flow',
    [
      createFetchRegistryStep(),
      createResolveRepositoryStep(),
      createAnalyzeCommitsStep(),
      createCalculateBumpStep(),
      createCheckIdempotencyStep(),
      createSyncAllPackagesStep(),
      createCombinedChangelogStep(),
      createGenerateChangelogStep(),
      createWriteChangelogStep(),
      createGitCommitStep(),
      createTagStep(),
    ],
    {
      description: 'Keep all packages at the same version',
      config: mergedConfig,
    }
  )
}

/**
 * Creates a fixed versioning flow.
 *
 * Similar to synced, but uses a fixed version scheme
 * where the version is explicitly provided rather than
 * calculated from commits.
 *
 * @param version - The fixed version to use
 * @param config - Optional configuration overrides
 * @returns A VersionFlow with a fixed version
 *
 * @example Creating a fixed version release flow
 * ```typescript
 * import { createFixedVersionFlow, executeFlow } from '@hyperfrontend/versioning'
 *
 * // Release with explicit version, ignoring commit analysis
 * const flow = createFixedVersionFlow('2.0.0')
 * const result = await executeFlow(flow, 'workspace', '/workspace')
 *
 * console.log(result.state.nextVersion)
 * // => '2.0.0'
 * ```
 */
export function createFixedVersionFlow(version: string, config?: Partial<FlowConfig>): VersionFlow {
  const fixedBumpStep: FlowStep = createStep(
    'calculate-bump',
    'Use Fixed Version',
    async () => ({
      status: 'success',
      stateUpdates: {
        bumpType: 'minor',
        nextVersion: version,
      },
      message: `Using fixed version: ${version}`,
    }),
    {
      dependsOn: ['analyze-commits'],
    }
  )

  return createFlow(
    'fixed',
    'Fixed Version Flow',
    [
      createFetchRegistryStep(),
      createResolveRepositoryStep(),
      createAnalyzeCommitsStep(),
      fixedBumpStep,
      createCheckIdempotencyStep(),
      createSyncAllPackagesStep(),
      createCombinedChangelogStep(),
      createGenerateChangelogStep(),
      createWriteChangelogStep(),
      createGitCommitStep(),
      createTagStep(),
    ],
    {
      description: `Release with fixed version ${version}`,
      config: { ...SYNCED_FLOW_CONFIG, ...config },
    }
  )
}
