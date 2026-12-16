import type { TestConfig } from './config'
import type { NearLimit } from './near-limit'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { findUnmeasuredFiles } from '../coverage/completeness'
import { findThresholdShortfalls, renderCoverageTable } from '../coverage/gate'
import { mergeLcov, renderLcov } from '../coverage/lcov'
import { NEAR_LIMIT_VAR } from '../lib/near-limit'
import { buildRunPlan, serialiseFileTimeout, serialiseMockLifecycle, serialiseModuleMap, serialiseSetupFiles } from './argv'
import { withDefaults } from './config'
import { gatherNearLimits, serialiseNearLimit } from './near-limit'
import { normalizePath, workspaceRelativePath } from './portable-paths'

/**
 * Where a run happens and what it reports against.
 */
export type RunContext = {
  /** Absolute path to the workspace root. */
  workspaceRoot: string
  /** Absolute path to the project root. */
  projectRoot: string
  /** Absolute path to the project's coverage output directory. */
  coverageDir: string
  /** Capture the runner's output instead of letting it reach the terminal. */
  silent?: boolean
}

/**
 * What a completed run reported.
 */
export type RunOutcome = {
  /** Whether every environment passed and every source file was measured. */
  success: boolean
  /** Human-readable reasons the run failed, empty when it passed. */
  failures: string[]
  /** The per-file coverage table, one string per line. */
  coverageTable: string[]
  /** The tests and spec files that passed above the project's share of their time limit, also in `near-limit.json` beside the coverage. */
  nearLimit: NearLimit[]
}

/**
 * Runs a project's tests, one invocation per declared environment, then verifies that
 * coverage accounted for every file the project asked to measure.
 *
 * @param config - The project's configuration.
 * @param context - Where the run happens and where coverage is written.
 * @returns Whether the run passed, with the reasons it did not.
 * @throws {Error} When the configuration declares a `fileTimeout` that is not a positive whole number, or a `nearLimitShare` outside 0 to 1.
 * @example Running a project and reporting its verdict
 * ```ts
 * const outcome = runProjectTests(config, {
 *   workspaceRoot: '/repo',
 *   projectRoot: '/repo/libs/example',
 *   coverageDir: '/repo/coverage/libs/example',
 * })
 * console.log(outcome.coverageTable.join('\n'))
 * if (!outcome.success) {
 *   console.error(outcome.failures.join('\n'))
 *   process.exitCode = 1
 * }
 * ```
 */
export function runProjectTests(config: TestConfig, context: RunContext): RunOutcome {
  const resolved = withDefaults(config)
  // why: a limit that cannot be honoured stops the run before it removes or starts anything.
  const fileTimeout = serialiseFileTimeout(resolved)
  const environments = resolved.environments.map((declared) => {
    const nearLimitPath = resolve(context.coverageDir, `near-limit.${declared.name}.json`)
    return { declared, nearLimitPath, nearLimit: serialiseNearLimit(resolved, nearLimitPath) }
  })
  const failures: string[] = []

  // why: the directory is this run's coverage output, so it has to hold what this run produced and nothing a previous tool left behind.
  rmSync(context.coverageDir, { recursive: true, force: true })
  mkdirSync(context.coverageDir, { recursive: true })

  const moduleMap = serialiseModuleMap(resolved)
  const mockLifecycle = serialiseMockLifecycle(resolved)
  const shared = {
    ...process.env,
    HF_TEST_WORKSPACE_ROOT: context.workspaceRoot,
    ...(moduleMap ? { HF_TEST_MODULE_MAP: moduleMap } : {}),
    ...(mockLifecycle ? { HF_TEST_MOCK_LIFECYCLE: mockLifecycle } : {}),
    ...(fileTimeout ? { HF_TEST_FILE_TIMEOUT_MS: fileTimeout } : {}),
  }
  // why: Node marks its own test children with this, and a child that inherits it refuses to run any files at all.
  delete shared['NODE_TEST_CONTEXT']

  const reports: string[] = []

  for (const { declared, nearLimit } of environments) {
    const plan = buildRunPlan(resolved, declared, context.projectRoot, context.coverageDir)
    const setupFiles = serialiseSetupFiles(declared, context.projectRoot)
    const environment = { ...shared, [NEAR_LIMIT_VAR]: nearLimit, ...(setupFiles ? { HF_TEST_SETUP_FILES: setupFiles } : {}) }

    const stdio = context.silent ? 'pipe' : 'inherit'
    // why: Node names each covered file by its real path but relative to the child's working directory, and Windows keeps a junction in that directory where Linux and macOS resolve it, so the child starts from the real path on every platform.
    const result = spawnSync(process.execPath, plan.argv, { cwd: realpathSync(context.projectRoot), stdio, env: environment })
    if (result.status !== 0) failures.push(`environment "${declared.name}" reported failures`)

    const lcovPath = resolve(context.projectRoot, plan.lcovPath)
    if (existsSync(lcovPath)) reports.push(lcovPath)
  }

  // why: the reports are merged rather than read one at a time, because a module evaluated again after `jest.resetModules` is a separate file to Node and one file to the gate.
  // why: Node names each file with the platform separator, and the table, the gate and the merged report all treat the path as a key, so it is made portable once here.
  const measured = [...mergeLcov(reports).values()].map((file) => ({ ...file, path: normalizePath(file.path) }))

  // why: coverage services match a report's paths against the repository tree, so the merged report names files from the workspace root rather than the project.
  writeFileSync(
    resolve(context.coverageDir, 'lcov.info'),
    renderLcov(
      measured.map((file) => ({
        ...file,
        path: workspaceRelativePath(context.workspaceRoot, resolve(context.projectRoot, file.path)),
      }))
    )
  )
  failures.push(...findThresholdShortfalls(measured, resolved.coverageThresholds))

  // why: Node omits files no test loaded, so a wholly untested source file would otherwise pass a full-coverage gate.
  // why: a run that produced no report at all lands here too, and every included file is then correctly reported unmeasured.
  const { missing } = findUnmeasuredFiles(measured, context.projectRoot, resolved.coverageInclude, resolved.coverageExclude)
  if (missing.length > 0) failures.push(`no test loaded these files, so coverage never measured them:\n  ${missing.join('\n  ')}`)

  return {
    success: failures.length === 0,
    failures,
    coverageTable: renderCoverageTable(measured),
    nearLimit: gatherNearLimits(
      environments.map(({ nearLimitPath }) => nearLimitPath),
      context.coverageDir
    ),
  }
}
