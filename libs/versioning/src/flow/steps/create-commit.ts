import type { StagedSetAside } from '../../git/operations/set-aside'
import type { FlowStep } from '../models/step'
import type { FlowContext, FlowStepResult } from '../models/types'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { workspaceRelativePath } from '@hyperfrontend/project-scope/core/path'
import { createStep, createSkippedResult } from '../models/step'
import { interpolate } from '../utils/interpolate'

/** Id of the step that commits the files the flow changed; other steps name it in `dependsOn` */
export const CREATE_COMMIT_STEP_ID = 'create-commit'

/**
 * Stages the release, then commits it unless the version is the one already held and its files hold what HEAD holds.
 *
 * @param ctx - The flow's context
 * @param files - The files the release wrote, relative to the workspace, or undefined to stage everything
 * @param message - The commit message
 * @returns The step's result
 */
function record(ctx: FlowContext, files: readonly string[] | undefined, message: string): FlowStepResult {
  const { git, state, logger } = ctx
  try {
    // why: a refusal throws with Git's own message; a client that still answers false is not believed to have staged
    if (!git.stage(files ?? ['.'], { all: !files, throwOnRefusal: true })) {
      return { status: 'failed', error: createError('Git refused to stage the files'), message: 'Failed to stage files' }
    }
    logger.debug(files ? `Staged ${files.length} file(s)` : 'Staged all changes')
  } catch (error) {
    return { status: 'failed', error: asError(error), message: 'Failed to stage files' }
  }

  // why: a branch that already carries its release commit computes the version it holds; with the files written back as HEAD has them there is nothing to record, and a commit would be empty
  if (state.nextVersion === state.currentVersion && !git.hasStagedChanges(files)) {
    return createSkippedResult(`Nothing to record: ${state.nextVersion} is already the version, and its files hold what HEAD holds`)
  }

  try {
    const commit = git.createCommit(message)
    logger.info(`Created commit: ${commit.hash.slice(0, 7)}`)
    return {
      status: 'success',
      stateUpdates: { commitHash: commit.hash },
      message: `Created commit ${commit.hash.slice(0, 7)}: ${message}`,
    }
  } catch (error) {
    return { status: 'failed', error: asError(error), message: 'Failed to create commit' }
  }
}

/**
 * Answers what was thrown as an Error.
 *
 * @param error - What was thrown
 * @returns The error, or one carrying its text
 */
function asError(error: unknown): Error {
  return error instanceof Error ? error : createError(String(error))
}

/**
 * Puts back what was set aside, reporting a refusal rather than throwing it.
 *
 * @param aside - What was set aside
 * @param logger - Where the outcome is written
 * @returns The refusal, or null when everything set aside is back or superseded
 */
function putBack(aside: StagedSetAside, logger: FlowContext['logger']): Error | null {
  try {
    const { restored, superseded } = aside.restore()
    if (restored.length > 0) logger.debug(`Staged again ${restored.length} path(s) set aside`)
    if (superseded.length > 0) {
      logger.warn(`Left as staged after the release commit (the release or a hook changed them): ${superseded.join(', ')}`)
    }
    return null
  } catch (error) {
    return asError(error)
  }
}

/**
 * Creates the create-commit step.
 *
 * This step:
 * 1. Refuses to commit while a merge, rebase, cherry-pick, revert or bisect
 *    is in progress, or on a detached HEAD, touching nothing
 * 2. Sets aside what is staged outside the files the flow wrote
 * 3. Stages those files, or everything when it recorded none
 * 4. Creates a commit with the configured message, unless the version is the
 *    one already held and its files hold what HEAD holds
 * 5. Puts back what it set aside, whether the commit was made or not
 *
 * So the release commit takes the files the flow wrote and nothing else
 * staged, and a commit hook runs on the real index: a formatter that stages
 * what it fixes fixes the release commit. A file someone staged that the flow
 * also writes is part of the release: the commit takes it as the working tree
 * holds it. Everything else staged comes back exactly, the unstaged part of a
 * file untouched; a path the release or a hook staged since is left as it is
 * and named in a warning. Until it is back, a file under the Git directory
 * records what was set aside, and should the run be lost, the next set-aside
 * puts it back first by the same rule.
 *
 * With no files recorded the step stages everything with `git add -A`, which
 * takes unstaged and untracked work too; nothing is set aside then, as all of
 * it goes into the commit.
 *
 * Fails, with what was set aside put back and the release's files left
 * staged, when Git refuses to stage (with Git's own message) or the commit or
 * its hook fails. When putting back fails too, both errors are reported, the
 * first one first, and the file under the Git directory keeps the snapshot.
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

      // why: the steps record absolute paths, and the git path check refuses what a prefix can hold, such as a drive letter's colon or the tilde of a Windows short name
      const files =
        modifiedFiles && modifiedFiles.length > 0 ? modifiedFiles.map((file) => workspaceRelativePath(workspaceRoot, file)) : undefined
      const message = interpolate(config.commitMessage ?? 'chore(${projectName}): release version ${version}', {
        projectName,
        packageName,
        version: nextVersion,
      })

      // why: a commit now would conclude the operation, or land where no branch keeps it
      const operation = git.getOperationState()
      if (operation.inProgress) {
        return {
          status: 'failed',
          error: createError(`Cannot commit the release during ${operation.reason}: the commit would conclude it`),
          message: 'A Git operation is in progress',
        }
      }
      if (git.getCurrentBranch() === null) {
        return {
          status: 'failed',
          error: createError('Cannot commit the release on a detached HEAD: no branch would keep the commit'),
          message: 'HEAD is detached',
        }
      }

      // why: git add -A takes everything, staged or not, into the commit, so nothing is anyone else's to set aside
      if (!files) return record(ctx, undefined, message)

      let aside: StagedSetAside
      try {
        aside = git.setAsideStaged({ keep: files })
      } catch (error) {
        return { status: 'failed', error: asError(error), message: 'Failed to set aside staged changes' }
      }
      if (aside.recovered) {
        logger.warn(`Staged again what an earlier run left set aside: ${aside.recovered.restored.join(', ') || 'nothing'}`)
      }
      if (aside.snapshot) {
        logger.warn(
          `Set aside ${aside.snapshot.paths.length} staged path(s) the release did not write until the commit is made; ${aside.snapshot.file} records them until they are back`
        )
      }

      let result: FlowStepResult
      let restoreError: Error | null
      try {
        result = record(ctx, files, message)
      } finally {
        restoreError = putBack(aside, logger)
      }
      if (!restoreError) return result
      if (result.status !== 'failed') {
        return {
          status: 'failed',
          error: restoreError,
          message: 'Could not put back the staged changes set aside',
          stateUpdates: result.stateUpdates,
        }
      }
      return {
        status: 'failed',
        error: createError(`${(result.error as Error).message}; then ${restoreError.message}`),
        message: `${result.message}, and could not put back the staged changes set aside`,
      }
    },
    {
      dependsOn: ['update-packages', 'write-changelog'],
      requiresDiskFlush: true,
    }
  )
}
