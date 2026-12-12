import type { Recorded } from './compare'
import type { Environment, Origin, Outcome, Plan, PlanTask, RunResults, TaskResult } from './model'
import { from as arrayFrom } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import { compareRuns } from './compare'

const TREE = 'fca0320ddef6edca6aa4e77b170acd872b12949f'

/** Where a task a run kept really ran. */
const EARLIER: Origin = { run: 48738111159, attempt: 1, sha: '6de95be67', url: null, tree: TREE, node: 'v24.24.0', endedAt: 5 }

/**
 * A planned task.
 *
 * @param id - The task id
 * @param environment - Where it runs
 * @returns The task
 */
function planned(id: string, environment: Environment): PlanTask {
  const [project = '', target = ''] = id.split(':')
  return { id, project, target, environment, needs: [], weight: 'light', reasons: [], command: [], env: {} }
}

/**
 * A plan of some tasks, one chain per leg.
 *
 * @param tasks - The task ids of each leg
 * @param tree - The tree the plan stands on, when it names one
 * @returns An affected plan off main with those tasks and nothing else
 */
function planOf(tasks: Partial<Record<Environment, readonly string[]>>, tree?: string): Plan {
  const environments = keys(tasks) as Environment[]
  return {
    base: '9b958673a4e77b170acd872b12949f',
    head: null,
    mode: 'affected',
    main: false,
    targets: [],
    drift: [],
    skipped: [],
    environments,
    chains: environments.map((environment, order) => ({
      project: 'lib-a',
      environment,
      order,
      tasks: (tasks[environment] ?? []).map((id) => planned(id, environment)),
    })),
    ...(tree === undefined ? {} : { tested: { tree, head: null, base: null, merge: null } }),
  }
}

/**
 * A task as a run's results hold it.
 *
 * @param id - The task id
 * @param outcome - How it ended
 * @param changes - What the result holds differently
 * @returns The result
 */
function ended(id: string, outcome: Outcome = 'success', changes: Partial<TaskResult> = {}): TaskResult {
  return {
    ...planned(id, 'linux'),
    outcome,
    exitCode: 0,
    detail: null,
    startedAt: 0,
    endedAt: 2000,
    durationMs: 2000,
    log: null,
    ...changes,
  }
}

/**
 * The results of one leg.
 *
 * @param environment - Which leg the results are of
 * @param tasks - Its tasks
 * @param changes - What the results hold differently
 * @returns The results
 */
function leg(environment: Environment, tasks: readonly TaskResult[], changes: Partial<RunResults> = {}): RunResults {
  return {
    environment,
    base: 'all',
    head: null,
    mode: 'affected',
    startedAt: 0,
    endedAt: 1,
    durationMs: 1,
    complete: true,
    tasks,
    node: 'v24.24.0',
    ...changes,
  }
}

/**
 * A task a run kept from an earlier run without running it.
 *
 * @param id - The task id
 * @returns The result, a success with no times
 */
function kept(id: string): TaskResult {
  return ended(id, 'success', { inherited: EARLIER, startedAt: null, endedAt: null, durationMs: 0 })
}

describe('compareRuns', () => {
  it('sets the run of a pull request beside the run of its merge on the same tree', () => {
    const pull: Recorded = {
      name: 'the pull request',
      plan: planOf({ linux: ['lib-a:test', 'lib-a:build'], windows: ['lib-a:test'] }, TREE),
      results: [leg('linux', [kept('lib-a:test'), ended('lib-a:build')]), leg('windows', [kept('lib-a:test')])],
    }
    const main: Recorded = {
      name: 'main',
      plan: planOf({ linux: ['lib-a:test', 'lib-a:build', 'lib-a:publish'], windows: ['lib-a:test'] }, TREE),
      results: [
        leg('linux', [ended('lib-a:test'), ended('lib-a:build'), ended('lib-a:publish', 'skipped', { startedAt: null, endedAt: null })]),
        leg('windows', [ended('lib-a:test', 'failure', { durationMs: 272_000 })]),
      ],
    }
    expect(compareRuns(pull, main)).toEqual([
      '## the pull request and main',
      '',
      'Both stand on the tree fca0320: every task the two share read the same files.',
      '',
      '|  | the pull request | main |',
      '| --- | --- | --- |',
      '| base | 9b95867 | 9b95867 |',
      '| planned tasks | 3 | 4 |',
      '| linux | Node.js v24.24.0: 1 ran, 1 kept, 0 did not succeed | Node.js v24.24.0: 3 ran, 0 kept, 1 did not succeed |',
      '| windows | Node.js v24.24.0: 0 ran, 1 kept, 0 did not succeed | Node.js v24.24.0: 1 ran, 0 kept, 1 did not succeed |',
      '',
      'Planned by the pull request alone: nothing.',
      'Planned by main alone: 1 tasks (1 publish on linux).',
      '2 tasks that the pull request kept from an earlier run without running them ran in main.',
      '',
      '### Ended differently (1)',
      '',
      '| leg | task | the pull request | main |',
      '| --- | --- | --- | --- |',
      '| windows | `lib-a:test` | success, kept from run 48738111159 | failure in 4m 32s |',
    ])
  })

  it('says so when no task both ran ended differently', () => {
    const run: Recorded = { name: 'one', plan: planOf({ linux: ['lib-a:test'] }, TREE), results: [leg('linux', [ended('lib-a:test')])] }
    expect(compareRuns(run, { ...run, name: 'other' }).slice(-4)).toEqual([
      'Planned by other alone: nothing.',
      '0 tasks that one kept from an earlier run without running them ran in other.',
      '',
      'No task both ran ended differently.',
    ])
  })

  it('names two different trees', () => {
    const one: Recorded = { name: 'one', plan: planOf({ linux: ['lib-a:test'] }, TREE), results: [] }
    const other: Recorded = { name: 'other', plan: planOf({ linux: ['lib-a:test'] }, '0123456789'), results: [] }
    expect(compareRuns(one, other)[2]).toBe('They stand on different trees, fca0320 and 0123456.')
  })

  it('reads the tree off the results of a run that left no plan', () => {
    const tested = { tree: TREE, head: null, base: null, merge: null }
    const one: Recorded = { name: 'one', plan: null, results: [leg('linux', []), leg('windows', [], { tested })] }
    const other: Recorded = { name: 'other', plan: planOf({}, TREE), results: [] }
    expect(compareRuns(one, other).slice(2, 10)).toEqual([
      'Both stand on the tree fca0320: every task the two share read the same files.',
      '',
      '|  | one | other |',
      '| --- | --- | --- |',
      '| base | — | 9b95867 |',
      '| planned tasks | 0 | 0 |',
      '| linux | Node.js v24.24.0: 0 ran, 0 kept, 0 did not succeed | — |',
      '| windows | Node.js v24.24.0: 0 ran, 0 kept, 0 did not succeed | — |',
    ])
  })

  it.each([
    ['neither the plan nor the results name one', { name: 'one', plan: planOf({}), results: [leg('linux', [])] }],
    ['the run left nothing', { name: 'one', plan: null, results: [] }],
  ])('cannot tell whether the runs checked the same files when %s', (_, one) => {
    const other: Recorded = { name: 'other', plan: planOf({}, TREE), results: [] }
    const untold = 'One of the two names no tree, so whether they checked the same files cannot be told.'
    expect([compareRuns(one, other)[2], compareRuns(other, one)[2]]).toEqual([untold, untold])
  })

  it('marks a leg that was cut short and one that names no Node.js release', () => {
    const one: Recorded = { name: 'one', plan: null, results: [leg('linux', [ended('lib-a:test')], { complete: false, node: undefined })] }
    expect(compareRuns(one, { name: 'other', plan: null, results: [] })[8]).toBe(
      '| linux | Node.js unknown: 1 ran, 0 kept, 0 did not succeed, cut short | — |'
    )
  })

  it('counts what only the first run planned, by target and leg', () => {
    const one: Recorded = {
      name: 'one',
      plan: planOf({ linux: ['lib-a:test', 'lib-b:test', 'lib-a:build'], macos: ['lib-a:test'] }),
      results: [],
    }
    const other: Recorded = { name: 'other', plan: planOf({ linux: ['lib-a:build'] }), results: [] }
    expect(compareRuns(one, other).slice(9, 11)).toEqual([
      'Planned by one alone: 3 tasks (2 test on linux, 1 test on macos).',
      'Planned by other alone: nothing.',
    ])
  })

  it('lists the tasks that ended differently with the failures first, and says how each ended', () => {
    const one: Recorded = {
      name: 'one',
      plan: null,
      results: [
        leg('linux', [
          ended('lib-a:build', 'failure'),
          ended('lib-a:e2e', 'success', { inherited: { ...EARLIER, run: null, sha: null } }),
          ended('lib-a:lint'),
          ended('lib-a:test'),
          ended('lib-a:typecheck'),
          ended('lib-z:only-here'),
        ]),
      ],
    }
    const other: Recorded = {
      name: 'other',
      plan: null,
      results: [
        leg('linux', [
          ended('lib-a:build'),
          ended('lib-a:e2e', 'skipped', { startedAt: null, endedAt: null, durationMs: 0 }),
          ended('lib-a:lint', 'cancelled'),
          ended('lib-a:test', 'failure', { durationMs: 500 }),
          ended('lib-a:typecheck'),
        ]),
      ],
    }
    expect(compareRuns(one, other).slice(-8)).toEqual([
      '### Ended differently (4)',
      '',
      '| leg | task | one | other |',
      '| --- | --- | --- | --- |',
      '| linux | `lib-a:test` | success in 2s | failure in 0.5s |',
      '| linux | `lib-a:lint` | success in 2s | cancelled in 2s |',
      '| linux | `lib-a:e2e` | success, kept from a local run | skipped |',
      '| linux | `lib-a:build` | failure in 2s | success in 2s |',
    ])
  })

  it('counts the tasks that ended differently past the first forty', () => {
    const ids = arrayFrom({ length: 42 }, (_, index) => `lib-${String(index).padStart(2, '0')}:test`)
    const one: Recorded = {
      name: 'one',
      plan: null,
      results: [
        leg(
          'linux',
          ids.map((id) => ended(id))
        ),
      ],
    }
    const other: Recorded = {
      name: 'other',
      plan: null,
      results: [
        leg(
          'linux',
          ids.map((id) => ended(id, 'failure'))
        ),
      ],
    }
    const lines = compareRuns(one, other)
    expect({ title: lines.at(-45), rows: lines.length, first: lines.at(-41), last: lines.at(-1) }).toEqual({
      title: '### Ended differently (42)',
      rows: lines.length,
      first: '| linux | `lib-00:test` | success in 2s | failure in 2s |',
      last: '| | and 2 more | | |',
    })
  })
})
