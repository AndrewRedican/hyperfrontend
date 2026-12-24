/* lint-disable workspace/lib-require-jsdoc-example */
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { commit, setAsideStaged, stage } from '@hyperfrontend/versioning/git/operations'
import { getLogger } from '../../version/lib/logger'

/**
 * Creates a batch commit containing all the version changes, and nothing else staged.
 *
 * What is staged outside the files is set aside until the commit is made and then staged
 * again, so the commit carries the batch alone; a file under the Git directory records it
 * meanwhile, and what an earlier run left set aside is put back first. Fails, with what was
 * set aside put back, when Git refuses to stage (with Git's own message) or to commit; when
 * putting back fails too, both errors are reported, the first one first.
 *
 * @param workspaceRoot - Absolute path to workspace root
 * @param files - List of files to stage
 * @param libraries - List of library names that were bumped
 * @returns The commit hash of the created commit
 */
export async function createBatchCommit(workspaceRoot: string, files: string[], libraries: string[]): Promise<string> {
  if (files.length === 0) {
    throw createError('No files to commit')
  }

  if (libraries.length === 0) {
    throw createError('No libraries to include in commit message')
  }

  const logger = getLogger()
  const aside = setAsideStaged({ cwd: workspaceRoot, keep: files })
  if (aside.recovered) logger.warn(`Staged again what an earlier run left set aside: ${aside.recovered.restored.join(', ')}`)
  if (aside.snapshot)
    logger.warn(
      `Set aside ${aside.snapshot.paths.length} staged path(s) until the batch commit is made; ${aside.snapshot.file} records them until they are back`
    )

  let hash = ''
  let failure: Error | null = null
  try {
    try {
      stage(files, { cwd: workspaceRoot, throwOnRefusal: true })
    } catch (error) {
      throw createError(`Failed to stage files for commit: ${(error as Error).message}`)
    }
    // note: no hook runs and only the kept files are staged, so nothing set aside can be superseded before it is put back
    hash = commit(formatBatchCommitMessage(libraries), { cwd: workspaceRoot, noVerify: true }).hash
  } catch (error) {
    failure = error as Error
  }

  let restoreError: Error | null = null
  try {
    aside.restore()
  } catch (error) {
    restoreError = error as Error
  }

  if (failure) throw restoreError ? createError(`${failure.message}; then ${restoreError.message}`) : failure
  if (restoreError) throw restoreError
  return hash
}

/**
 * Formats the commit message for a batch version update: `chore: update versions for lib-a, lib-b`,
 * naming every library bumped, because the version check recognises the commit by the names in
 * its subject and a truncated list would hide the ones past it.
 *
 * @param libraries - List of library names that were bumped
 * @returns Formatted commit message
 */
function formatBatchCommitMessage(libraries: string[]): string {
  return `chore: update versions for ${libraries.join(', ')}`
}
