import type { Plan, RunResults } from './model'
import type { Rehearsal, Scenario } from './rehearse'
import { after as afterAll } from 'node:test'
import { fromEntries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import { RELEASE_WORKSPACE } from './__test-utils__/release'
import { createPipelineWorkspace } from './__test-utils__/workspace'
import { compareRuns } from './compare'
import { createPlan } from './plan'
import { rehearsalLines, rehearse } from './rehearse'

const TESTED = { tree: 'fca0320ddef6edca6aa4e77b170acd872b12949f', head: null, base: null, merge: null }

/** The publishes of the fixture: alpha, beta and gamma publish in a line, delta and epsilon alone. */
const EVERY_PUBLISH = { 'lib-alpha': null, 'lib-beta': null, 'lib-delta': null, 'lib-epsilon': null, 'lib-gamma': null }

/**
 * What became of each publish of a rehearsal.
 *
 * @param rehearsal - What the rehearsal showed
 * @returns Per package, null when it would publish, else what held it
 */
function publishes(rehearsal: Rehearsal): Record<string, string | null> {
  const linux = rehearsal.results.find((results) => results.environment === 'linux')
  const tasks = (linux?.tasks ?? []).filter((task) => task.target === 'publish')
  return fromEntries(tasks.map((task) => [task.project, task.outcome === 'success' ? null : `${task.outcome}: ${task.detail}`]))
}

/**
 * The tasks of a leg that did not succeed, publishes aside.
 *
 * @param rehearsal - What the rehearsal showed
 * @param leg - Which leg's tasks are read
 * @returns Each as `<task id> <outcome>`
 */
function short(rehearsal: Rehearsal, leg: string): string[] {
  const results = rehearsal.results.find((candidate) => candidate.environment === leg)
  return (results?.tasks ?? [])
    .filter((task) => task.outcome !== 'success' && task.target !== 'publish')
    .map((task) => `${task.id} ${task.outcome}`)
}

const workspace = createPipelineWorkspace(RELEASE_WORKSPACE)

afterAll(() => workspace.remove())

/** The plan of main: everything, with the publishes. */
const main: Plan = { ...createPlan({ graph: workspace.graph, changes: null, main: true }), tested: TESTED }

/** The plan of a pull request on the same tree: everything, without the publishes. */
const pull: Plan = { ...createPlan({ graph: workspace.graph, changes: null, main: false }), tested: TESTED }

describe('rehearse', () => {
  /**
   * Rehearses the plan of main under a scenario.
   *
   * @param scenario - What the tasks do
   * @returns What the rehearsal showed
   */
  const rehearsed = (scenario: Scenario = {}): Promise<Rehearsal> => rehearse(main, scenario)

  describe('a run in which nothing fails', () => {
    it('publishes every package, each sibling job a success, without reading what the jobs left', async () => {
      const rehearsal = await rehearsed()
      expect({
        publishes: publishes(rehearsal),
        jobs: rehearsal.jobs.map((job) => `${job.leg} ${job.outcome}`),
        said: rehearsal.said.slice(0, 2),
      }).toEqual({
        publishes: EVERY_PUBLISH,
        jobs: ['windows success', 'macos success'],
        said: ['the publishes wait on windows: the CI host says success', 'the publishes wait on macos: the CI host says success'],
      })
    })
  })

  describe('the validation of a pull request followed by the run of its merge', () => {
    it('plans on main every task the pull request ran and, beyond them, only the publishes', async () => {
      const validated = await rehearse(pull)
      const merged = await rehearsed()
      const lines = compareRuns(
        { name: 'the pull request', plan: pull, results: validated.results },
        { name: 'main', plan: main, results: merged.results }
      )
      expect(lines.filter((line) => line.startsWith('Both stand') || line.startsWith('Planned by') || line.startsWith('No task'))).toEqual([
        'Both stand on the tree fca0320: every task the two share read the same files.',
        'Planned by the pull request alone: nothing.',
        'Planned by main alone: 5 tasks (5 publish on linux).',
        'No task both ran ended differently.',
      ])
    })

    it('publishes every package on main from the outcomes the pull request recorded on the same tree', async () => {
      const validated = await rehearse(pull)
      const sibling = (results: RunResults): boolean => results.environment !== 'linux'
      const rehearsal = await rehearsed({ recorded: validated.results })
      expect({ publishes: publishes(rehearsal), taken: rehearsal.results.filter(sibling) }).toEqual({
        publishes: EVERY_PUBLISH,
        taken: validated.results.filter(sibling),
      })
    })

    it('holds back only the package whose test fails after the merge though it passed on the pull request', async () => {
      const validated = await rehearse(pull)
      const merged = await rehearsed({ fail: ['windows:lib-delta:test'] })
      const lines = compareRuns(
        { name: 'the pull request', plan: pull, results: validated.results },
        { name: 'main', plan: main, results: merged.results }
      )
      expect({ publishes: publishes(merged), differently: lines.slice(-1) }).toEqual({
        publishes: {
          ...EVERY_PUBLISH,
          'lib-delta': 'skipped: sibling-environment: lib-delta (windows) did not succeed: lib-delta:test failed',
        },
        differently: ['| windows | `lib-delta:test` | success in 0s | failure in 0s |'],
      })
    })
  })

  describe('one package failing on one operating system', () => {
    it('holds back that package and publishes every other', async () => {
      const rehearsal = await rehearsed({ fail: ['windows:lib-delta:test'] })
      expect({
        publishes: publishes(rehearsal),
        jobs: rehearsal.jobs.map((job) => `${job.leg} ${job.outcome}`),
        windows: short(rehearsal, 'windows'),
      }).toEqual({
        publishes: {
          ...EVERY_PUBLISH,
          'lib-delta': 'skipped: sibling-environment: lib-delta (windows) did not succeed: lib-delta:test failed',
        },
        jobs: ['windows failure', 'macos success'],
        windows: ['lib-delta:test failure'],
      })
    })

    it('holds back a package whose own chain fails on the leg that publishes, naming the task', async () => {
      const rehearsal = await rehearsed({ fail: ['linux:lib-delta:test'] })
      expect(publishes(rehearsal)).toEqual({ ...EVERY_PUBLISH, 'lib-delta': 'skipped: prerequisite-failed: lib-delta:test' })
    })
  })

  describe('independent packages with mixed outcomes', () => {
    it('holds back each failing package by its own leg and task, and publishes the rest', async () => {
      const rehearsal = await rehearsed({ fail: ['windows:lib-delta:test', 'macos:lib-epsilon:build'] })
      expect({ publishes: publishes(rehearsal), jobs: rehearsal.jobs.map((job) => `${job.leg} ${job.outcome}`) }).toEqual({
        publishes: {
          ...EVERY_PUBLISH,
          'lib-delta': 'skipped: sibling-environment: lib-delta (windows) did not succeed: lib-delta:test failed',
          'lib-epsilon': 'skipped: sibling-environment: lib-epsilon (macos) did not succeed: lib-epsilon:build failed',
        },
        jobs: ['windows failure', 'macos failure'],
      })
    })
  })

  describe('a failure within a line of packages that depend on one another', () => {
    it('holds back the failing package and every package that depends on it, each naming the root cause, and no other', async () => {
      const rehearsal = await rehearsed({ fail: ['windows:lib-alpha:test'] })
      const cause = 'sibling-environment: lib-alpha (windows) did not succeed: lib-alpha:test failed'
      expect(publishes(rehearsal)).toEqual({
        ...EVERY_PUBLISH,
        'lib-alpha': `skipped: ${cause}`,
        'lib-beta': `skipped: prerequisite-failed: lib-alpha:publish (${cause})`,
        'lib-gamma': `skipped: prerequisite-failed: lib-beta:publish, behind lib-alpha:publish (${cause})`,
      })
    })

    it('holds back only the packages after the failing one, and publishes the one before it', async () => {
      const rehearsal = await rehearsed({ fail: ['macos:lib-beta:test'] })
      const cause = 'sibling-environment: lib-beta (macos) did not succeed: lib-beta:test failed'
      expect(publishes(rehearsal)).toEqual({
        ...EVERY_PUBLISH,
        'lib-beta': `skipped: ${cause}`,
        'lib-gamma': `skipped: prerequisite-failed: lib-beta:publish (${cause})`,
      })
    })

    it('names the build that failed before the tasks of the chain it kept from running', async () => {
      const rehearsal = await rehearsed({ fail: ['windows:lib-alpha:build'] })
      expect({ alpha: publishes(rehearsal)['lib-alpha'], windows: short(rehearsal, 'windows') }).toEqual({
        alpha:
          'skipped: sibling-environment: lib-alpha (windows) did not succeed: lib-alpha:build failed, and 3 more of its 7 tasks did not succeed',
        windows: ['lib-alpha:build failure', 'e2e-alpha:e2e skipped', 'lib-alpha:smoke-floor skipped', 'lib-alpha:smoke-major skipped'],
      })
    })
  })

  describe('a leg that fails part-way or altogether', () => {
    it('publishes the packages whose chains ended before a leg was stopped, and holds back those it cut short', async () => {
      const rehearsal = await rehearsed({ stop: ['windows:lib-epsilon:typecheck'] })
      const held = publishes(rehearsal)
      expect({
        went: keys(held).filter((name) => held[name] === null),
        epsilon: held['lib-epsilon'],
        gamma: held['lib-gamma'],
        jobs: rehearsal.jobs.map((job) => `${job.leg} ${job.outcome}`),
        said: rehearsal.said[0],
      }).toEqual({
        went: ['lib-beta', 'lib-alpha', 'lib-delta'],
        epsilon:
          'skipped: sibling-environment: lib-epsilon (windows) did not succeed: lib-epsilon:typecheck was cancelled (rehearsed: the leg was stopped as the task started), and 1 more of its 4 tasks did not succeed',
        gamma:
          'skipped: sibling-environment: lib-gamma (windows) did not succeed: lib-gamma:typecheck was cancelled (cancelled: the run was interrupted before the task started), and 3 more of its 4 tasks did not succeed',
        jobs: ['windows cancelled', 'macos success'],
        said: 'the publishes wait on windows: the CI host says cancelled, so each publish is judged by its own chain in the results the job left',
      })
    })

    it('publishes nothing a leg that left no results was to prove, and says what could not be read', async () => {
      const rehearsal = await rehearsed({ lose: ['macos'] })
      const cause =
        'sibling-environment: macos concluded failure, and the results it left could not be read: the run holds no results of macos'
      expect({
        publishes: publishes(rehearsal),
        legs: rehearsal.results.map((results) => results.environment),
        jobs: rehearsal.jobs,
      }).toEqual({
        publishes: {
          'lib-alpha': `skipped: ${cause}`,
          'lib-beta': `skipped: prerequisite-failed: lib-alpha:publish (${cause})`,
          'lib-delta': `skipped: ${cause}`,
          'lib-epsilon': `skipped: ${cause}`,
          'lib-gamma': `skipped: prerequisite-failed: lib-beta:publish, behind lib-alpha:publish (${cause})`,
        },
        legs: ['windows', 'linux'],
        jobs: [
          { name: 'windows', leg: 'windows', state: 'ended', outcome: 'success' },
          { name: 'macos', leg: 'macos', state: 'ended', outcome: 'failure' },
        ],
      })
    })

    it('keeps the record of every task that ended on the leg that publishes, whatever the siblings did', async () => {
      const rehearsal = await rehearsed({ lose: ['macos', 'windows'], fail: ['linux:lib-delta:lint'] })
      const linux = rehearsal.results.find((results) => results.environment === 'linux')
      expect({
        complete: linux?.complete,
        tasks: linux?.tasks.length,
        failed: short(rehearsal, 'linux'),
        delta: publishes(rehearsal)['lib-delta'],
      }).toEqual({ complete: true, tasks: 59, failed: ['lib-delta:lint failure'], delta: 'skipped: prerequisite-failed: lib-delta:lint' })
    })
  })

  describe('the replay of what a run recorded', () => {
    it('judges the publishes by the recorded results of a sibling job that was killed part-way', async () => {
      const whole = await rehearsed()
      const windows = whole.results.find((results) => results.environment === 'windows') as RunResults
      const reached = windows.tasks.filter((task) => task.project !== 'lib-gamma' && task.id !== 'lib-delta:build')
      const killed: RunResults = {
        ...windows,
        complete: false,
        tasks: reached,
        running: [{ ...(windows.tasks.find((task) => task.id === 'lib-delta:build') as RunResults['tasks'][number]), startedAt: 5 }],
      }
      const rehearsal = await rehearsed({ recorded: [killed] })
      expect({ publishes: publishes(rehearsal), jobs: rehearsal.jobs.map((job) => `${job.leg} ${job.outcome}`) }).toEqual({
        publishes: {
          ...EVERY_PUBLISH,
          'lib-delta':
            'skipped: sibling-environment: lib-delta (windows) did not succeed: lib-delta:build was still running when the leg stopped',
          'lib-gamma':
            'skipped: sibling-environment: lib-gamma (windows) did not succeed: lib-gamma:typecheck never started, and 3 more of its 4 tasks did not succeed',
        },
        jobs: ['windows cancelled', 'macos success'],
      })
    })

    it('replays the recorded tasks of the leg that publishes and decides its publishes again', async () => {
      const first = await rehearsed({ fail: ['linux:lib-epsilon:test', 'windows:lib-delta:test'] })
      const replay = await rehearsed({ recorded: first.results })
      expect({ publishes: publishes(replay), linux: short(replay, 'linux') }).toEqual({
        publishes: publishes(first),
        linux: ['lib-epsilon:test failure'],
      })
    })

    it('decides again a publish the record holds as skipped, once the scenario no longer holds it', async () => {
      const first = await rehearsed({ lose: ['windows'] })
      const linux = first.results.filter((results) => results.environment === 'linux')
      expect(publishes(await rehearsed({ recorded: linux }))).toEqual(EVERY_PUBLISH)
    })

    it('runs as a success a task the plan gained since a record that ended, and cancels one a record cut short never reached', async () => {
      const whole = (await rehearsed()).results.find((results) => results.environment === 'linux') as RunResults
      const without = whole.tasks.filter((task) => task.id !== 'lib-delta:test')
      const ended = await rehearsed({ recorded: [{ ...whole, tasks: without }] })
      const cut = await rehearsed({ recorded: [{ ...whole, complete: false, tasks: without }] })
      expect({ ended: publishes(ended)['lib-delta'], cut: short(cut, 'linux'), held: publishes(cut)['lib-delta'] }).toEqual({
        ended: null,
        cut: ['lib-delta:test cancelled'],
        held: 'skipped: prerequisite-failed: lib-delta:test (rehearsed: the recorded leg stopped before the task)',
      })
    })
  })

  describe('a task that follows a publish', () => {
    it('is decided again in a replay, like the publish it follows', async () => {
      const follows = (chain: Plan['chains'][number]): boolean => chain.environment === 'linux' && chain.project === 'lib-delta'
      const announced: Plan = {
        ...main,
        chains: main.chains.map((chain) => {
          if (!follows(chain)) return chain
          const publish = chain.tasks.find((task) => task.target === 'publish') as Plan['chains'][number]['tasks'][number]
          const announce = { ...publish, id: 'lib-delta:announce', target: 'announce', needs: ['lib-delta:publish'] }
          const told = { ...publish, id: 'lib-delta:told', target: 'told', needs: ['lib-delta:announce'] }
          // why: the task that needs the announcement is listed before it, as a plan may list them
          return { ...chain, tasks: [told, ...chain.tasks, announce] }
        }),
      }
      const held = await rehearse(announced, { fail: ['windows:lib-delta:test'] })
      const linux = held.results.filter((results) => results.environment === 'linux')
      const replay = await rehearse(announced, { recorded: linux })
      const after = (rehearsal: Rehearsal): string[] =>
        (rehearsal.results.find((results) => results.environment === 'linux')?.tasks ?? [])
          .filter((task) => task.project === 'lib-delta' && ['publish', 'announce', 'told'].includes(task.target))
          .map((task) => `${task.target} ${task.outcome}`)
          .sort()
      expect({ held: after(held), replay: after(replay) }).toEqual({
        held: ['announce skipped', 'publish skipped', 'told skipped'],
        replay: ['announce success', 'publish success', 'told success'],
      })
    })
  })

  describe('a plan without the leg that publishes', () => {
    it('runs the sibling legs alone', async () => {
      const siblings = { ...main, environments: main.environments.filter((leg) => leg !== 'linux') }
      const rehearsal = await rehearse(siblings, { fail: ['macos:lib-alpha:lint'] })
      expect({
        legs: rehearsal.results.map((results) => results.environment),
        macos: short(rehearsal, 'macos'),
        said: rehearsal.said,
      }).toEqual({
        legs: ['windows', 'macos'],
        macos: ['lib-alpha:lint failure'],
        said: [],
      })
    })
  })

  describe('rehearsalLines', () => {
    it('shows each leg with the tasks that did not succeed there, then what became of each publish', async () => {
      const rehearsal = await rehearsed({ fail: ['windows:lib-delta:test'], lose: ['macos'] })
      const lines = rehearsalLines(main, rehearsal)
      expect(lines.slice(0, 12)).toEqual([
        '## Rehearsal',
        '',
        'Full plan (every project, every target): 29 chains (15 linux, 7 windows, 7 macos), 121 tasks, publishing.',
        '',
        '- **linux**: 54 of 54 tasks succeeded',
        '- **windows**: 30 of 31 tasks succeeded, its job ❌ failure',
        '  - `lib-delta:test` failure',
        '- **macos** left no results, its job ❌ failure',
        '',
        '### Publishes',
        '',
        '0 of 5 would publish.',
      ])
    })

    it('shows a stopped leg with why each of its tasks did not run, and the packages that still go out', async () => {
      const lines = rehearsalLines(main, await rehearsed({ stop: ['windows:tool-ling:test'] }))
      expect(lines.filter((line) => line.startsWith('- **windows') || line.startsWith('  - ') || line.includes('would publish.'))).toEqual([
        '- **windows**: 29 of 31 tasks succeeded, its job 🚫 cancelled',
        '  - `tool-ling:typecheck` cancelled: cancelled: the run was interrupted before the task started',
        '  - `tool-ling:test` cancelled: rehearsed: the leg was stopped as the task started',
        '5 of 5 would publish.',
      ])
    })

    it('lists the failure of a leg before what was cancelled after it, and counts the tasks past the first ten', async () => {
      const lines = rehearsalLines(main, await rehearsed({ fail: ['windows:lib-beta:lint'], stop: ['windows:lib-delta:typecheck'] }))
      const windows = lines.slice(
        lines.findIndex((line) => line.startsWith('- **windows')),
        lines.findIndex((line) => line.startsWith('- **macos'))
      )
      expect({ head: windows.slice(0, 3), listed: windows.length - 1, last: windows.at(-1) }).toEqual({
        head: [
          '- **windows**: 13 of 31 tasks succeeded, its job 🚫 cancelled',
          '  - `lib-beta:lint` failure',
          '  - `lib-delta:typecheck` cancelled: rehearsed: the leg was stopped as the task started',
        ],
        listed: 11,
        last: '  - and 8 more',
      })
    })

    it('shows a plan without the leg that publishes with no publishes', async () => {
      const siblings = { ...main, environments: main.environments.filter((leg) => leg !== 'linux') }
      expect(rehearsalLines(siblings, await rehearse(siblings)).slice(4)).toEqual([
        '- **windows**: 31 of 31 tasks succeeded, its job ✅ success',
        '- **macos**: 31 of 31 tasks succeeded, its job ✅ success',
        '',
      ])
    })
  })
})
