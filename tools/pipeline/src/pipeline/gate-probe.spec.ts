import type { HostJob } from '@hyperfrontend/forge'
import type { GateProbe } from './gate-probe'
import type { Environment, Outcome, PlanTask, RunResults } from './model'
import { from as arrayFrom } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import { probeGate, probeLines } from './gate-probe'

const limits = { timeoutMs: 0, intervalMs: 1, sleep: async () => undefined, now: () => 0 }

const TESTED = { tree: 'fca0320ddef6edca6aa4e77b170acd872b12949f', head: null, base: null, merge: null }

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

/** A plan that gives two libraries a chain on Linux and on Windows. */
const PLAN = {
  tested: TESTED,
  environments: ['linux', 'windows'] as Environment[],
  chains: (['linux', 'windows'] as const).flatMap((environment, order) => [
    { project: 'lib-a', environment, order, tasks: [planned('lib-a:build', environment), planned('lib-a:test', environment)] },
    { project: 'lib-b', environment, order, tasks: [planned('lib-b:test', environment)] },
  ]),
}

/**
 * The results the job of a leg left.
 *
 * @param environment - Which leg they are of
 * @param outcomes - How each task that ended did, by id; every task of the plan a success when left out
 * @returns The results
 */
function left(environment: Environment, outcomes: Readonly<Record<string, Outcome>> = {}): RunResults {
  const all = { 'lib-a:build': 'success', 'lib-a:test': 'success', 'lib-b:test': 'success', ...outcomes } as const
  const tasks = entries(all).map(([id, outcome]) => {
    const exitCode = outcome === 'success' ? 0 : 1
    return { ...planned(id, environment), outcome, exitCode, detail: null, startedAt: 0, endedAt: 1, durationMs: 1, log: null }
  })
  return {
    environment,
    base: 'all',
    head: null,
    mode: 'all',
    startedAt: 0,
    endedAt: 1,
    durationMs: 1,
    complete: true,
    tasks,
    tested: TESTED,
  }
}

/**
 * The jobs of a run as the CI host lists them.
 *
 * @param outcomes - How the job of each leg ended; a leg left out is still running
 * @returns The lister
 */
function jobsOf(outcomes: Partial<Record<Environment, HostJob['outcome']>>): () => Promise<readonly HostJob[]> {
  return async () => [
    { name: 'plan', leg: null, state: 'ended', outcome: 'success' },
    ...PLAN.environments.map((leg): HostJob => {
      const outcome = outcomes[leg]
      return outcome === undefined ? { name: leg, leg, state: 'running', outcome: null } : { name: leg, leg, state: 'ended', outcome }
    }),
  ]
}

/**
 * Probes a run.
 *
 * @param jobs - How the job of each leg ended
 * @param results - What each leg left, or the error reading it rejects with
 * @returns What the probe found
 */
function probed(
  jobs: Partial<Record<Environment, HostJob['outcome']>>,
  results: Partial<Record<Environment, RunResults | Error>>
): Promise<GateProbe> {
  return probeGate({
    ...limits,
    plan: PLAN,
    fetchJobs: jobsOf(jobs),
    readResults: async (leg) => {
      const found = results[leg as Environment] ?? createError(`the run holds no artifact pipeline-results-${leg}`)
      if (found instanceof Error) throw found
      return found
    },
  })
}

describe('probeGate', () => {
  it('finds the reads sound when every leg succeeded and left results that prove each chain', async () => {
    expect(await probed({ linux: 'success', windows: 'success' }, { linux: left('linux'), windows: left('windows') })).toEqual({
      legs: [
        { leg: 'linux', job: 'success', ended: true, unread: null, projects: 2, held: [] },
        { leg: 'windows', job: 'success', ended: true, unread: null, projects: 2, held: [] },
      ],
      faults: [],
    })
  })

  it('names the chains a failed leg leaves unproven, which is no fault of the reads', async () => {
    const windows = left('windows', { 'lib-a:test': 'failure' })
    expect(await probed({ linux: 'success', windows: 'failure' }, { linux: left('linux'), windows })).toEqual({
      legs: [
        { leg: 'linux', job: 'success', ended: true, unread: null, projects: 2, held: [] },
        {
          leg: 'windows',
          job: 'failure',
          ended: true,
          unread: null,
          projects: 2,
          held: [{ project: 'lib-a', why: 'lib-a (windows) did not succeed: lib-a:test failed' }],
        },
      ],
      faults: [],
    })
  })

  it('holds every chain of a failed leg whose results cannot be read, which is no fault of the reads', async () => {
    const probe = await probed({ linux: 'success', windows: 'cancelled' }, { linux: left('linux') })
    expect({ windows: probe.legs[1], faults: probe.faults }).toEqual({
      windows: {
        leg: 'windows',
        job: 'cancelled',
        ended: true,
        unread: 'the run holds no artifact pipeline-results-windows',
        projects: 2,
        held: [
          { project: 'lib-a', why: 'the run holds no artifact pipeline-results-windows' },
          { project: 'lib-b', why: 'the run holds no artifact pipeline-results-windows' },
        ],
      },
      faults: [],
    })
  })

  it('finds a fault when a leg succeeded and the results it left cannot be read', async () => {
    const probe = await probed({ linux: 'success', windows: 'success' }, { linux: left('linux'), windows: createError('answered 403') })
    expect(probe.faults).toEqual(['the job of windows succeeded, and the results it left could not be read: answered 403'])
  })

  it('finds a fault when a leg succeeded and the results it left do not prove a chain', async () => {
    const other = { ...left('windows'), tested: { ...TESTED, tree: '0123456789' } }
    const probe = await probed({ linux: 'success', windows: 'success' }, { linux: left('linux'), windows: other })
    expect(probe.faults).toEqual([
      'the job of windows succeeded, and the results it left do not prove 2 of its 2 chains, the first: the results of windows stand on the tree 0123456, and the plan on fca0320',
    ])
  })

  it('finds a fault when the job of a leg the plan gives chains has not ended, and asks for no results of it', async () => {
    const probe = await probed({ linux: 'success' }, { linux: left('linux'), windows: left('windows') })
    expect({ windows: probe.legs[1], faults: probe.faults }).toEqual({
      windows: {
        leg: 'windows',
        job: 'timeout',
        ended: false,
        unread: 'the CI host named no end of the job',
        projects: 2,
        held: [
          { project: 'lib-a', why: 'the CI host named no end of the job' },
          { project: 'lib-b', why: 'the CI host named no end of the job' },
        ],
      },
      faults: ['the CI host names no end of the job of windows (timeout), which the plan gives 2 chains'],
    })
  })

  it('finds a fault when the host lists no job of a leg the plan gives chains', async () => {
    const fetchJobs = async (): Promise<readonly HostJob[]> => [{ name: 'linux', leg: 'linux', state: 'ended', outcome: 'success' }]
    const probe = await probeGate({ ...limits, plan: PLAN, fetchJobs, readResults: async () => left('linux') })
    expect(probe.faults).toEqual(['the CI host names no end of the job of windows (absent), which the plan gives 2 chains'])
  })

  it('reads a job the host gave no outcome as a failure', async () => {
    const probe = await probed({ linux: 'success', windows: null }, { linux: left('linux'), windows: left('windows') })
    expect({ job: probe.legs[1]?.job, faults: probe.faults }).toEqual({ job: 'failure', faults: [] })
  })

  it.each([
    [createError("listing the run's jobs answered 502"), "not told: listing the run's jobs answered 502"],
    ['offline', 'not told: offline'],
  ])('finds a fault for every leg when the jobs cannot be listed', async (rejection, job) => {
    const fetchJobs = async (): Promise<readonly HostJob[]> => {
      throw rejection
    }
    const probe = await probeGate({ ...limits, plan: PLAN, fetchJobs, readResults: async () => left('linux') })
    expect(probe.faults).toEqual([
      `the CI host names no end of the job of linux (${job}), which the plan gives 2 chains`,
      `the CI host names no end of the job of windows (${job}), which the plan gives 2 chains`,
    ])
  })

  it('asks for the results again after a read that fails, as the gate does', async () => {
    let reads = 0
    const readResults = async (): Promise<RunResults> => {
      reads += 1
      if (reads === 1) throw createError('not listed yet')
      return left('linux')
    }
    const plan = { ...PLAN, environments: ['linux'] as Environment[] }
    const probe = await probeGate({ ...limits, plan, fetchJobs: jobsOf({ linux: 'success' }), readResults })
    expect({ faults: probe.faults, reads }).toEqual({ faults: [], reads: 2 })
  })

  it('reads a rejection that is no error object by its text', async () => {
    const readResults = async (): Promise<RunResults> => {
      throw 'fetch failed'
    }
    const probe = await probeGate({ ...limits, plan: PLAN, fetchJobs: jobsOf({ linux: 'failure', windows: 'failure' }), readResults })
    expect(probe.legs.map((leg) => leg.unread)).toEqual(['fetch failed', 'fetch failed'])
  })

  it('judges a plan that named no tree by the tasks of the results alone', async () => {
    const plan = { chains: PLAN.chains, environments: PLAN.environments }
    const readResults = async (leg: string): Promise<RunResults> => left(leg as Environment)
    const probe = await probeGate({ ...limits, plan, fetchJobs: jobsOf({ linux: 'success', windows: 'success' }), readResults })
    expect(probe.faults).toEqual([])
  })
})

describe('probeLines', () => {
  it('tables each leg and says the reads are sound', async () => {
    const probe = await probed({ linux: 'success', windows: 'success' }, { linux: left('linux'), windows: left('windows') })
    expect(probeLines(probe)).toEqual([
      '### Publish gate',
      '',
      'What a run on main reads before each publish, read the same way here: how the job of each leg ended, and the results it left.',
      '',
      '| leg | job | results | chains proven |',
      '| --- | --- | --- | --- |',
      '| linux | success | read | 2 of 2 |',
      '| windows | success | read | 2 of 2 |',
      '',
      'The reads are sound: every leg that succeeded left results that prove each of its chains.',
    ])
  })

  it('names the chains a publish would be held for, and the results that could not be read', async () => {
    const linux = left('linux', { 'lib-b:test': 'failure' })
    const probe = await probed({ linux: 'failure', windows: 'cancelled' }, { linux })
    expect(probeLines(probe).slice(6)).toEqual([
      '| linux | failure | read | 1 of 2 |',
      '| windows | cancelled | not read | 0 of 2 |',
      '',
      'The results of linux leave 1 of its chains unproven, so a publish that waits on linux would be held for:',
      '',
      '- `lib-b`: lib-b (linux) did not succeed: lib-b:test failed',
      '',
      'The results of windows were not read: the run holds no artifact pipeline-results-windows.',
      '',
      'The reads are sound: every leg that succeeded left results that prove each of its chains.',
    ])
  })

  it('counts the held chains past the first ten', () => {
    const held = arrayFrom({ length: 12 }, (_, index) => ({ project: `lib-${index}`, why: 'failed' }))
    const lines = probeLines({ legs: [{ leg: 'windows', job: 'failure', ended: true, unread: null, projects: 12, held }], faults: [] })
    expect(lines.slice(-4)).toEqual([
      '- `lib-9`: failed',
      '- and 2 more',
      '',
      'The reads are sound: every leg that succeeded left results that prove each of its chains.',
    ])
  })

  it('lists the faults, and shows a leg whose job the host named no end of', async () => {
    const probe = await probed({ linux: 'success' }, { linux: left('linux'), windows: left('windows') })
    expect(probeLines(probe).slice(7)).toEqual([
      '| windows | timeout | not read | 0 of 2 |',
      '',
      'The results of windows were not read: the CI host named no end of the job.',
      '',
      'The reads are not sound, so a run on main could not rely on them:',
      '',
      '- the CI host names no end of the job of windows (timeout), which the plan gives 2 chains',
    ])
  })
})
