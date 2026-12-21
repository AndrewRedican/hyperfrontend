import type { FlowStep } from '../models/step'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { workspaceRelativePath } from '@hyperfrontend/project-scope/core/path'
import { createStep, createSkippedResult } from '../models/step'
import { interpolate } from '../utils/interpolate'

export const CREATE_COMMIT_STEP_ID = 'create-commit'

/**
 * Creates the create-commit step.
 *
 * This step:
 * 1. Stages modified files
 * 2. Creates a commit with the configured message, unless the version is the
 *    one already held and nothing staged differs from HEAD
 *
 * State updates:
 * - commitHash: Hash of the created commit
 *
 * @returns A FlowStep that creates a git commit
 *
 * @example Creating and staging a release commit
 * ```typescript
 * import { createGitCommitStep } from '@hyperfrontend/versioning'
 *
 * const step = createGitCommitStep()
 * const result = await step.execute(context)
 *
 * // Get the created commit hash
 * console.log(result.stateUpdates?.commitHash)
 * // => 'a1b2c3d4e5f6...'
 * ```
 */
export function createGitCommitStep(): FlowStep {
  return createStep(
    CREATE_COMMIT_STEP_ID,
    'Create Version Commit',
    async (ctx) => {
      const { git, config, state, projectName, packageName, logger, workspaceRoot } = ctx
      const { nextVersion, bumpType, modifiedFiles } = state

      if (config.skipGit) {
        return createSkippedResult('Git operations disabled')
      }

      if (!nextVersion || bumpType === 'none') {
        return createSkippedResult('No version bump, no commit needed')
      }

      if (config.dryRun) {
        const message = interpolate(config.commitMessage ?? 'chore(${projectName}): release version ${version}', {
          projectName,
          packageName,
          version: nextVersion,
        })
        return {
          status: 'success',
          message: `[DRY RUN] Would commit: "${message}"`,
        }
      }

      if (modifiedFiles && modifiedFiles.length > 0) {
        try {
          // why: the steps record absolute paths, and the git path check refuses what a prefix can hold, such as a drive letter's colon or the tilde of a Windows short name
          git.stage(modifiedFiles.map((file) => workspaceRelativePath(workspaceRoot, file)))
          logger.debug(`Staged ${modifiedFiles.length} file(s)`)
        } catch (error) {
          return {
            status: 'failed',
            error: error instanceof Error ? error : createError(String(error)),
            message: 'Failed to stage files',
          }
        }
      } else {
        try {
          git.stageAll()
          logger.debug('Staged all changes')
        } catch (error) {
          return {
            status: 'failed',
            error: error instanceof Error ? error : createError(String(error)),
            message: 'Failed to stage files',
          }
        }
      }

      // why: a branch that already carries its release commit computes the version it holds; with the files written back as HEAD has them there is nothing to record, and a commit would be empty
      if (nextVersion === state.currentVersion && !git.hasStagedChanges()) {
        return createSkippedResult(`Nothing to record: ${nextVersion} is already the version, and its files hold what HEAD holds`)
      }

      const message = interpolate(config.commitMessage ?? 'chore(${projectName}): release version ${version}', {
        projectName,
        packageName,
        version: nextVersion,
      })

      try {
        const commit = git.createCommit(message)
        logger.info(`Created commit: ${commit.hash.slice(0, 7)}`)

        return {
          status: 'success',
          stateUpdates: {
            commitHash: commit.hash,
          },
          message: `Created commit ${commit.hash.slice(0, 7)}: ${message}`,
        }
      } catch (error) {
        return {
          status: 'failed',
          error: error instanceof Error ? error : createError(String(error)),
          message: 'Failed to create commit',
        }
      }
    },
    {
      dependsOn: ['update-packages', 'write-changelog'],
      requiresDiskFlush: true,
    }
  )
}
