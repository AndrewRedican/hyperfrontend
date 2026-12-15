import type { RunOutcome } from '../pipeline/execute'
import type { PlanTask } from '../pipeline/model'
import type { TargetSettings } from './targets'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir, writeTree } from '@hyperfrontend/testing/fs'
import { coverageDirectoryOf, coverageTotalsOf, TEST_EXECUTOR, withCoverage } from './coverage'

const directory = useTempDir({ prefix: 'coverage-' })

/** A merged report of one file: three of four lines, one of two branches, both functions. */
const LCOV = [
  'SF:libs/a/src/a.ts',
  'FN:1,a',
  'FN:3,b',
  'FNDA:1,a',
  'FNDA:2,b',
  'BRDA:2,0,0,1',
  'BRDA:2,0,1,0',
  'DA:1,1',
  'DA:2,1',
  'DA:3,1',
  'DA:4,0',
  'end_of_record',
  '',
].join('\n')

/** The totals of that report. */
const TOTALS = { lines: { covered: 3, total: 4 }, branches: { covered: 1, total: 2 }, functions: { covered: 2, total: 2 } }

/** A test target run by the test executor with no options. */
const TEST: TargetSettings = { executor: TEST_EXECUTOR, options: {} }

/** A successful outcome. */
const SUCCESS: RunOutcome = { outcome: 'success', exitCode: 0, log: null, detail: null }

/**
 * A task of the library.
 *
 * @param target - Its target
 * @returns A light Linux task of `lib-a`
 */
function task(target: string): PlanTask {
  return {
    id: `lib-a:${target}`,
    project: 'lib-a',
    target,
    environment: 'linux',
    needs: [],
    weight: 'light',
    reasons: [],
    command: [],
    env: {},
  }
}

/**
 * Reads a task's coverage from the case's workspace.
 *
 * @param target - The task's target
 * @param outcome - What it ended as
 * @param settings - How its target resolves
 * @param root - The project's root, or null for a project the graph does not know
 * @returns The outcome as the pipeline records it
 */
function measured(
  target: string,
  outcome: RunOutcome = SUCCESS,
  settings: TargetSettings = TEST,
  root: string | null = 'libs/a'
): RunOutcome {
  return withCoverage(task(target), outcome, { root: directory.path, projectRootOf: () => root, settingsOf: () => settings })
}

describe('coverageDirectoryOf', () => {
  it("is the target's directory with the project's root put in", () => {
    expect(coverageDirectoryOf({ executor: TEST_EXECUTOR, options: { coverageDirectory: 'coverage/{projectRoot}/unit' } }, 'libs/a')).toBe(
      'coverage/libs/a/unit'
    )
  })

  it('is coverage under the project root where the target names none', () => {
    expect(coverageDirectoryOf(TEST, 'libs/a')).toBe('coverage/libs/a')
  })
})

describe('coverageTotalsOf', () => {
  it("counts lcov's hit as covered and its found as total", () => {
    writeTree(directory.path, { 'lcov.info': LCOV })
    expect(coverageTotalsOf(join(directory.path, 'lcov.info'))).toEqual(TOTALS)
  })
})

describe('withCoverage', () => {
  it('adds what a successful test task of the test executor measured', () => {
    writeTree(directory.path, { 'coverage/libs/a/lcov.info': LCOV })
    expect(measured('test')).toEqual({ ...SUCCESS, coverage: TOTALS })
  })

  it("reads the report from the target's own directory", () => {
    writeTree(directory.path, { 'out/a/lcov.info': LCOV })
    expect(measured('test', SUCCESS, { executor: TEST_EXECUTOR, options: { coverageDirectory: 'out/a' } }).coverage).toEqual(TOTALS)
  })

  it.each([
    ['an e2e task, on the test executor too', 'e2e', SUCCESS, TEST, 'libs/a'],
    ['a test task that failed', 'test', { ...SUCCESS, outcome: 'failure', exitCode: 1 }, TEST, 'libs/a'],
    ['a test task of another executor', 'test', SUCCESS, { executor: 'other:run', options: {} }, 'libs/a'],
    ['a task of a project the graph does not know', 'test', SUCCESS, TEST, null],
  ] as const)('adds nothing for %s', (_case, target, outcome, settings, root) => {
    writeTree(directory.path, { 'coverage/libs/a/lcov.info': LCOV })
    expect(measured(target, outcome, settings, root)).toEqual(outcome)
  })

  it('adds the tests and spec files that passed close to their time limit', () => {
    const nearLimit = [{ file: 'src/a.spec.ts', test: null, durationMs: 271_400, limitMs: 300_000 }]
    writeTree(directory.path, { 'coverage/libs/a/near-limit.json': nearLimit })
    expect(measured('test')).toEqual({ ...SUCCESS, nearLimit })
  })

  it('adds nothing where nothing came close to its time limit', () => {
    writeTree(directory.path, { 'coverage/libs/a/near-limit.json': '[]' })
    expect(measured('test')).toEqual(SUCCESS)
  })

  it('adds nothing where the runner wrote no report', () => {
    expect(measured('test')).toEqual(SUCCESS)
  })
})
