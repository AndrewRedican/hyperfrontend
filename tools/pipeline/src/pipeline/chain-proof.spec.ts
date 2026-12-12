import type { Chain, Outcome as OutcomeName, PlanTask, RunResults, TaskResult } from './model'
import { describe, expect, it } from '@hyperfrontend/testing'
import { chainOn, chainProof } from './chain-proof'
import { Outcome } from './model'

const TREE = 'fca0320ddef6edca6aa4e77b170acd872b12949f'

/**
 * A planned task of a chain on Windows.
 *
 * @param id - The task id
 * @returns The task
 */
function planned(id: string): PlanTask {
  const [project = '', target = ''] = id.split(':')
  return { id, project, target, environment: 'windows', needs: [], weight: 'light', reasons: [], command: [], env: {} }
}

/** The chains of the plan: one library with three tasks on Windows and one on Linux, and another with one task on Windows. */
const CHAINS: readonly Chain[] = [
  { project: 'lib-a', environment: 'windows', order: 0, tasks: ['lib-a:build', 'lib-a:test', 'lib-a:e2e'].map(planned) },
  { project: 'lib-a', environment: 'linux', order: 0, tasks: [{ ...planned('lib-a:lint'), environment: 'linux' }] },
  { project: 'lib-b', environment: 'windows', order: 1, tasks: [planned('lib-b:test')] },
]

/**
 * A task as a leg's record holds it.
 *
 * @param id - The task id
 * @param outcome - How it ended
 * @param detail - Why, for a task that was skipped or cancelled
 * @returns The result
 */
function ended(id: string, outcome: OutcomeName = Outcome.Success, detail: string | null = null): TaskResult {
  const { project, target, environment } = planned(id)
  const exitCode = outcome === Outcome.Success ? 0 : null
  return { id, project, target, environment, reasons: [], outcome, exitCode, detail, startedAt: 0, endedAt: 1, durationMs: 1, log: null }
}

/**
 * The record of the Windows leg.
 *
 * @param tasks - The tasks that ended
 * @param changes - What the record holds differently
 * @returns The record, complete and standing on the plan's tree unless the changes say otherwise
 */
function record(tasks: readonly TaskResult[], changes: Partial<RunResults> = {}): RunResults {
  return {
    environment: 'windows',
    base: 'all',
    head: null,
    mode: 'all',
    startedAt: 0,
    endedAt: 1,
    durationMs: 1,
    complete: true,
    tasks,
    tested: { tree: TREE, head: null, base: null, merge: null },
    ...changes,
  }
}

/** Every task of both chains on Windows, each a success. */
const GREEN = [ended('lib-a:build'), ended('lib-a:test'), ended('lib-a:e2e'), ended('lib-b:test')]

/**
 * Asks for the proof of a project's chain on Windows.
 *
 * @param results - The leg's record
 * @param project - Whose chain is asked about
 * @returns Why the record is no proof, or null
 */
function proof(results: RunResults, project = 'lib-a'): string | null {
  return chainProof({ chains: CHAINS, tree: TREE, results, project, leg: 'windows' })
}

describe('chainOn', () => {
  it('finds the chain of a project on a leg', () => {
    expect(chainOn(CHAINS, 'lib-a', 'linux')?.tasks.map((task) => task.id)).toEqual(['lib-a:lint'])
  })

  it.each([
    ['lib-b', 'linux'],
    ['lib-c', 'windows'],
  ])('finds none for %s on %s', (project, leg) => {
    expect(chainOn(CHAINS, project, leg)).toBeUndefined()
  })
})

describe('chainProof', () => {
  it('is proven by a record that holds every task of the chain as a success', () => {
    expect(proof(record(GREEN))).toBeNull()
  })

  it('asks nothing of a project the plan gives no chain on the leg', () => {
    expect(proof(record([]), 'lib-c')).toBeNull()
  })

  it('is proven for one chain while another chain of the leg failed', () => {
    const results = record([ended('lib-a:build'), ended('lib-a:test', Outcome.Failure), ended('lib-b:test')])
    expect({ a: proof(results), b: proof(results, 'lib-b') }).toEqual({
      a: 'lib-a (windows) did not succeed: lib-a:test failed, and 1 more of its 3 tasks did not succeed',
      b: null,
    })
  })

  it('names the failure before the tasks it kept from running, wherever the record lists it', () => {
    const results = record([
      ended('lib-a:e2e', Outcome.Skipped, 'prerequisite-failed: lib-a:build'),
      ended('lib-a:test', Outcome.Skipped, 'prerequisite-failed: lib-a:build'),
      ended('lib-a:build', Outcome.Failure),
    ])
    expect(proof(results)).toBe('lib-a (windows) did not succeed: lib-a:build failed, and 2 more of its 3 tasks did not succeed')
  })

  it('is proven for a chain that ended before the leg was stopped, and names what the stop cut short in another', () => {
    const results = record([ended('lib-b:test'), ended('lib-a:build')], {
      complete: false,
      running: [{ ...planned('lib-a:test'), startedAt: 5 }],
    })
    expect({ a: proof(results), b: proof(results, 'lib-b') }).toEqual({
      a: 'lib-a (windows) did not succeed: lib-a:test was still running when the leg stopped, and 1 more of its 3 tasks did not succeed',
      b: null,
    })
  })

  it('names a task the leg never started', () => {
    expect(proof(record([ended('lib-a:build'), ended('lib-a:test')], { complete: false }))).toBe(
      'lib-a (windows) did not succeed: lib-a:e2e never started'
    )
  })

  it.each([
    [Outcome.Cancelled, 'cancelled: the run was interrupted', 'lib-a:test was cancelled (cancelled: the run was interrupted)'],
    [Outcome.Cancelled, null, 'lib-a:test was cancelled'],
    [Outcome.Skipped, 'prerequisite-failed: lib-z:build', 'lib-a:test was skipped (prerequisite-failed: lib-z:build)'],
    [Outcome.Skipped, null, 'lib-a:test was skipped'],
  ])('names a task that was %s with the detail %s', (outcome, detail, text) => {
    const results = record([ended('lib-a:build'), ended('lib-a:test', outcome, detail), ended('lib-a:e2e')])
    expect(proof(results)).toBe(`lib-a (windows) did not succeed: ${text}`)
  })

  it('ranks a cancellation before a task still running, a skip and a task that never started', () => {
    const results = record([ended('lib-a:test', Outcome.Skipped, 'x'), ended('lib-a:build', Outcome.Cancelled, 'y')], { complete: false })
    expect(proof(results)).toBe('lib-a (windows) did not succeed: lib-a:build was cancelled (y), and 2 more of its 3 tasks did not succeed')
  })

  it('refuses the record of another leg', () => {
    expect(proof(record(GREEN, { environment: 'macos' }))).toBe('the results handed for windows are those of macos')
  })

  it('refuses a record that stands on another tree than the plan', () => {
    const results = record(GREEN, { tested: { tree: '0123456789abcdef', head: null, base: null, merge: null } })
    expect(proof(results)).toBe('the results of windows stand on the tree 0123456, and the plan on fca0320')
  })

  it('refuses a record that names no tree when the plan names one', () => {
    expect(proof(record(GREEN, { tested: undefined }))).toBe('the results of windows name no tree they stand on')
  })

  it('reads the record of a plan that named no tree by its tasks alone', () => {
    const results = record(GREEN, { tested: undefined })
    expect(chainProof({ chains: CHAINS, tree: undefined, results, project: 'lib-a', leg: 'windows' })).toBeNull()
  })
})
