import type { FlowStep } from '../models/step'
import { join } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { changeJsonFile } from '../../utils/change-json-file'
import { createStep, createSkippedResult } from '../models/step'

/** Package.json structure with required version field. */
interface PackageJsonVersion {
  /** Package version string. */
  version: string
}

/** Id of the step that writes the new version into package.json; other steps name it in `dependsOn` */
export const UPDATE_PACKAGES_STEP_ID = 'update-packages'

/**
 * Creates the update-packages step.
 *
 * This step:
 * 1. Updates the version field in package.json
 * 2. Tracks the modified files
 *
 * State updates:
 * - modifiedFiles: Adds package.json to list
 *
 * @returns A FlowStep that updates package.json
 *
 * @example Updating the package.json version field
 * ```typescript
 * import { createUpdatePackageStep } from '@hyperfrontend/versioning'
 *
 * const step = createUpdatePackageStep()
 * const result = await step.execute(context)
 *
 * // package.json version field is updated
 * console.log(result.stateUpdates?.modifiedFiles)
 * // => ['/workspace/libs/my-lib/package.json']
 * ```
 */
export function createUpdatePackageStep(): FlowStep {
  return createStep(
    UPDATE_PACKAGES_STEP_ID,
    'Update Package Version',
    async (ctx) => {
      const { tree, projectRoot, state, logger } = ctx
      const { nextVersion, bumpType, currentVersion } = state

      if (!nextVersion || bumpType === 'none') {
        return createSkippedResult('No version bump needed')
      }

      const packageJsonPath = join(projectRoot, 'package.json')
      logger.debug(`Updating package.json at: ${packageJsonPath}`)

      try {
        changeJsonFile<PackageJsonVersion>(tree, packageJsonPath, (pkg) => {
          pkg.version = nextVersion
          return pkg
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        logger.error(`Failed to update package.json at ${packageJsonPath}: ${message}`)
        return {
          status: 'failed',
          error: error instanceof Error ? error : createError(String(error)),
          message: `Failed to update package.json: ${message}`,
        }
      }

      logger.info(`Updated package.json: ${currentVersion} → ${nextVersion}`)

      return {
        status: 'success',
        stateUpdates: {
          modifiedFiles: [...(state.modifiedFiles ?? []), packageJsonPath],
        },
        message: `Updated version to ${nextVersion}`,
      }
    },
    {
      dependsOn: ['calculate-bump'],
    }
  )
}

/**
 * Creates the cascade-dependencies step of the independent flow.
 *
 * The step skips unless `trackDeps` is set and there is a bump, and otherwise
 * succeeds without changing any dependent package: use `calculateCascadeBumps`
 * and `applyBumps` from the workspace entry to update dependents.
 *
 * @returns A FlowStep that cascades dependency updates
 *
 * @example Updating dependent packages in a monorepo
 * ```typescript
 * import { createCascadeDependenciesStep } from '@hyperfrontend/versioning'
 *
 * const step = createCascadeDependenciesStep()
 * const result = await step.execute(contextWithTrackDeps)
 *
 * console.log(result.message)
 * ```
 */
export function createCascadeDependenciesStep(): FlowStep {
  return createStep(
    'cascade-dependencies',
    'Cascade Dependency Updates',
    async (ctx) => {
      const { config, state, logger } = ctx
      const { nextVersion, bumpType } = state

      if (!config.trackDeps) {
        return createSkippedResult('Dependency tracking not enabled')
      }

      if (!nextVersion || bumpType === 'none') {
        return createSkippedResult('No version bump to cascade')
      }

      logger.warn('Cascade dependencies step is not fully implemented yet')

      return {
        status: 'success',
        message: 'Dependency cascade skipped (not fully implemented)',
      }
    },
    {
      dependsOn: ['update-packages'],
    }
  )
}
