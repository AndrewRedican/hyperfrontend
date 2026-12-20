import type { ChangeRequest, CiRun } from '@hyperfrontend/forge'
import type { Plan, PlanReason, RunResults, TaskResult } from '../pipeline/model'
import { checkWire, RUN_BOUNDS } from '@hyperfrontend/forge/runs'
import { from as arrayFrom } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { describe, expect, it } from '@hyperfrontend/testing'
import {
  attemptRefOf,
  clipText,
  graphDocumentOf,
  legEndedOf,
  legStartedOf,
  mergedLinkOf,
  runHeaderOf,
  runPlanOf,
  taskEndedOf,
  taskStartedOf,
} from './wire'

/** A commit, a tree and a run of the cases. */
const COMMIT = 'a'.repeat(40)
const TREE = 'b'.repeat(40)

/** A main run's first try. */
const RUN: CiRun = {
  id: '991',
  attempt: 1,
  sequence: 156,
  url: 'https://ci.example/runs/991',
  commit: COMMIT,
  ref: 'refs/heads/main',
  trigger: 'push',
  actor: 'someone',
  change: null,
}

/** A run that checks change request 218. */
const CHANGE_RUN: CiRun = {
  ...RUN,
  ref: null,
  trigger: 'change',
  change: { id: '218', head: COMMIT, headBranch: 'b', baseBranch: 'main', fork: false, labels: null, checkout: 'merged' },
}

/** One reason of a plan. */
const REASON: PlanReason = { rule: 'full-plan', file: 'libs/a/src/a.ts', path: ['lib-a:test'], message: 'the plan runs everything' }

/** A plan with an inherited task, a skip and a task of seven reasons. */
const PLAN: Plan = {
  base: 'main',
  head: null,
  mode: 'affected',
  main: true,
  targets: ['test'],
  drift: [],
  chains: [
    {
      project: 'lib-a',
      environment: 'linux',
      order: 0,
      tasks: [
        {
          id: 'lib-a:test',
          project: 'lib-a',
          target: 'test',
          environment: 'linux',
          needs: [],
          weight: 'light',
          reasons: [REASON, REASON, REASON, REASON, REASON, REASON, REASON],
          command: ['node', 'test'],
          env: { CI: '1' },
        },
        {
          id: 'lib-a:lint',
          project: 'lib-a',
          target: 'lint',
          environment: 'linux',
          needs: ['lib-a:test'],
          weight: 'light',
          reasons: [],
          command: ['node', 'lint'],
          env: {},
          inherited: { run: 990, attempt: 2, sha: COMMIT, url: null, tree: TREE, node: 'v24.18.0', endedAt: 1000 },
        },
      ],
    },
  ],
  skipped: [{ task: 'lib-b:test', reasons: [REASON] }],
  environments: ['linux'],
  tested: { tree: TREE, head: null, base: null, merge: null },
}

/** The results of the plan's leg. */
const RESULTS: RunResults = {
  environment: 'linux',
  base: 'main',
  head: null,
  mode: 'affected',
  startedAt: 2000,
  endedAt: 3000,
  durationMs: 1000,
  complete: true,
  tasks: [],
  tested: { tree: TREE, head: null, base: null, merge: null },
  node: 'v24.18.0',
}

/** A test task that ended with what it measured. */
const ENDED: TaskResult = {
  id: 'lib-a:test',
  project: 'lib-a',
  target: 'test',
  environment: 'linux',
  reasons: [],
  outcome: 'success',
  exitCode: 0,
  detail: null,
  startedAt: 2000,
  endedAt: 2500,
  durationMs: 500,
  log: 'logs/lib-a__test.log',
  coverage: { lines: { covered: 9, total: 10 }, branches: { covered: 1, total: 2 }, functions: { covered: 3, total: 3 } },
}

describe('clipText', () => {
  it('turns every control character into a space and keeps at most the given length', () => {
    expect(clipText('a\nb\u0085c\u007fdef', 6)).toBe('a b c ')
  })
})

describe('attemptRefOf', () => {
  it("names the attempt by the service's name for the host, the run and the try", () => {
    expect(attemptRefOf('github', RUN)).toEqual({ host: 'github', run: '991', attempt: 1 })
  })
})

describe('runHeaderOf', () => {
  it('says what the run is, with the title clipped and no merge known', () => {
    expect(runHeaderOf(RUN, `feat: ${'x'.repeat(300)}`, null, 1500, null)).toEqual({
      schema: 1,
      commit: COMMIT,
      ref: 'refs/heads/main',
      trigger: 'push',
      change: null,
      merges: null,
      actor: 'someone',
      title: `feat: ${'x'.repeat(250)}`,
      url: 'https://ci.example/runs/991',
      sequence: 156,
      startedAt: 1500,
    })
  })

  it('names the change request of a change run with its branch, and no title where the commit and the host have none', () => {
    expect(runHeaderOf(CHANGE_RUN, null, null, 1500, null)).toEqual(
      expect.objectContaining({ change: { id: '218', title: null, branch: 'b' }, title: null })
    )
  })

  it("clips the change request's branch to the contract's bound", () => {
    const run: CiRun = { ...CHANGE_RUN, change: { ...(CHANGE_RUN.change as NonNullable<CiRun['change']>), headBranch: 'b'.repeat(300) } }
    expect(runHeaderOf(run, null, null, 1500, null).change?.branch).toBe('b'.repeat(255))
  })

  it('links the change request whose merge made the commit', () => {
    expect(runHeaderOf(RUN, null, null, 1500, { id: '217', title: 'Forge service' }).merges).toEqual({ id: '217', title: 'Forge service' })
  })

  it('writes a header with a merged change request the contract accepts', () => {
    expect(checkWire('header', runHeaderOf(RUN, 'feat: a', null, 1500, { id: '217', title: 'Forge service' }))).toBeNull()
  })

  it('carries the title of the change request beside the title of the commit, each clipped', () => {
    expect(runHeaderOf(CHANGE_RUN, `chore: ${'y'.repeat(300)}`, `Forge\tservice ${'x'.repeat(300)}`, 1500, null)).toEqual(
      expect.objectContaining({
        change: { id: '218', title: `Forge service ${'x'.repeat(242)}`, branch: 'b' },
        title: `chore: ${'y'.repeat(249)}`,
      })
    )
  })

  it('names no change request on a run that checks none, whatever title it is given', () => {
    expect(runHeaderOf(RUN, null, 'Forge service', 1500, null).change).toBeNull()
  })

  it('writes a header the contract accepts', () => {
    expect(checkWire('header', runHeaderOf(RUN, 'feat: a', null, 1500, null))).toBeNull()
  })

  it('writes a header of a change run the contract accepts', () => {
    expect(checkWire('header', runHeaderOf(CHANGE_RUN, 'feat: a', 'x'.repeat(300), 1500, null))).toBeNull()
  })
})

describe('mergedLinkOf', () => {
  it('links a change request by its id and its title, clipped', () => {
    const request: ChangeRequest = {
      id: '217',
      url: 'https://ci.example/pulls/217',
      title: `Forge\nservice ${'x'.repeat(300)}`,
      state: 'merged',
      head: { branch: 'feature', commit: COMMIT, fork: false },
      base: { branch: 'main' },
      labels: [],
    }
    expect(mergedLinkOf(request)).toEqual({ id: '217', title: `Forge service ${'x'.repeat(242)}` })
  })
})

describe('runPlanOf', () => {
  it('writes every task without its command and environment, its first five reasons and the count of the rest', () => {
    expect(runPlanOf(PLAN, 'github').chains[0]?.tasks[0]).toEqual({
      id: 'lib-a:test',
      target: 'test',
      needs: [],
      weight: 'light',
      reasons: [REASON, REASON, REASON, REASON, REASON],
      reasonsOmitted: 2,
      inherited: null,
    })
  })

  it('writes where an inherited task really ran as an attempt of the host', () => {
    expect(runPlanOf(PLAN, 'github').chains[0]?.tasks[1]?.inherited).toEqual({
      ref: { host: 'github', run: '990', attempt: 2 },
      commit: COMMIT,
      url: null,
      tree: TREE,
      node: 'v24.18.0',
      endedAt: 1000,
    })
  })

  it.each([
    ['on this machine', null, null],
    ['of a run that names no try', 7, null],
  ])('writes an origin %s with no attempt', (_case, run, attempt) => {
    const local = { run, attempt, sha: null, url: null, tree: TREE, node: 'v24.18.0', endedAt: 1000 }
    const chain = PLAN.chains[0] as Plan['chains'][number]
    const plan: Plan = {
      ...PLAN,
      chains: [{ ...chain, tasks: [{ ...(chain.tasks[1] as Plan['chains'][number]['tasks'][number]), inherited: local }] }],
    }
    expect(runPlanOf(plan, 'github').chains[0]?.tasks[0]?.inherited?.ref).toBeNull()
  })

  it('clips the texts of a reason to their bounds', () => {
    const long = {
      rule: 'r'.repeat(70),
      file: 'f'.repeat(600),
      path: new Array<string>(20).fill('p'.repeat(210)),
      message: 'm'.repeat(600),
    } as unknown as PlanReason
    const plan: Plan = { ...PLAN, skipped: [{ task: 'lib-b:test', reasons: [long] }] }
    expect(runPlanOf(plan, 'github').skipped[0]?.reasons[0]).toEqual({
      rule: 'r'.repeat(64),
      file: 'f'.repeat(512),
      path: new Array<string>(16).fill('p'.repeat(200)),
      message: 'm'.repeat(512),
    })
  })

  it('writes a plan the contract accepts', () => {
    expect(checkWire('plan', runPlanOf(PLAN, 'github'))).toBeNull()
  })

  it('writes a reason no file started with no file', () => {
    const plan: Plan = { ...PLAN, skipped: [{ task: 'lib-b:test', reasons: [{ ...REASON, file: null }] }] }
    expect(runPlanOf(plan, 'github').skipped[0]?.reasons[0]?.file).toBeNull()
  })

  it('writes no tree for a plan that recorded none', () => {
    expect(runPlanOf({ ...PLAN, tested: undefined }, 'github').tested).toBeNull()
  })
})

describe('legStartedOf and legEndedOf', () => {
  it('build both reports of a leg from its results', () => {
    expect([legStartedOf(RESULTS, 'v0.0.0'), legEndedOf(RESULTS, 'v0.0.0')]).toEqual([
      { schema: 1, leg: 'linux', state: 'running', startedAt: 2000, node: 'v24.18.0', tested: RESULTS.tested },
      { schema: 1, leg: 'linux', state: 'ended', startedAt: 2000, endedAt: 3000, complete: true, node: 'v24.18.0', tested: RESULTS.tested },
    ])
  })

  it('carry the page of the job the results file names', () => {
    const results: RunResults = { ...RESULTS, jobUrl: 'https://ci.example/runs/991/job/5' }
    expect([legStartedOf(results, 'v0.0.0').url, legEndedOf(results, 'v0.0.0').url]).toEqual([
      'https://ci.example/runs/991/job/5',
      'https://ci.example/runs/991/job/5',
    ])
  })

  it('carry no page member where the results file names none', () => {
    const reports = [legStartedOf({ ...RESULTS, jobUrl: null }, 'v0.0.0'), legEndedOf(RESULTS, 'v0.0.0')]
    expect(reports.filter((report) => 'url' in report)).toEqual([])
  })

  it('write reports with a job page the contract accepts', () => {
    const results: RunResults = { ...RESULTS, jobUrl: 'https://ci.example/runs/991/job/5' }
    expect([checkWire('leg', legStartedOf(results, 'v0.0.0')), checkWire('leg', legEndedOf(results, 'v0.0.0'))]).toEqual([null, null])
  })

  it('name the release given where the results name none, starting', () => {
    expect(legStartedOf({ ...RESULTS, node: undefined }, 'v22.0.0').node).toBe('v22.0.0')
  })

  it('name the release given where the results name none', () => {
    expect(legEndedOf({ ...RESULTS, node: undefined, tested: undefined }, 'v22.0.0')).toEqual(
      expect.objectContaining({ node: 'v22.0.0', tested: null })
    )
  })
})

describe('taskStartedOf and taskEndedOf', () => {
  it('says a task started', () => {
    expect(taskStartedOf('lib-a:test', 2000)).toEqual({ id: 'lib-a:test', state: 'running', startedAt: 2000 })
  })

  it('says how a test task ended, with what it measured', () => {
    expect(taskEndedOf(ENDED, 'github')).toEqual({
      id: 'lib-a:test',
      state: 'ended',
      outcome: 'success',
      exitCode: 0,
      detail: null,
      startedAt: 2000,
      endedAt: 2500,
      inherited: null,
      coverage: ENDED.coverage,
    })
  })

  it('carries no coverage member for a task that measured none, and clips its detail', () => {
    const report = taskEndedOf({ ...ENDED, coverage: undefined, outcome: 'failure', detail: 'x'.repeat(600) }, 'github')
    expect({ has: 'coverage' in report, detail: report.detail }).toEqual({ has: false, detail: 'x'.repeat(512) })
  })

  it('writes reports the contract accepts', () => {
    expect(checkWire('tasks', { schema: 1, tasks: [taskStartedOf('lib-a:test', 2000), taskEndedOf(ENDED, 'github')] })).toBeNull()
  })

  it('lists the tests passed close to their limit, the highest share first, with their names clipped', () => {
    const nearLimit = [
      { file: 'src/a.spec.ts', test: null, durationMs: 250, limitMs: 300 },
      { file: `src/${'f'.repeat(600)}`, test: `t\u0001${'t'.repeat(600)}`, durationMs: 29, limitMs: 30 },
      { file: null, test: 'b', durationMs: 9, limitMs: 10 },
    ]
    expect(taskEndedOf({ ...ENDED, nearLimit }, 'github').nearLimit).toEqual([
      { file: `src/${'f'.repeat(508)}`, test: `t ${'t'.repeat(510)}`, durationMs: 29, limitMs: 30 },
      { file: null, test: 'b', durationMs: 9, limitMs: 10 },
      { file: 'src/a.spec.ts', test: null, durationMs: 250, limitMs: 300 },
    ])
  })

  it("lists at most the contract's bound of tests passed close to their limit, keeping the closest", () => {
    const nearLimit = arrayFrom({ length: RUN_BOUNDS.nearLimitEntries + 5 }, (_, index) => ({
      file: 'src/a.spec.ts',
      test: `t${index}`,
      durationMs: 800 + index,
      limitMs: 1000,
    }))
    const listed = taskEndedOf({ ...ENDED, nearLimit }, 'github').nearLimit ?? []
    expect(listed.map((entry) => entry.test)).toEqual(
      arrayFrom({ length: RUN_BOUNDS.nearLimitEntries }, (_, index) => `t${RUN_BOUNDS.nearLimitEntries + 4 - index}`)
    )
  })

  it('carries no near-limit member for a task with no entries', () => {
    expect('nearLimit' in taskEndedOf({ ...ENDED, nearLimit: [] }, 'github')).toBe(false)
  })

  it('writes a report with tests passed close to their limit the contract accepts', () => {
    const nearLimit = [{ file: 'src/a.spec.ts', test: 'a', durationMs: 250, limitMs: 300 }]
    expect(checkWire('tasks', { schema: 1, tasks: [taskEndedOf({ ...ENDED, nearLimit }, 'github')] })).toBeNull()
  })
})

describe('graphDocumentOf', () => {
  it('writes the graph at its commit', () => {
    expect(graphDocumentOf({ projects: [] }, COMMIT, 4000)).toEqual({
      schema: 1,
      commit: COMMIT,
      generatedAt: 4000,
      body: { projects: [] },
    })
  })

  it('writes nothing over the bound the service holds a graph to', () => {
    expect(graphDocumentOf('x'.repeat(RUN_BOUNDS.graphBytes), COMMIT, 4000)).toBeNull()
  })
})
