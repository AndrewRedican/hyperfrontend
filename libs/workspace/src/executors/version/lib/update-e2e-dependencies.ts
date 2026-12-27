import type { ProjectConfiguration } from '../../../runner/contract'
import { join, posix } from 'node:path'
import { readFileIfExists, writeFileContent } from '@hyperfrontend/project-scope/core/fs'
import { getProductionDependencies, readPackageJsonIfExists } from '@hyperfrontend/project-scope/project/package'
import { getLogger } from './logger'
import { repinLockTarball } from './repin-lock-tarball'
import { isTgzReference, replaceTgzInValue, replaceTgzReference } from './replace-dependency-version'

/**
 * The stem of the tarball `npm pack` writes for a package: the scope and name joined by a dash,
 * without the `@`.
 *
 * @param packageName - The package name, scoped or not
 * @returns The stem the tarball name starts with
 *
 * @example The tarball of a scoped package
 * ```typescript
 * tarballStem('@scope/core') // 'scope-core'
 * ```
 */
export function tarballStem(packageName: string): string {
  return (packageName.startsWith('@') ? packageName.slice(1) : packageName).split('/').join('-')
}

/**
 * Brings the tarball pins of the projects that test a package to its new version: an e2e project
 * installs the package as `file:<path>/<stem>-<version>.tgz`, and the pin names the version. Where
 * the project has a package-lock.json, the lock follows its manifest.
 *
 * @param packageName - The npm package name that was updated
 * @param newVersion - The new version to set
 * @param workspaceRoot - The workspace root directory
 * @param dependents - The projects that depend on the package without importing it
 * @param dryRun - If true, don't actually write
 * @returns The manifests and locks whose pin was brought to the new version, workspace-relative
 *
 * @example Repinning the e2e project of a package after its bump
 * ```typescript
 * updateE2eDependencies('@scope/core', '1.1.0', '/repo', [{ root: 'e2e/core' }], false)
 * // ['e2e/core/package.json', 'e2e/core/package-lock.json']
 * ```
 */
export function updateE2eDependencies(
  packageName: string,
  newVersion: string,
  workspaceRoot: string,
  dependents: readonly ProjectConfiguration[],
  dryRun: boolean
): string[] {
  const logger = getLogger().channel('updateE2eDependencies')
  try {
    logger.step(`updating e2e dependencies for "${packageName}" to version "${newVersion}" (dryRun: ${dryRun})`)
    const updatedFiles: string[] = []

    if (dependents.length === 0) {
      logger.step(`no project depends on "${packageName}" implicitly, returning empty`)
      return updatedFiles
    }
    logger.step(`found ${dependents.length} dependent project(s) to check`)
    const tgzPrefix = `${tarballStem(packageName)}-`
    const newTgzName = `${tgzPrefix}${newVersion}.tgz`
    logger.step(`looking for tgz references with prefix "${tgzPrefix}" to replace with "${newTgzName}"`)
    logger.step('checking files')

    for (const dependent of dependents) {
      const relativePath = posix.join(dependent.root, 'package.json')
      const packageJsonPath = join(workspaceRoot, relativePath)
      const pkg = readPackageJsonIfExists(packageJsonPath)
      if (!pkg) {
        logger.item(`"${dependent.root}" carries no package.json, skipping`)
        continue
      }

      logger.item(`"${relativePath}"`)
      const currentValue = getProductionDependencies(pkg)[packageName]

      if (typeof currentValue === 'string' && isTgzReference(currentValue, tgzPrefix)) {
        const newValue = replaceTgzInValue(currentValue, tgzPrefix, newTgzName)
        if (newValue !== currentValue) {
          logger.item(`  updating tgz reference from "${currentValue}" to "${newValue}"`)
          if (!dryRun) {
            replaceTgzReference(packageJsonPath, packageName, tgzPrefix, newTgzName)
            logger.item(`  updated "${relativePath}"`)
          } else {
            logger.item(`  dry run - would update "${relativePath}"`)
          }
          updatedFiles.push(relativePath)
        }

        // why: a lock left at the old tarball disagrees with its manifest from the bump until someone installs by hand
        const lockRelativePath = posix.join(dependent.root, 'package-lock.json')
        const lockPath = join(workspaceRoot, lockRelativePath)
        const lock = readFileIfExists(lockPath)
        const repinned = lock === null ? null : repinLockTarball(lock, packageName, tgzPrefix, newTgzName, newVersion)
        if (repinned !== null) {
          if (!dryRun) writeFileContent(lockPath, repinned)
          logger.item(`  ${dryRun ? 'dry run - would update' : 'updated'} "${lockRelativePath}"`)
          updatedFiles.push(lockRelativePath)
        }
      }
    }

    logger.info(`updated ${updatedFiles.length} e2e package(s) for "${packageName}"${dryRun ? ' (dry run)' : ''}`)
    return updatedFiles
  } catch (error) {
    logger.error(String(error))
    return []
  }
}
