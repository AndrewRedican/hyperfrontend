/**
 * The `typecheck` executor: the TypeScript compiler over a project's library and spec
 * configurations, emitting nothing.
 *
 * @module executors/typecheck/executor
 */

import type { ExecutorContext, ExecutorResult } from '../../runner/contract'
import type { Compiler } from './linked'
import type { TypecheckExecutorOptions } from './options'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { logger } from '../shared/logger'
import { overridesOf, resolveFromEngine, resolveFromWorkspace } from '../shared/workspace'
import { checkLinked } from './linked'

/** The compiler's own entry script, as a module specifier. */
const TSC_SCRIPT = 'typescript/bin/tsc'

/** The compiler as a library, as a module specifier. */
const TSC_LIBRARY = 'typescript'

/**
 * Typecheck executor for the projects of a workspace.
 *
 * Runs the TypeScript compiler in --noEmit mode over the library config and,
 * when the project has one, the spec config. Specs run with their types
 * stripped, so this is the only step that type checks them. Where the clone
 * overrides sources, the check reads an overridden package from those sources.
 *
 * @param options - Executor options including the tsconfig paths
 * @param context - The workspace, the project and the target the task runs on
 * @returns An object indicating success or failure of the type check
 *
 * @example A `typecheck` target with the default configurations
 * ```json
 * {
 *   "targets": {
 *     "typecheck": { "executor": "@hyperfrontend/workspace:typecheck" }
 *   }
 * }
 * ```
 * `npx hf run lib-core:typecheck` checks `libs/core/tsconfig.lib.json`, then `libs/core/tsconfig.spec.json` when that file exists; `--tsConfig=libs/core/tsconfig.json` names another.
 */
export async function typecheckExecutor(options: TypecheckExecutorOptions, context: ExecutorContext): Promise<ExecutorResult> {
  const projectName = context.projectName
  if (!projectName) {
    logger.error('No project name provided')
    return { success: false }
  }

  const projectConfig = context.projects[projectName]
  if (!projectConfig) {
    logger.error(`Could not find project configuration for ${projectName}`)
    return { success: false }
  }

  const projectRoot = projectConfig.root
  const workspaceRoot = context.root

  const tsConfigPath = options.tsConfig ? join(workspaceRoot, options.tsConfig) : join(workspaceRoot, projectRoot, 'tsconfig.lib.json')
  if (!existsSync(tsConfigPath)) {
    logger.error(`TypeScript config not found: ${tsConfigPath}`)
    return { success: false }
  }

  const tsConfigPaths = [tsConfigPath]
  if (options.specTsConfig) {
    const specTsConfigPath = join(workspaceRoot, options.specTsConfig)
    if (!existsSync(specTsConfigPath)) {
      logger.error(`TypeScript spec config not found: ${specTsConfigPath}`)
      return { success: false }
    }
    tsConfigPaths.push(specTsConfigPath)
  } else {
    const defaultSpecTsConfigPath = join(workspaceRoot, projectRoot, 'tsconfig.spec.json')
    if (existsSync(defaultSpecTsConfigPath)) tsConfigPaths.push(defaultSpecTsConfigPath)
  }

  // why: the launcher in node_modules/.bin is a shell script on POSIX and a .cmd shim on Windows, so the compiler's own entry script runs on the current Node binary instead
  // why: the engine's own TypeScript comes first, so the check runs on the compiler the build runs on, and a TypeScript the workspace installed that ships no tsc script (7 and later) does not get in the way
  const tscScript = resolveFromEngine(TSC_SCRIPT) ?? resolveFromWorkspace(workspaceRoot, TSC_SCRIPT)
  if (tscScript === null) {
    logger.error(`TypeScript compiler not found: nothing resolves ${TSC_SCRIPT} beside the engine or from ${workspaceRoot}`)
    logger.error(
      "Run npm install so the engine's typescript dependency is present, or install typescript 5 at the workspace root; TypeScript 7 ships no tsc script."
    )
    return { success: false }
  }

  logger.info(`Type checking ${projectName}...`)

  // why: a package the clone overrides is checked from its sources, which the compiler's command line cannot be told for the files of one directory alone, so the compiler runs in this process
  const linked = (await overridesOf(workspaceRoot))?.linked ?? []
  const library = linked.length === 0 ? null : (resolveFromEngine(TSC_LIBRARY) ?? resolveFromWorkspace(workspaceRoot, TSC_LIBRARY))
  if (linked.length > 0 && library === null) {
    logger.error(`TypeScript compiler not found: nothing resolves ${TSC_LIBRARY}, which checks the sources the clone overrides`)
    return { success: false }
  }
  const compiler = library === null ? null : (createRequire(import.meta.url)(/* hf-graph: opaque */ library) as Compiler)
  const passes = (configPath: string): boolean => {
    if (compiler !== null) return checkLinked(compiler, configPath, linked, (text) => void process.stdout.write(text))
    try {
      execFileSync(process.execPath, [tscScript, '--noEmit', '-p', configPath], { cwd: workspaceRoot, stdio: 'inherit', encoding: 'utf-8' })
      return true
    } catch {
      return false
    }
  }

  // why: every config is checked even after one fails, so a single run reports all of the project's errors
  let success = true
  for (const configPath of tsConfigPaths) {
    logger.info(`  Using config: ${configPath}`)
    if (passes(configPath)) continue
    logger.error(`  Type check failed for config: ${configPath}`)
    success = false
  }

  if (success) logger.info(`Type check passed for ${projectName}`)
  else logger.error(`Type check failed for ${projectName}`)
  return { success }
}
