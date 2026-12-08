import type { LibraryFile } from '@hyperfrontend/pipeline/host'
import type { Tree } from '@hyperfrontend/workspace/runner'
import { HOST_LAYOUT } from '@hyperfrontend/pipeline/host'
import { logger } from './logger'

/**
 * Options for CI workflow checking.
 */
export interface CICheckOptions {
  /** Current project name */
  currentProjectName: string
  /** New project name */
  newProjectName: string
}

/**
 * Check for a CI workflow file and warn if it needs renaming.
 * Logs warnings when a status workflow file exists and the project is being renamed.
 *
 * @param tree - The virtual file system tree
 * @param options - Options containing current and new project names
 */
export function checkCIWorkflow(tree: Tree, options: CICheckOptions): void {
  if (options.currentProjectName === options.newProjectName) {
    return
  }

  const renamed = HOST_LAYOUT.libraryFiles(options.newProjectName, '')
  HOST_LAYOUT.libraryFiles(options.currentProjectName, '').forEach((current, index) => {
    if (tree.exists(current.path)) warnRename(current.path, (renamed[index] as LibraryFile).path)
  })
}

/**
 * Warns that a library's file on the host must be renamed by hand.
 *
 * @param currentWorkflowPath - Where the file is
 * @param newWorkflowPath - Where it must go
 */
function warnRename(currentWorkflowPath: string, newWorkflowPath: string): void {
  logger.warn('')
  logger.warn('=== CI Workflow Update Required ===')
  logger.warn(`CI workflow found at: ${currentWorkflowPath}`)
  logger.warn('Please manually update the CI workflow:')
  logger.warn(`  1. Rename ${currentWorkflowPath} to ${newWorkflowPath}`)
  logger.warn(`  2. Update workflow name and project-name inside ${newWorkflowPath}`)
  logger.warn(
    `  3. Update the coverage entry in ${HOST_LAYOUT.mainDefinition} and library-path in ${newWorkflowPath} when the project root changed`
  )
  logger.warn('')
}
