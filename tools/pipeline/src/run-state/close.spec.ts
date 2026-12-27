import type { HostJob } from '@hyperfrontend/forge'
import { describe, expect, it } from '@hyperfrontend/testing'
import { closingOf, portablePhaseOf } from './close'

/** The jobs the layout of the cases maps to a phase, and the one it watches. */
const LAYOUT = {
  phases: { plan: 'plan', 'push-tags': 'push-tags', 'github-release': 'release', 'dispatch-native-builds': 'native-builds' },
  watched: ['records'],
}

/** When the list was read. */
const READ_AT = 9000

/**
 * A job as the host lists it once it ended.
 *
 * @param name - What the host calls it
 * @param outcome - How it ended
 * @param leg - The leg it runs, or null
 * @returns The job, ended
 */
function job(name: string, outcome: HostJob['outcome'], leg: string | null = null): HostJob {
  return { name, leg, state: 'ended', outcome }
}

/** A main run that created no tag, as the host lists it: the pipeline's own check runs among the jobs. */
const NO_TAG: readonly HostJob[] = [
  job('plan', 'success'),
  job('pipeline plan', 'success'),
  job('lib-nexus (linux)', 'success'),
  job('linux', 'success', 'linux'),
  job('windows', 'success', 'windows'),
  job('records', 'success'),
  job('push-tags', 'success'),
  job('github-release', 'success'),
  job('dispatch-native-builds', 'skipped'),
]

/**
 * The phase report the closing job sends for a job.
 *
 * @param phase - Run-state's name for the job
 * @param outcome - How the job ended
 * @returns The report
 */
function phase(phase: string, outcome: 'success' | 'failure' | 'cancelled'): object {
  return { schema: 1, phase, state: 'ended', outcome, startedAt: null, endedAt: READ_AT, url: null }
}

describe('closingOf', () => {
  it('ends a run that skipped the native builds as a success, with no phase for the skipped job', () => {
    expect(closingOf(NO_TAG, LAYOUT, ['linux', 'windows'], READ_AT)).toEqual({
      phases: [phase('plan', 'success'), phase('push-tags', 'success'), phase('release', 'success')],
      end: { schema: 1, outcome: 'success', legs: { linux: 'success', windows: 'success' } },
    })
  })

  it('ends a run with no work as a success: every job but the plan and the closing one skipped', () => {
    const listed = [
      job('plan', 'success'),
      job('${{ matrix.os }}', 'skipped'),
      job('records', 'skipped'),
      job('push-tags', 'skipped'),
      job('github-release', 'skipped'),
      job('dispatch-native-builds', 'skipped'),
      job('status', 'success'),
    ]
    expect(closingOf(listed, LAYOUT, [], READ_AT)).toEqual({
      phases: [phase('plan', 'success')],
      end: { schema: 1, outcome: 'success', legs: {} },
    })
  })

  it('ends a run whose planned leg was skipped as a failure', () => {
    const listed = [job('plan', 'success'), job('linux', 'success', 'linux'), job('macos', 'skipped', 'macos')]
    expect(closingOf(listed, LAYOUT, ['linux', 'macos'], READ_AT).end).toEqual({
      schema: 1,
      outcome: 'failure',
      legs: { linux: 'success', macos: 'failure' },
    })
  })

  it('ends a run whose planned leg the host never listed as a failure', () => {
    expect(closingOf([job('plan', 'success')], LAYOUT, ['linux'], READ_AT).end).toEqual({
      schema: 1,
      outcome: 'failure',
      legs: { linux: 'failure' },
    })
  })

  it('ignores the pipeline check runs and every job the layout does not name, whatever they ended as', () => {
    const listed = [...NO_TAG, job('lib-nexus (windows)', 'failure'), job('status', 'cancelled')]
    expect(closingOf(listed, LAYOUT, ['linux', 'windows'], READ_AT).end.outcome).toBe('success')
  })

  it('reports a tolerated job that failed as its phase ended failure, and ends the run failure', () => {
    const listed = NO_TAG.map((item) => (item.name === 'push-tags' ? job('push-tags', 'failure') : item))
    const { phases, end } = closingOf(listed, LAYOUT, ['linux', 'windows'], READ_AT)
    expect({ phases, outcome: end.outcome }).toEqual({
      phases: [phase('plan', 'success'), phase('push-tags', 'failure'), phase('release', 'success')],
      outcome: 'failure',
    })
  })

  it('ends a run as a failure when only the native builds failed after every leg succeeded', () => {
    const listed = NO_TAG.map((item) => (item.name === 'dispatch-native-builds' ? job('dispatch-native-builds', 'failure') : item))
    expect(closingOf(listed, LAYOUT, ['linux', 'windows'], READ_AT).end.outcome).toBe('failure')
  })

  it('ends a run as a failure when a watched job failed', () => {
    const listed = NO_TAG.map((item) => (item.name === 'records' ? job('records', 'failure') : item))
    expect(closingOf(listed, LAYOUT, ['linux', 'windows'], READ_AT).end.outcome).toBe('failure')
  })

  it('ends a run as cancelled when a job was cancelled and none failed', () => {
    const listed = NO_TAG.map((item) => (item.name === 'windows' ? job('windows', 'cancelled', 'windows') : item))
    expect(closingOf(listed, LAYOUT, ['linux', 'windows'], READ_AT).end).toEqual({
      schema: 1,
      outcome: 'cancelled',
      legs: { linux: 'success', windows: 'cancelled' },
    })
  })

  it('reads a planned leg still running as a failure, and reports no phase for a job that has not ended', () => {
    const listed: HostJob[] = [
      { name: 'linux', leg: 'linux', state: 'running', outcome: null },
      { name: 'plan', leg: null, state: 'running', outcome: null },
    ]
    expect(closingOf(listed, LAYOUT, ['linux'], READ_AT)).toEqual({
      phases: [],
      end: { schema: 1, outcome: 'failure', legs: { linux: 'failure' } },
    })
  })

  it("reports a phase with its job's start, end and page where the host gives them", () => {
    const listed: HostJob[] = [{ ...job('plan', 'success'), url: 'https://ci.example/runs/1/job/2', startedAt: 4000, endedAt: 5000 }]
    expect(closingOf(listed, LAYOUT, [], READ_AT).phases).toEqual([
      {
        schema: 1,
        phase: 'plan',
        state: 'ended',
        outcome: 'success',
        startedAt: 4000,
        endedAt: 5000,
        url: 'https://ci.example/runs/1/job/2',
      },
    ])
  })

  it('reports a phase whose job the host gives no times or page as started at no known time and ended when the list was read', () => {
    const listed: HostJob[] = [{ ...job('plan', 'success'), url: null, startedAt: null, endedAt: null }]
    expect(closingOf(listed, LAYOUT, [], READ_AT).phases).toEqual([phase('plan', 'success')])
  })

  it('ends the run as a failure with no word for the legs where the host cannot be asked', () => {
    expect(closingOf(null, LAYOUT, ['linux'], READ_AT)).toEqual({ phases: [], end: { schema: 1, outcome: 'failure', legs: null } })
  })
})

describe('portablePhaseOf', () => {
  it('reports a comparison every leg agreed in as a phase that succeeded, from its start to its end', () => {
    expect(portablePhaseOf({ passed: true, compared: 2, startedAt: 100, endedAt: 250 }, 'portable')).toEqual({
      schema: 1,
      phase: 'portable',
      state: 'ended',
      outcome: 'success',
      startedAt: 100,
      endedAt: 250,
      url: null,
    })
  })

  it('reports a comparison in which two legs built other bytes as a phase that failed', () => {
    expect(portablePhaseOf({ passed: false, compared: 1, startedAt: 100, endedAt: 250 }, 'portable')?.outcome).toBe('failure')
  })

  it('reports no phase where the comparison left nothing', () => {
    expect(portablePhaseOf(null, 'portable')).toBeNull()
  })

  it('reports no phase where no output was built by more than one leg', () => {
    expect(portablePhaseOf({ passed: true, compared: 0, startedAt: 100, endedAt: 250 }, 'portable')).toBeNull()
  })
})
