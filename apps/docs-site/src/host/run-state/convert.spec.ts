import type { RunSummary } from '@/lib/ci/run-browser'
import type { AttemptState, EndedTaskState, LegState, PhaseReport, QueuedRun, RunHeader, RunPlan } from '@hyperfrontend/forge/runs'
import { describe, expect, it } from 'vitest'
import { fromState, queuedBeside, summaryOfAttempt, summaryOfQueued } from './convert'

/** The epoch the fixtures count from. */
const T0 = 1_797_000_000_000

/** The commit the fixtures run on. */
const SHA = 'a'.repeat(40)

/** The page of the fixtures' run. */
const RUN_PAGE = 'https://github.com/o/r/actions/runs/7'

/**
 * What a run is, as its first write says.
 *
 * @param overrides - The members that differ from a push to main
 * @returns A run's first write, with the overrides applied
 */
function header(overrides: Partial<RunHeader> = {}): RunHeader {
  return {
    schema: 1,
    commit: SHA,
    ref: 'refs/heads/main',
    trigger: 'push',
    change: null,
    merges: null,
    actor: 'someone',
    title: 'a commit',
    url: RUN_PAGE,
    sequence: 12,
    startedAt: T0,
    ...overrides,
  }
}

/**
 * One attempt as the service answers it.
 *
 * @param overrides - The members that differ from an ended attempt with nothing reported
 * @returns An attempt's state, with the overrides applied
 */
function attempt(overrides: Partial<AttemptState> = {}): AttemptState {
  return {
    schema: 1,
    ref: { host: 'github', run: '7', attempt: 1 },
    header: header(),
    kind: 'main',
    status: 'ended',
    outcome: 'success',
    planned: null,
    legs: [],
    tasks: {},
    phases: [],
    end: null,
    conflict: false,
    runReceivedAt: T0,
    receivedAt: T0,
    updatedAt: T0 + 60_000,
    ...overrides,
  }
}

/**
 * The linux leg, ended.
 *
 * @param url - The job's page, or undefined for a report written before legs carried one
 * @returns The leg's state, complete and successful
 */
function linuxLeg(url?: string | null): LegState {
  const leg: LegState = {
    schema: 1,
    leg: 'linux',
    state: 'ended',
    startedAt: T0,
    endedAt: T0 + 50_000,
    complete: true,
    node: '24.24.0',
    tested: null,
    outcome: 'success',
    carriedFrom: null,
    conflict: false,
  }
  return url === undefined ? leg : { ...leg, url }
}

/**
 * The plan phase, ended.
 *
 * @param url - The job's page, or undefined for a report written before phases carried one
 * @returns The phase's report, successful
 */
function planPhase(url?: string | null): PhaseReport {
  const phase: PhaseReport = { schema: 1, phase: 'plan', state: 'ended', outcome: 'success', startedAt: T0, endedAt: T0 + 5_000 }
  return url === undefined ? phase : { ...phase, url }
}

/** A plan of one test task on linux. */
const PLAN: RunPlan = {
  schema: 1,
  base: SHA,
  head: SHA,
  mode: 'affected',
  main: false,
  legs: ['linux'],
  chains: [
    {
      project: 'lib-a',
      leg: 'linux',
      order: 0,
      tasks: [{ id: 'lib-a:test', target: 'test', needs: [], weight: 'light', reasons: [], reasonsOmitted: 0, inherited: null }],
    },
  ],
  skipped: [],
  tested: null,
}

/**
 * The plan's test task, ended.
 *
 * @param nearLimit - What the report says of the tests near their limit, or undefined for a report written before it could
 * @returns The task's state
 */
function testTask(nearLimit?: EndedTaskState['nearLimit']): EndedTaskState {
  const task: EndedTaskState = {
    id: 'lib-a:test',
    state: 'ended',
    outcome: 'success',
    exitCode: 0,
    detail: null,
    startedAt: T0 + 6_000,
    endedAt: T0 + 40_000,
    inherited: null,
    conflict: false,
  }
  return nearLimit === undefined ? task : { ...task, nearLimit }
}

/**
 * The near-limit entries of the plan's one task, as the page holds them.
 *
 * @param task - The task's state
 * @returns The entries the execution carries
 */
function nearLimitOf(task: EndedTaskState): unknown {
  return fromState(attempt({ legs: [linuxLeg()], tasks: { linux: [task] } }), PLAN, T0).chains[0]?.tasks[0]?.nearLimit
}

/**
 * A run the host has queued.
 *
 * @param overrides - The members that differ from a pull request's run
 * @returns A run waiting for its first attempt, with the overrides applied
 */
function queuedRun(overrides: Partial<QueuedRun> = {}): QueuedRun {
  return {
    ref: { host: 'github', run: '9', attempt: 1 },
    commit: SHA,
    branch: 'feature',
    change: { id: '240', title: 'A change', branch: 'feature' },
    trigger: 'change',
    workflow: 'pr.yml',
    url: 'https://github.com/o/r/actions/runs/9',
    actor: 'someone',
    queuedAt: T0 + 120_000,
    ...overrides,
  }
}

describe('the branch of a run', () => {
  it('is the one its ref names', () => {
    expect(summaryOfAttempt(attempt()).branch).toBe('main')
  })

  it('is the change request branch for a pull request run whose ref is its merge', () => {
    const state = attempt({
      kind: 'change',
      header: header({ ref: 'refs/pull/240/merge', change: { id: '240', title: null, branch: 'feature' } }),
    })
    expect(summaryOfAttempt(state).branch).toBe('feature')
  })

  it('is the change request branch for a pull request run that wrote no ref', () => {
    const state = attempt({ kind: 'change', header: header({ ref: null, change: { id: '240', title: null, branch: 'feature' } }) })
    expect(summaryOfAttempt(state).branch).toBe('feature')
  })

  it('is null for a pull request run written before the change request named its branch', () => {
    const state = attempt({ kind: 'change', header: header({ ref: null, change: { id: '240', title: null } }) })
    expect(summaryOfAttempt(state).branch).toBeNull()
  })

  it('reaches the execution read of the attempt', () => {
    const state = attempt({ kind: 'change', header: header({ ref: null, change: { id: '240', title: null, branch: 'feature' } }) })
    expect(fromState(state, null, T0).run.branch).toBe('feature')
  })
})

describe('the links of the jobs', () => {
  it('gives a leg the page its report names', () => {
    expect(fromState(attempt({ legs: [linuxLeg(`${RUN_PAGE}/job/1`)] }), PLAN, T0).lanes[0]?.url).toBe(`${RUN_PAGE}/job/1`)
  })

  it('gives a leg no page where its report predates the member', () => {
    expect(fromState(attempt({ legs: [linuxLeg()] }), PLAN, T0).lanes[0]?.url).toBeNull()
  })

  it('gives a leg no page where its report names none', () => {
    expect(fromState(attempt({ legs: [linuxLeg(null)] }), PLAN, T0).lanes[0]?.url).toBeNull()
  })

  it('gives a leg that has not reported no page', () => {
    expect(fromState(attempt({ status: 'running', outcome: null }), PLAN, T0).lanes[0]?.url).toBeNull()
  })

  it('gives a phase the page its report names', () => {
    expect(fromState(attempt({ phases: [planPhase(`${RUN_PAGE}/job/2`)] }), PLAN, T0).stages[0]?.url).toBe(`${RUN_PAGE}/job/2`)
  })

  it('gives a phase no page where its report predates the member', () => {
    expect(fromState(attempt({ phases: [planPhase()] }), PLAN, T0).stages[0]?.url).toBeNull()
  })

  it('leaves a chain without a page', () => {
    expect(fromState(attempt({ legs: [linuxLeg(`${RUN_PAGE}/job/1`)] }), PLAN, T0).chains[0]?.url).toBeNull()
  })
})

describe('the near-limit entries of a task', () => {
  it('carries the entries an ended report holds', () => {
    const entries = [{ file: 'a.spec.ts', test: 'reads', durationMs: 270_000, limitMs: 300_000 }]
    expect(nearLimitOf(testTask(entries))).toEqual(entries)
  })

  it('carries none where the report predates the member', () => {
    expect(nearLimitOf(testTask())).toEqual([])
  })

  it('carries none where the report says none passed close', () => {
    expect(nearLimitOf(testTask(null))).toEqual([])
  })

  it('carries none for a task that has not ended', () => {
    const running = { id: 'lib-a:test', state: 'running', startedAt: T0 + 6_000, conflict: false } as const
    const state = attempt({ status: 'running', outcome: null, legs: [linuxLeg()], tasks: { linux: [running] } })
    expect(fromState(state, PLAN, T0).chains[0]?.tasks[0]?.nearLimit).toEqual([])
  })
})

describe('summaryOfQueued', () => {
  it('lists a queued pull request run as queued, with nothing planned or started', () => {
    expect(summaryOfQueued(queuedRun())).toEqual<RunSummary>({
      id: 9,
      number: 0,
      workflow: 'pr',
      kind: 'pull-request',
      pr: 240,
      event: 'pull_request',
      actor: 'someone',
      scheduled: false,
      sha: SHA,
      branch: 'feature',
      title: 'A change',
      url: 'https://github.com/o/r/actions/runs/9',
      attempt: 1,
      attempts: [
        {
          attempt: 1,
          status: 'queued',
          outcome: null,
          conclusion: null,
          startedAt: null,
          endedAt: null,
          executed: null,
          actor: 'someone',
          progress: null,
        },
      ],
      status: 'queued',
      outcome: null,
      conclusion: null,
      plan: null,
      startedAt: null,
      endedAt: null,
      at: T0 + 120_000,
    })
  })

  it.each([
    ['push', 'push', 'ci'],
    ['manual', 'dispatch', 'ci'],
    ['schedule', 'full', 'ci'],
    ['other', 'push', 'ci'],
  ] as const)('lists a run queued by %s as a %s of the %s workflow', (trigger, kind, workflow) => {
    const { kind: listed, workflow: of } = summaryOfQueued(queuedRun({ trigger, change: null, branch: 'main' }))
    expect({ kind: listed, workflow: of }).toEqual({ kind, workflow })
  })

  it('takes the branch from the change request where the host names none', () => {
    expect(summaryOfQueued(queuedRun({ branch: null })).branch).toBe('feature')
  })

  it('has no branch where neither the host nor the change request names one', () => {
    expect(summaryOfQueued(queuedRun({ branch: null, change: { id: '240', title: null } })).branch).toBeNull()
  })

  it('has no page where the host gave none', () => {
    expect(summaryOfQueued(queuedRun({ url: null })).url).toBe('')
  })
})

describe('queuedBeside', () => {
  it('shows nothing where the host has queued nothing', () => {
    expect(queuedBeside([], [summaryOfAttempt(attempt())])).toEqual([])
  })

  it('leaves out a queued run the list already holds', () => {
    expect(queuedBeside([queuedRun({ ref: { host: 'github', run: '7', attempt: 2 } })], [summaryOfAttempt(attempt())])).toEqual([])
  })

  it('keeps the queued runs the list lacks, in the order the service gave', () => {
    const newer = queuedRun({ ref: { host: 'github', run: '11', attempt: 1 }, queuedAt: T0 + 200_000 })
    const older = queuedRun()
    expect(queuedBeside([newer, older], [summaryOfAttempt(attempt())]).map((run) => run.id)).toEqual([11, 9])
  })
})
