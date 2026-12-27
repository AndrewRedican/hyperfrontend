import type { AttemptRef, EndedPhaseReport, RunHeader, RunPlan } from '@hyperfrontend/forge/runs'
import type { RunStateWriter, UndeliveredWrite } from '@hyperfrontend/forge/runs/client'
import type { RunResults, TaskResult } from '../pipeline/model'
import type { AttemptWriter } from './writer'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { legStartedOf, taskEndedOf, taskStartedOf } from './wire'
import { closeAttempt, endLeg, isOwnResults, legReport, openAttempt, sendLeg, undeliveredLines } from './writer'

/** This attempt. */
const REF: AttemptRef = { host: 'github', run: '991', attempt: 1 }

/** The header of the cases. */
const HEADER: RunHeader = {
  schema: 1,
  commit: 'a'.repeat(40),
  ref: 'refs/heads/main',
  trigger: 'push',
  change: null,
  merges: null,
  actor: null,
  title: null,
  url: null,
  sequence: null,
  startedAt: 1000,
}

/** The plan of the cases: one leg. */
const PLAN: RunPlan = {
  schema: 1,
  base: 'main',
  head: null,
  mode: 'affected',
  main: true,
  legs: ['linux'],
  chains: [],
  skipped: [],
  tested: null,
}

/** A test task that ended with coverage. */
const TEST: TaskResult = {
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
  log: null,
  coverage: { lines: { covered: 1, total: 1 }, branches: { covered: 0, total: 0 }, functions: { covered: 1, total: 1 } },
}

/** The leg's results file, written by this attempt. */
const RESULTS: RunResults = {
  environment: 'linux',
  base: 'main',
  head: null,
  mode: 'affected',
  startedAt: 2000,
  endedAt: 3000,
  durationMs: 1000,
  complete: true,
  tasks: [TEST],
  run: { id: 991, attempt: 1, sha: 'a'.repeat(40), url: null },
  node: 'v24.18.0',
}

/**
 * A writer that records every write as the text it would send.
 *
 * @returns The writer and its record
 */
function recording(): { target: AttemptWriter; sent: string[] } {
  const sent: string[] = []
  const record =
    (write: string) =>
    async (...args: unknown[]): Promise<void> => {
      sent.push(`${write} ${stringify(args.slice(1))}`)
    }
  const writer: RunStateWriter = {
    open: record('open'),
    plan: record('plan'),
    leg: record('leg'),
    tasks: record('tasks'),
    phase: record('phase'),
    close: record('close'),
    settle: async () => [],
  }
  return { target: { writer, ref: REF }, sent }
}

describe('openAttempt', () => {
  it('opens the attempt and writes its plan where there is one', () => {
    const { target, sent } = recording()
    openAttempt(target, HEADER, PLAN)
    openAttempt(target, HEADER, null)
    expect(sent.map((line) => line.split(' ')[0])).toEqual(['open', 'plan', 'open'])
  })
})

describe('legReport', () => {
  it('writes the leg, each start and each end on the leg as the run tells it', () => {
    const { target, sent } = recording()
    const report = legReport(target, 'linux', 'v24.18.0')
    report.legStarted(RESULTS)
    report.taskStarted('lib-a:test', 2000)
    report.taskEnded(TEST)
    expect(sent).toEqual([
      `leg ${stringify([legStartedOf(RESULTS, 'v24.18.0')])}`,
      `tasks ${stringify(['linux', [taskStartedOf('lib-a:test', 2000)]])}`,
      `tasks ${stringify(['linux', [taskEndedOf(TEST, 'github')]])}`,
    ])
  })
})

describe('sendLeg', () => {
  it("sends again, from the leg's file, exactly what the leg sent as it ran", () => {
    const ran = recording()
    const report = legReport(ran.target, 'linux', 'v24.18.0')
    report.legStarted(RESULTS)
    report.taskEnded(TEST)
    endLeg(ran.target, RESULTS, 'v24.18.0')
    const resent = recording()
    sendLeg(resent.target, { ...RESULTS }, 'v24.18.0')
    expect(resent.sent).toEqual(ran.sent)
  })

  it('sends no task reports for a leg none of whose tasks ended', () => {
    const { target, sent } = recording()
    sendLeg(target, { ...RESULTS, tasks: [], complete: false }, 'v24.18.0')
    expect(sent.map((line) => line.split(' ')[0])).toEqual(['leg', 'leg'])
  })
})

describe('isOwnResults', () => {
  it.each([
    ['this attempt', RESULTS.run, true],
    ['another attempt of the run', { id: 991, attempt: 2, sha: '', url: null }, false],
    ['another run', { id: 5, attempt: 1, sha: '', url: null }, false],
    ['a run on a machine', null, false],
  ] as const)('reads a file written by %s', (_case, run, own) => {
    expect(isOwnResults({ ...RESULTS, run }, REF)).toBe(own)
  })

  it('reads a file that names no run as no one', () => {
    expect(isOwnResults({ ...RESULTS, run: undefined }, REF)).toBe(false)
  })
})

describe('closeAttempt', () => {
  it("opens and plans again, sends this attempt's legs again, then the phases of the jobs that ran, then the end", () => {
    const { target, sent } = recording()
    const end = closeAttempt(target, {
      header: HEADER,
      plan: PLAN,
      results: [RESULTS, { ...RESULTS, environment: 'windows', run: { id: 990, attempt: 1, sha: '', url: null } }],
      jobs: [
        { name: 'plan', leg: null, state: 'ended', outcome: 'success' },
        { name: 'linux', leg: 'linux', state: 'ended', outcome: 'success' },
        { name: 'dispatch-native-builds', leg: null, state: 'ended', outcome: 'failure' },
      ],
      layout: { phases: { plan: 'plan', 'dispatch-native-builds': 'native-builds' }, watched: [] },
      otherChecks: null,
      portable: null,
      node: 'v24.18.0',
      readAt: 9000,
    })
    expect({ writes: sent.map((line) => line.split(' ')[0]), end }).toEqual({
      writes: ['open', 'plan', 'leg', 'tasks', 'leg', 'phase', 'phase', 'close'],
      end: { schema: 1, outcome: 'failure', legs: { linux: 'success' } },
    })
  })

  it('opens the attempt and ends it with no plan where the plan job left none', () => {
    const { target, sent } = recording()
    closeAttempt(target, {
      header: HEADER,
      plan: null,
      results: [],
      jobs: [{ name: 'plan', leg: null, state: 'ended', outcome: 'failure' }],
      layout: { phases: { plan: 'plan' }, watched: [] },
      otherChecks: null,
      portable: null,
      node: 'v24.18.0',
      readAt: 9000,
    })
    expect(sent).toEqual([
      `open ${stringify([HEADER])}`,
      `phase ${stringify([{ schema: 1, phase: 'plan', state: 'ended', outcome: 'failure', startedAt: null, endedAt: 9000, url: null }])}`,
      `close ${stringify([{ schema: 1, outcome: 'failure', legs: {} }])}`,
    ])
  })

  it("sends the phase of the commit's other checks after the phases of the jobs and before the end, which the run's own jobs alone decide", () => {
    const { target, sent } = recording()
    const otherChecks = {
      schema: 1,
      phase: 'other-checks',
      state: 'ended',
      outcome: 'failure',
      startedAt: null,
      endedAt: 9500,
      url: null,
    } as const
    closeAttempt(target, {
      header: HEADER,
      plan: null,
      results: [],
      jobs: [{ name: 'plan', leg: null, state: 'ended', outcome: 'success' }],
      layout: { phases: { plan: 'plan' }, watched: [] },
      otherChecks,
      portable: null,
      node: 'v24.18.0',
      readAt: 9000,
    })
    expect(sent.slice(1)).toEqual([
      `phase ${stringify([{ schema: 1, phase: 'plan', state: 'ended', outcome: 'success', startedAt: null, endedAt: 9000, url: null }])}`,
      `phase ${stringify([otherChecks])}`,
      `close ${stringify([{ schema: 1, outcome: 'success', legs: {} }])}`,
    ])
  })
})

describe('closeAttempt with what the legs built compared', () => {
  /**
   * The phase of the comparison.
   *
   * @param outcome - What the comparison came to
   * @returns The ended phase
   */
  function compared(outcome: 'success' | 'failure'): EndedPhaseReport {
    return { schema: 1, phase: 'portable', state: 'ended', outcome, startedAt: 9100, endedAt: 9200, url: null }
  }

  /**
   * Ends an attempt whose one job succeeded.
   *
   * @param portable - The phase of the comparison
   * @returns What was sent after the open
   */
  function closed(portable: EndedPhaseReport): string[] {
    const { target, sent } = recording()
    closeAttempt(target, {
      header: HEADER,
      plan: null,
      results: [],
      jobs: [{ name: 'plan', leg: null, state: 'ended', outcome: 'success' }],
      layout: { phases: { plan: 'plan' }, watched: [] },
      otherChecks: null,
      portable,
      node: 'v24.18.0',
      readAt: 9000,
    })
    return sent.slice(2)
  }

  it('sends its phase after the phases of the jobs and leaves the end to the jobs where every leg agreed', () => {
    expect(closed(compared('success'))).toEqual([
      `phase ${stringify([compared('success')])}`,
      `close ${stringify([{ schema: 1, outcome: 'success', legs: {} }])}`,
    ])
  })

  it('ends the attempt as a failure where two legs built other bytes, whatever the jobs ended as', () => {
    expect(closed(compared('failure'))).toEqual([
      `phase ${stringify([compared('failure')])}`,
      `close ${stringify([{ schema: 1, outcome: 'failure', legs: {} }])}`,
    ])
  })
})

describe('undeliveredLines', () => {
  it('names each write that did not arrive, its leg or phase, and why', () => {
    const lost: UndeliveredWrite[] = [
      { write: 'tasks', ref: REF, name: 'linux', tasks: [], ends: true, why: 'unanswered', detail: 'no answer' },
      { write: 'close', ref: REF, name: null, tasks: [], ends: true, why: 'refused', detail: '409' },
    ]
    expect(undeliveredLines(lost)).toEqual([
      'run state: the tasks write of linux was not delivered (unanswered, no answer)',
      'run state: the close write was not delivered (refused, 409)',
    ])
  })
})
