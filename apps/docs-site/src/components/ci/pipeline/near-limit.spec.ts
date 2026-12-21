import type { Execution, ExecutionChain, ExecutionTask, NearLimit } from '@/lib/ci/execution'
import { describe, expect, it } from 'vitest'
import { nearLimitLine, nearLimitOfRun } from './near-limit'

/** A test of the fixtures that passed at nine tenths of a five-minute limit. */
const ENTRY: NearLimit = { file: 'src/a.spec.ts', test: 'reads a file', durationMs: 270_000, limitMs: 300_000 }

/**
 * An ended task.
 *
 * @param id - `<project>:<target>`
 * @param nearLimit - Its near-limit entries, or undefined for a task that carries none
 * @returns The task, on linux
 */
function task(id: string, nearLimit?: readonly NearLimit[]): ExecutionTask {
  const [project = '', target = ''] = id.split(':')
  const ended: ExecutionTask = {
    id,
    project,
    target,
    environment: 'linux',
    weight: 'light',
    needs: [],
    state: 'success',
    exitCode: 0,
    detail: null,
    startedAt: 0,
    endedAt: 1,
    durationMs: 1,
    reasons: [],
    reasonsOmitted: 0,
  }
  return nearLimit === undefined ? ended : { ...ended, nearLimit }
}

/**
 * An execution of the given chains' tasks.
 *
 * @param tasks - The tasks of each chain
 * @returns An execution holding those chains, on linux
 */
function execution(...tasks: readonly ExecutionTask[][]): Execution {
  const chains: ExecutionChain[] = tasks.map((chainTasks, order) => ({
    project: chainTasks[0]?.project ?? '',
    environment: 'linux',
    order,
    tasks: chainTasks,
    status: 'success',
    startedAt: 0,
    endedAt: 1,
    url: null,
  }))
  return { chains } as unknown as Execution
}

describe('nearLimitLine', () => {
  it('names the file and the test, with the time, the limit and the share', () => {
    expect(nearLimitLine(ENTRY)).toBe('src/a.spec.ts > reads a file: 4m 30s of 5m 0s (90%)')
  })

  it('names the file alone for the file as a whole', () => {
    expect(nearLimitLine({ ...ENTRY, test: null })).toBe('src/a.spec.ts: 4m 30s of 5m 0s (90%)')
  })

  it('names the test alone where the runner named no file', () => {
    expect(nearLimitLine({ ...ENTRY, file: null })).toBe('reads a file: 4m 30s of 5m 0s (90%)')
  })

  it('says the test is unnamed where the runner named neither', () => {
    expect(nearLimitLine({ ...ENTRY, file: null, test: null })).toBe('an unnamed test: 4m 30s of 5m 0s (90%)')
  })

  it('rounds the share to a whole percent', () => {
    expect(nearLimitLine({ ...ENTRY, durationMs: 2_000, limitMs: 3_000 })).toBe('src/a.spec.ts > reads a file: 2s of 3s (67%)')
  })

  it('gives a limit of nothing a full share', () => {
    expect(nearLimitLine({ ...ENTRY, durationMs: 0, limitMs: 0 })).toBe('src/a.spec.ts > reads a file: 0s of 0s (100%)')
  })
})

describe('nearLimitOfRun', () => {
  it('counts every entry and opens the first task that holds one', () => {
    const run = execution(
      [task('lib-a:lint'), task('lib-a:test', [ENTRY])],
      [task('lib-b:test', [ENTRY, { ...ENTRY, test: 'writes a file' }])]
    )
    expect(nearLimitOfRun(run)).toEqual({ count: 3, first: { id: 'lib-a:test', environment: 'linux' } })
  })

  it('holds none for a run whose tasks carry none', () => {
    expect(nearLimitOfRun(execution([task('lib-a:test'), task('lib-a:build', [])]))).toEqual({ count: 0, first: null })
  })
})
