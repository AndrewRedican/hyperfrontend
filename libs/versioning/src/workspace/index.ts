/**
 * Workspace management with package discovery, dependency graphs, and versioning coordination.
 *
 * @module @hyperfrontend/versioning/workspace
 *
 * @example
 * ```typescript
 * import { createTree, commitChanges } from '@hyperfrontend/project-scope'
 * import { applyBumps, calculateCascadeBumps, createWorkspaceFromDisk } from '@hyperfrontend/versioning'
 *
 * // Discover the workspace's packages and their dependency graph
 * const workspace = createWorkspaceFromDisk({ workspaceRoot: '/repo' })
 *
 * // Plan a bump and the bumps it cascades to dependents
 * const cascadeResult = calculateCascadeBumps(workspace, [
 *   { name: 'lib-utils', bumpType: 'minor' }
 * ])
 *
 * // Apply the bumps to a buffered tree, then write them
 * const tree = createTree('/repo')
 * const updateResult = applyBumps(tree, workspace, cascadeResult.bumps)
 * if (updateResult.success) commitChanges(tree)
 * ```
 */

import type { DiscoveryOptions } from './discovery/packages'
import type { Project } from './models/project'
import type { Workspace, WorkspaceType } from './models/workspace'
import { join } from 'node:path'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'

import { exists, readPackageJsonIfExists } from '@hyperfrontend/project-scope'
import { buildDependencyGraph } from './discovery/dependencies'
import { discoverPackages } from './discovery/packages'
import { createWorkspace } from './models/workspace'

export type {
  DependencyEdge,
  DependencyGraph,
  DependencyGraphAnalysis,
  DependencyType,
  DiscoveredChangelog,
  DiscoveryOptions,
  DiscoveryResult,
} from './discovery'
export type { Workspace, WorkspaceConfig, WorkspaceType, Project, CreateProjectOptions } from './models'
export type {
  BatchUpdateOptions,
  BatchUpdateResult,
  FailedUpdate,
  UpdatedPackage,
  BumpReason,
  CascadeBumpOptions,
  CascadeBumpResult,
  DirectBumpInput,
  PlannedBump,
  ValidationCheckResult,
  ValidationReport,
  ValidationResult,
} from './operations'
export {
  buildDependencyGraph,
  CHANGELOG_NAMES,
  discoverAllChangelogs,
  discoverPackages,
  discoverProject,
  discoverProjectByName,
  findChangelogs,
  findChangelogsInTree,
  findInternalDependencies,
  findInternalDependenciesWithTypes,
  findProjectChangelog,
  findProjectChangelogInTree,
  getExpectedChangelogPath,
  getTopologicalOrder,
  getTransitiveDependencies,
  getTransitiveDependents,
  hasChangelog,
  transitivelyDependsOn,
} from './discovery'
export {
  DEFAULT_PATTERNS,
  DEFAULT_EXCLUDE,
  DEFAULT_WORKSPACE_CONFIG,
  createWorkspaceConfig,
  createWorkspace,
  getProject,
  hasProject,
  getProjectNames,
  getProjectCount,
  getDependents,
  getDependencies,
  dependsOn,
  createProject,
  isPublishable,
  isPrivate,
  hasChangelog as hasProjectChangelog,
  hasInternalDependencies,
  hasInternalDependents,
  getDependencyCount,
  getDependentCount,
  withDependents,
  addDependent,
} from './models'
export {
  applyBumps,
  calculateCascadeBumps,
  calculateCascadeBumpsFromPackage,
  DEFAULT_BATCH_UPDATE_OPTIONS,
  DEFAULT_CASCADE_OPTIONS,
  summarizeBatchUpdate,
  summarizeCascadeBumps,
  summarizeValidation,
  updateDependencyReferencesInTree,
  updatePackageVersionInTree,
  validateProject,
  validateWorkspace,
} from './operations'

/**
 * Detects the workspace type based on configuration markers.
 *
 * @param workspaceRoot - Absolute path to workspace root
 * @returns Detected workspace type (nx, turbo, lerna, pnpm, yarn, npm, rush, or unknown)
 */
function detectWorkspaceType(workspaceRoot: string): WorkspaceType {
  if (exists(join(workspaceRoot, 'nx.json'))) return 'nx'
  if (exists(join(workspaceRoot, 'turbo.json'))) return 'turbo'
  if (exists(join(workspaceRoot, 'lerna.json'))) return 'lerna'
  if (exists(join(workspaceRoot, 'pnpm-workspace.yaml'))) return 'pnpm'
  if (exists(join(workspaceRoot, 'rush.json'))) return 'rush'

  const rootPkg = readPackageJsonIfExists(join(workspaceRoot, 'package.json'))
  if (rootPkg?.workspaces) return 'yarn'

  return 'npm'
}

/**
 * Creates a complete workspace object by discovering packages
 * and building the dependency graph.
 *
 * @param options - Discovery configuration options
 * @returns Complete workspace object with projects and dependency graph
 *
 * @example Create a complete workspace object from disk
 * ```typescript
 * import { createWorkspaceFromDisk } from '@hyperfrontend/versioning'
 *
 * const workspace = createWorkspaceFromDisk()
 *
 * // Access projects
 * for (const project of workspace.projectList) {
 *   console.log(`${project.name}@${project.version}`)
 * }
 *
 * // Get dependents of a package
 * const dependents = workspace.dependencyGraph.get('lib-utils')
 * ```
 */
export function createWorkspaceFromDisk(options: DiscoveryOptions = {}): Workspace {
  const discovery = discoverPackages(options)
  const analysis = buildDependencyGraph(discovery.projects)
  const workspaceType = detectWorkspaceType(discovery.workspaceRoot)

  const projectMap = createMap<string, Project>()
  for (const project of discovery.projects) {
    projectMap.set(project.name, project)
  }

  return createWorkspace({
    root: discovery.workspaceRoot,
    type: workspaceType,
    projects: projectMap,
    config: discovery.config,
    dependencyGraph: analysis.dependencyGraph,
    reverseDependencyGraph: analysis.reverseDependencyGraph,
  })
}
