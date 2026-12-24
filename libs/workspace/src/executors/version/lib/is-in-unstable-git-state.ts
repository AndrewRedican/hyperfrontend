/* lint-disable workspace/lib-require-jsdoc-example */
import { getOperationState } from '@hyperfrontend/versioning/git/operations'
import { getLogger } from './logger'

/**
 * Checks if git is mid-operation: a merge, rebase, cherry-pick, revert, a paused series of them, or a bisect.
 *
 * Thin wrapper around `getOperationState()` from lib-versioning that adds
 * executor-specific logging.
 *
 * @param cwd - Working directory
 * @returns True if in unstable state
 */
export function isInUnstableGitState(cwd: string): boolean {
  const logger = getLogger().channel('isInUnstableGitState')
  logger.debug(`checking git state in "${cwd}"`)

  const state = getOperationState({ cwd })

  if (state.inProgress) {
    logger.info(`detected unstable git state: ${state.reason}`)
  } else {
    logger.debug(`git state is stable`)
  }

  return state.inProgress
}
