import type { HostJob } from '@hyperfrontend/forge'
import type { RunOutcome } from './execute'
import type { Environment, Plan, PlanTask, RunResults } from './model'
import { describe, expect, it } from '@hyperfrontend/testing'
import { Outcome } from './model'
import { behindGate, PUBLISH_TARGET, publishGate } from './publish-gate'

const limits = { timeoutMs: 100, intervalMs: 1, sleep: async () => undefined, now: () => 0 }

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

/** A plan with two libraries on Linux and Windows and none on macOS. */
const PLAN: Plan = {
  base: 'all',
  head: null,
  mode: 'all',
  main: true,
  targets: [],
  drift: [],
  skipped: [],
  environments: ['linux', 'windows'],
  chains: [
    { project: 'lib-a', environment: 'linux', order: 0, tasks: [planned('lib-a:test', 'linux'), planned('lib-a:publish', 'linux')] },
    { project: 'lib-a', environment: 'windows', order: 0, tasks: [planned('lib-a:test', 'windows')] },
    { project: 'lib-b', environment: 'linux', order: 1, tasks: [planned('lib-b:test', 'linux'), planned('lib-b:publish', 'linux')] },
    { project: 'lib-b', environment: 'windows', order: 1, tasks: [planned('lib-b:test', 'windows')] },
  ],
}

/** The results the Windows job left: the test of one library failed, the other's succeeded. */
const WINDOWS: RunResults = {
  environment: 'windows',
  base: 'all',
  head: null,
  mode: 'all',
  startedAt: 0,
  endedAt: 1,
  durationMs: 1,
  complete: true,
  tasks: [
    {
      ...planned('lib-a:test', 'windows'),
      outcome: 'failure',
      exitCode: 1,
      detail: null,
      startedAt: 0,
      endedAt: 1,
      durationMs: 1,
      log: null,
    },
    {
      ...planned('lib-b:test', 'windows'),
      outcome: 'success',
      exitCode: 0,
      detail: null,
      startedAt: 0,
      endedAt: 1,
      durationMs: 1,
      log: null,
    },
  ],
}

/**
 * The jobs of a run whose Windows job ended.
 *
 * @param outcome - How it ended
 * @returns The lister
 */
function jobs(outcome: HostJob['outcome']): () => Promise<readonly HostJob[]> {
  return async () => [{ name: 'windows', leg: 'windows', state: 'ended', outcome }]
}

describe('publishGate', () => {
  it('holds back the publish whose chain failed on a sibling leg and lets the other run', async () => {
    const gate = publishGate({
      ...limits,
      plan: PLAN,
      legs: ['windows', 'macos'],
      fetchJobs: jobs('failure'),
      readResults: async () => WINDOWS,
    })
    expect({ a: await gate('lib-a'), b: await gate('lib-b') }).toEqual({
      a: 'sibling-environment: lib-a (windows) did not succeed: lib-a:test failed',
      b: null,
    })
  })

  it('waits on no leg the plan gives no chain, though the command line names it', async () => {
    const asked: string[] = []
    const gate = publishGate({
      ...limits,
      plan: PLAN,
      legs: ['windows', 'macos'],
      fetchJobs: jobs('success'),
      report: (line) => asked.push(line),
    })
    expect({ closed: await gate('lib-a'), asked }).toEqual({
      closed: null,
      asked: ['the publishes wait on windows: the CI host says success', 'the publish of lib-a waited on its chain on windows: it may run'],
    })
  })

  it('opens for every publish of a run that names no sibling leg', async () => {
    expect(await publishGate({ ...limits, plan: PLAN, legs: [], fetchJobs: null })('lib-a')).toBeNull()
  })

  it('closes for every publish when the host cannot be asked about a leg the plan gives chains', async () => {
    expect(await publishGate({ ...limits, plan: PLAN, legs: ['windows'], fetchJobs: null })('lib-b')).toBe(
      'sibling-environment: the CI host cannot be asked about windows'
    )
  })
})

describe('behindGate', () => {
  const ran: RunOutcome = { outcome: Outcome.Success, exitCode: 0, log: 'a.log', detail: null }

  /**
   * Runs a task behind a gate and tells whether the task itself ran.
   *
   * @param target - The task's target
   * @param closed - What the gate answers
   * @param signal - The run's signal
   * @returns The outcome, the projects the gate was asked about and whether the task ran
   */
  async function through(target: string, closed: string | null, signal?: AbortSignal): Promise<object> {
    const asked: string[] = []
    let runs = 0
    const gate = async (project: string): Promise<string | null> => {
      asked.push(project)
      return closed
    }
    const run = behindGate(gate, signal, async () => {
      runs += 1
      return ran
    })
    return { outcome: await run({ project: 'lib-a', target }), asked, runs }
  }

  it('runs any other task without asking the gate', async () => {
    expect(await through('test', 'closed')).toEqual({ outcome: ran, asked: [], runs: 1 })
  })

  it('runs a publish the gate opens for', async () => {
    expect(await through(PUBLISH_TARGET, null)).toEqual({ outcome: ran, asked: ['lib-a'], runs: 1 })
  })

  it('skips a publish the gate closes for, with the reason', async () => {
    expect(await through(PUBLISH_TARGET, 'sibling-environment: lib-a (windows) did not succeed: lib-a:test failed')).toEqual({
      outcome: {
        outcome: 'skipped',
        exitCode: null,
        log: null,
        detail: 'sibling-environment: lib-a (windows) did not succeed: lib-a:test failed',
      },
      asked: ['lib-a'],
      runs: 0,
    })
  })

  it('skips a publish the gate closes for under a signal that has not aborted', async () => {
    expect(await through(PUBLISH_TARGET, 'closed', new AbortController().signal)).toMatchObject({
      outcome: { outcome: 'skipped' },
      runs: 0,
    })
  })

  it('cancels a publish that waited at the gate when the run was interrupted', async () => {
    expect(await through(PUBLISH_TARGET, 'cancelled: the run was interrupted while waiting on windows', AbortSignal.abort())).toEqual({
      outcome: { outcome: 'cancelled', exitCode: null, log: null, detail: 'cancelled: the run was interrupted while waiting on windows' },
      asked: ['lib-a'],
      runs: 0,
    })
  })
})
