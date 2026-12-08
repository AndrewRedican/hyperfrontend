/**
 * The coverage a test task measured, read as its process exits and before its slot starts another
 * task, so no later task of the slot can change the file first. Only a task of target `test` run by
 * the workspace's test executor that succeeded carries any.
 *
 * @module run-state/coverage
 */

import type { CoverageTotals } from '@hyperfrontend/forge/runs'
import type { RunOutcome } from '../pipeline/execute'
import type { PlanTask } from '../pipeline/model'
import type { TargetSettings } from './targets'
import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import { mergeLcov, overallTotals } from '@hyperfrontend/testing/coverage'
import { Outcome } from '../pipeline/model'

/** The executor whose runner writes the merged report coverage is read from. */
export const TEST_EXECUTOR = '@hyperfrontend/workspace:test'

/** The target whose coverage is reported. */
const TEST_TARGET = 'test'

/** What reading a task's coverage needs. */
export interface CoverageSource {
  /** The workspace root, absolute. */
  readonly root: string
  /** A project's root, workspace-relative and POSIX, or null where the project is unknown. */
  readonly projectRootOf: (project: string) => string | null
  /** A project's target as the engine resolves it. */
  readonly settingsOf: (projectRoot: string, target: string) => TargetSettings
}

/**
 * Where the test executor writes a project's coverage, as it resolves it: the target's `coverageDirectory`, else `coverage/<projectRoot>`.
 *
 * @param settings - The test target's settings
 * @param projectRoot - The project's root, workspace-relative and POSIX
 * @returns The directory, workspace-relative
 */
export function coverageDirectoryOf(settings: TargetSettings, projectRoot: string): string {
  const configured = settings.options['coverageDirectory']
  return typeof configured === 'string' && configured !== ''
    ? configured.split('{projectRoot}').join(projectRoot)
    : posix.join('coverage', projectRoot)
}

/**
 * Lines, branches and functions of one merged report, as the contract counts them.
 *
 * @param lcovPath - The report, absolute
 * @returns The totals: `covered` is lcov's hit, `total` its found
 */
export function coverageTotalsOf(lcovPath: string): CoverageTotals {
  const { lines, branches, functions } = overallTotals(mergeLcov([lcovPath]).values())
  return {
    lines: { covered: lines.hit, total: lines.found },
    branches: { covered: branches.hit, total: branches.found },
    functions: { covered: functions.hit, total: functions.found },
  }
}

/**
 * A task's outcome with the coverage it measured, where it is a successful test task of the test executor whose report exists.
 *
 * @param task - The task that ended
 * @param outcome - What it ended as
 * @param source - The workspace and how its targets resolve
 * @returns The outcome, with `coverage` where one was measured
 */
export function withCoverage(task: PlanTask, outcome: RunOutcome, source: CoverageSource): RunOutcome {
  if (task.target !== TEST_TARGET || outcome.outcome !== Outcome.Success) return outcome
  const projectRoot = source.projectRootOf(task.project)
  if (projectRoot === null) return outcome
  const settings = source.settingsOf(projectRoot, task.target)
  if (settings.executor !== TEST_EXECUTOR) return outcome
  const lcovPath = join(source.root, coverageDirectoryOf(settings, projectRoot), 'lcov.info')
  return existsSync(lcovPath) ? { ...outcome, coverage: coverageTotalsOf(lcovPath) } : outcome
}
