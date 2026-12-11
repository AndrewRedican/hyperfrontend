import type { HostJob } from '@hyperfrontend/forge'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { describe, expect, it } from '@hyperfrontend/testing'
import { pause, siblingGate, waitForJob } from './siblings'

/** A job as the CI host lists it. */
type JobStatus = HostJob

/** What one poll answers: the jobs, or what the lister rejects with. */
type Poll = readonly JobStatus[] | Error | string

/**
 * A job list answering one status per poll.
 *
 * @param polls - The jobs or the rejection each poll sees; the last repeats
 * @returns The lister and the polls made so far
 */
function polling(polls: readonly Poll[]): { fetchJobs: () => Promise<readonly JobStatus[]>; count: () => number } {
  let count = 0
  return {
    fetchJobs: async () => {
      const answer = polls[count] ?? (polls[polls.length - 1] as Poll)
      count += 1
      if (typeof answer === 'string' || answer instanceof Error) throw answer
      return answer
    },
    count: () => count,
  }
}

/** The Windows job of the run, still running. */
const RUNNING: JobStatus = { name: 'windows', leg: 'windows', state: 'running', outcome: null }

describe('waitForJob', () => {
  it('answers the conclusion of a completed job at once', async () => {
    const { fetchJobs } = polling([[{ name: 'windows', leg: 'windows', state: 'ended', outcome: 'success' }]])
    expect(await waitForJob({ fetchJobs, name: 'windows', timeoutMs: 1000, intervalMs: 1, now: () => 0 })).toBe('success')
  })

  it('polls until the job completes', async () => {
    const queued: JobStatus = { name: 'windows', leg: 'windows', state: 'waiting', outcome: null }
    const lister = polling([[queued], [{ ...queued, state: 'running' }], [{ ...queued, state: 'ended', outcome: 'failure' }]])
    const slept: number[] = []
    const conclusion = await waitForJob({
      fetchJobs: lister.fetchJobs,
      name: 'windows',
      timeoutMs: 1000,
      intervalMs: 7,
      now: () => 0,
      sleep: async (ms) => void slept.push(ms),
    })
    expect({ conclusion, polls: lister.count(), slept }).toEqual({ conclusion: 'failure', polls: 3, slept: [7, 7] })
  })

  it('gives up at the deadline', async () => {
    const { fetchJobs } = polling([[{ name: 'windows', leg: 'windows', state: 'running', outcome: null }]])
    let clock = 0
    const conclusion = await waitForJob({
      fetchJobs,
      name: 'windows',
      timeoutMs: 100,
      intervalMs: 1,
      now: () => (clock += 60),
      sleep: async () => undefined,
    })
    expect(conclusion).toBe('timeout')
  })

  it('answers absent when the run has no such job', async () => {
    const { fetchJobs } = polling([[{ name: 'plan', leg: null, state: 'ended', outcome: 'success' }]])
    expect(await waitForJob({ fetchJobs, name: 'windows', timeoutMs: 100, intervalMs: 1, now: () => 0 })).toBe('absent')
  })

  it('answers failure for an ended job without an outcome', async () => {
    const { fetchJobs } = polling([[{ name: 'windows', leg: 'windows', state: 'ended', outcome: null }]])
    expect(await waitForJob({ fetchJobs, name: 'windows', timeoutMs: 100, intervalMs: 1, now: () => 0 })).toBe('failure')
  })

  it('answers interrupted once the signal aborts, without another poll', async () => {
    const lister = polling([[RUNNING]])
    const controller = new AbortController()
    const outcome = await waitForJob({
      fetchJobs: lister.fetchJobs,
      name: 'windows',
      timeoutMs: 1000,
      intervalMs: 1,
      now: () => 0,
      sleep: async () => controller.abort(),
      signal: controller.signal,
    })
    expect({ outcome, polls: lister.count() }).toEqual({ outcome: 'interrupted', polls: 1 })
  })

  it('wakes from the pause between two polls as the signal aborts', async () => {
    const controller = new AbortController()
    const fetchJobs = async (): Promise<readonly JobStatus[]> => {
      setTimeout(() => controller.abort(), 5)
      return [RUNNING]
    }
    expect(await waitForJob({ fetchJobs, name: 'windows', timeoutMs: 600_000, intervalMs: 600_000, signal: controller.signal })).toBe(
      'interrupted'
    )
  })

  it('pauses with a timer by default', async () => {
    const { fetchJobs } = polling([
      [{ name: 'j', leg: 'j', state: 'waiting', outcome: null }],
      [{ name: 'j', leg: 'j', state: 'ended', outcome: 'success' }],
    ])
    expect(await waitForJob({ fetchJobs, name: 'j', timeoutMs: 1000, intervalMs: 1 })).toBe('success')
  })
})

describe('siblingGate', () => {
  const limits = { timeoutMs: 100, intervalMs: 1, sleep: async () => undefined }

  it('closes without a lister, naming the job it could not ask about', async () => {
    expect(await siblingGate({ ...limits, name: 'windows', fetchJobs: null })()).toBe(
      'sibling-environment: the CI host cannot be asked about windows'
    )
  })

  it('opens once the job succeeds, asking once for every publish', async () => {
    const lister = polling([[{ ...RUNNING, state: 'ended', outcome: 'success' }]])
    const gate = siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: () => 0 })
    expect({ first: await gate(), second: await gate(), polls: lister.count() }).toEqual({ first: null, second: null, polls: 1 })
  })

  it('closes when the job did not succeed', async () => {
    const lister = polling([[{ ...RUNNING, state: 'ended', outcome: 'failure' }]])
    expect(await siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: () => 0 })()).toBe(
      'sibling-environment: windows concluded failure'
    )
  })

  it('asks again after a poll that fails', async () => {
    const lister = polling([createError("listing the run's jobs answered 502"), [{ ...RUNNING, state: 'ended', outcome: 'success' }]])
    const gate = siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: () => 0 })
    expect({ closed: await gate(), polls: lister.count() }).toEqual({ closed: null, polls: 2 })
  })

  it('closes when the polls keep failing until the deadline, naming the last failure', async () => {
    const lister = polling([createError("listing the run's jobs answered 503")])
    let clock = 0
    const gate = siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: () => (clock += 60) })
    expect({ closed: await gate(), polls: lister.count() }).toEqual({
      closed: "sibling-environment: asking about windows failed: listing the run's jobs answered 503",
      polls: 2,
    })
  })

  it('closes as cancelled, naming the leg, when the run is interrupted while it waits', async () => {
    const controller = new AbortController()
    const gate = siblingGate({
      ...limits,
      name: 'windows',
      fetchJobs: polling([[RUNNING]]).fetchJobs,
      now: () => 0,
      sleep: async () => controller.abort(),
      signal: controller.signal,
    })
    expect(await gate()).toBe('cancelled: the run was interrupted while waiting on windows')
  })

  it('names a failure that is not an error object', async () => {
    const lister = polling(['offline'])
    expect(await siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: () => 0, timeoutMs: 0 })()).toBe(
      'sibling-environment: asking about windows failed: offline'
    )
  })
})

describe('siblingGate for the publish of one project', () => {
  const limits = { timeoutMs: 100, intervalMs: 1, sleep: async () => undefined }

  /**
   * The item of a project's chain on Windows among the run's jobs.
   *
   * @param project - Whose chain it is
   * @param state - How far the chain is
   * @param outcome - How it ended, when it has
   * @returns The item as the CI host lists it
   */
  function chain(project: string, state: JobStatus['state'], outcome: JobStatus['outcome'] = null): JobStatus {
    return { name: `${project} (windows)`, leg: null, state, outcome }
  }

  /**
   * A clock that moves on with every reading.
   *
   * @param step - How far each reading moves it, in milliseconds
   * @returns Reads the time, later at every reading
   */
  function ticking(step: number): () => number {
    let clock = 0
    return () => (clock += step)
  }

  it('judges each publish by its own chain while the leg still runs and another chain has failed', async () => {
    const lister = polling([[RUNNING, chain('lib-a', 'ended', 'success'), chain('lib-b', 'ended', 'failure')]])
    const gate = siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: () => 0 })
    expect({ passed: await gate('lib-a'), failed: await gate('lib-b') }).toEqual({
      passed: null,
      failed: 'sibling-environment: lib-b (windows) concluded failure',
    })
  })

  it('asks the host once for every publish that waits within the same interval', async () => {
    const lister = polling([[RUNNING, chain('lib-a', 'ended', 'success'), chain('lib-b', 'ended', 'success')]])
    const gate = siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: () => 0 })
    await Promise.all([gate('lib-a'), gate('lib-b')])
    expect(lister.count()).toBe(1)
  })

  it('waits for a chain that still runs, and for one the host has not listed yet', async () => {
    const lister = polling([[RUNNING, chain('lib-a', 'running')], [RUNNING], [RUNNING, chain('lib-a', 'ended', 'success')]])
    const gate = siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: ticking(1) })
    expect({ closed: await gate('lib-a'), polls: lister.count() }).toEqual({ closed: null, polls: 3 })
  })

  it('opens for a chain whose item never ended once the leg itself succeeded', async () => {
    const lister = polling([[{ ...RUNNING, state: 'ended', outcome: 'success' }]])
    expect(await siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: () => 0 })('lib-a')).toBeNull()
  })

  it('closes for a chain whose item never ended once the leg ended another way', async () => {
    const lister = polling([[{ ...RUNNING, state: 'ended', outcome: 'cancelled' }, chain('lib-a', 'running')]])
    expect(await siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: () => 0 })('lib-a')).toBe(
      'sibling-environment: windows concluded cancelled and lib-a (windows) left no outcome'
    )
  })

  it('closes when the run has neither the chain nor the leg', async () => {
    const lister = polling([[]])
    expect(await siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: () => 0 })('lib-a')).toBe(
      'sibling-environment: windows concluded absent'
    )
  })

  it('closes at the deadline for a chain that never ends', async () => {
    const lister = polling([[RUNNING, chain('lib-a', 'running')]])
    expect(await siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: ticking(60) })('lib-a')).toBe(
      'sibling-environment: lib-a (windows) concluded timeout'
    )
  })

  it('asks again after a listing that fails', async () => {
    const lister = polling([createError('socket hang up'), [RUNNING, chain('lib-a', 'ended', 'success')]])
    expect(await siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: ticking(1) })('lib-a')).toBeNull()
  })

  it('closes when the listings keep failing until the deadline, naming the last failure', async () => {
    const lister = polling(['socket hang up'])
    expect(await siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: ticking(60) })('lib-a')).toBe(
      'sibling-environment: asking about lib-a (windows) failed: socket hang up'
    )
  })

  it('closes as cancelled, naming the chain, when the run is interrupted', async () => {
    const lister = polling([[RUNNING, chain('lib-a', 'running')]])
    const gate = siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: () => 0, signal: AbortSignal.abort() })
    expect(await gate('lib-a')).toBe('cancelled: the run was interrupted while waiting on lib-a (windows)')
  })

  it('closes without a lister, naming the chain it could not ask about', async () => {
    expect(await siblingGate({ ...limits, name: 'windows', fetchJobs: null })('lib-a')).toBe(
      'sibling-environment: the CI host cannot be asked about lib-a (windows)'
    )
  })

  it('lets a project the plan gives no chain on the leg publish, without asking the host', async () => {
    const lister = polling([[RUNNING]])
    const gate = siblingGate({ ...limits, name: 'windows', projects: ['lib-b'], fetchJobs: lister.fetchJobs, now: () => 0 })
    expect({ closed: await gate('lib-a'), polls: lister.count() }).toEqual({ closed: null, polls: 0 })
  })

  it('holds a project the plan gives a chain on the leg to that chain', async () => {
    const lister = polling([[RUNNING, chain('lib-b', 'ended', 'failure')]])
    const gate = siblingGate({ ...limits, name: 'windows', projects: ['lib-b'], fetchJobs: lister.fetchJobs, now: () => 0 })
    expect(await gate('lib-b')).toBe('sibling-environment: lib-b (windows) concluded failure')
  })

  it('waits on the system clock and a timer by default', async () => {
    const lister = polling([
      [RUNNING, chain('lib-a', 'running')],
      [RUNNING, chain('lib-a', 'ended', 'success')],
    ])
    expect(await siblingGate({ timeoutMs: 60_000, intervalMs: 1, name: 'windows', fetchJobs: lister.fetchJobs })('lib-a')).toBeNull()
  })

  it('reports what each publish waited for and what came of it', async () => {
    const lines: string[] = []
    const lister = polling([[RUNNING, chain('lib-a', 'ended', 'success'), chain('lib-b', 'ended', 'failure')]])
    const gate = siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: () => 0, report: (line) => lines.push(line) })
    await gate('lib-a')
    await gate('lib-b')
    expect(lines).toEqual([
      'the publish of lib-a waited on its chain on windows: it may run',
      'the publish of lib-b waited on its chain on windows: sibling-environment: lib-b (windows) concluded failure',
    ])
  })
})

describe('siblingGate beside the run state', () => {
  const limits = { timeoutMs: 100, intervalMs: 1, sleep: async () => undefined, now: () => 0 }
  const succeeded = (): (() => Promise<readonly JobStatus[]>) => polling([[{ ...RUNNING, state: 'ended', outcome: 'success' }]]).fetchJobs

  /**
   * The line a gate reports, and what it answers.
   *
   * @param options - What the gate is built with, less the leg, the limits and the report
   * @returns The lines reported and the answer
   */
  async function decided(options: Omit<Parameters<typeof siblingGate>[0], 'name' | 'timeoutMs' | 'intervalMs'>): Promise<object> {
    const lines: string[] = []
    const closed = await siblingGate({ ...limits, name: 'windows', report: (line) => lines.push(line), ...options })()
    return { closed, lines }
  }

  it('opens on the host alone and logs the run state beside it', async () => {
    expect(await decided({ fetchJobs: succeeded(), askService: async () => 'failure' })).toEqual({
      closed: null,
      lines: ['the publishes wait on windows: the CI host says success, the run state says failure'],
    })
  })

  it('logs a run state that cannot be asked', async () => {
    expect(await decided({ fetchJobs: succeeded(), askService: null })).toEqual({
      closed: null,
      lines: ['the publishes wait on windows: the CI host says success, the run state says nothing: it cannot be asked'],
    })
  })

  it('logs a run state that holds no end yet', async () => {
    expect(await decided({ fetchJobs: succeeded(), askService: async () => null })).toEqual({
      closed: null,
      lines: ['the publishes wait on windows: the CI host says success, the run state says nothing yet'],
    })
  })

  it('logs a run state that failed to answer, asked once', async () => {
    let asked = 0
    const askService = async (): Promise<string | null> => {
      asked += 1
      throw createError('the run-state service did not answer')
    }
    expect({ ...(await decided({ fetchJobs: succeeded(), askService })), asked }).toEqual({
      closed: null,
      lines: ['the publishes wait on windows: the CI host says success, the run state says nothing: the run-state service did not answer'],
      asked: 1,
    })
  })

  it('logs nothing from the host when it cannot be asked, and stays closed', async () => {
    expect(await decided({ fetchJobs: null, askService: async () => 'success' })).toEqual({
      closed: 'sibling-environment: the CI host cannot be asked about windows',
      lines: ['the publishes wait on windows: the CI host says nothing, the run state says success'],
    })
  })

  it('opens when both decide and both say success', async () => {
    expect(
      await siblingGate({
        ...limits,
        name: 'windows',
        fetchJobs: succeeded(),
        askService: async () => 'success',
        decides: 'host-and-service',
      })()
    ).toBeNull()
  })

  it('polls the run state on the system clock and a timer by default', async () => {
    const gate = siblingGate({
      name: 'windows',
      timeoutMs: 100,
      intervalMs: 1,
      fetchJobs: succeeded(),
      askService: async () => 'success',
      decides: 'host-and-service',
    })
    expect(await gate()).toBeNull()
  })

  it('closes when both decide and the run state says another outcome', async () => {
    expect(
      await siblingGate({
        ...limits,
        name: 'windows',
        fetchJobs: succeeded(),
        askService: async () => 'failure',
        decides: 'host-and-service',
      })()
    ).toBe('sibling-environment: the run state says windows ended failure')
  })

  it("closes on the host's word first when both decide", async () => {
    const failed = polling([[{ ...RUNNING, state: 'ended', outcome: 'failure' }]]).fetchJobs
    expect(
      await siblingGate({ ...limits, name: 'windows', fetchJobs: failed, askService: async () => 'success', decides: 'host-and-service' })()
    ).toBe('sibling-environment: windows concluded failure')
  })

  it('closes when both decide and the run state cannot be asked', async () => {
    expect(await siblingGate({ ...limits, name: 'windows', fetchJobs: succeeded(), askService: null, decides: 'host-and-service' })()).toBe(
      'sibling-environment: the run state cannot be asked about windows'
    )
  })

  it('polls the run state until it holds the end when both decide', async () => {
    const answers: (string | null | Error)[] = [null, createError('502'), 'success']
    const askService = async (): Promise<string | null> => {
      const answer = answers.shift() ?? null
      if (answer instanceof Error) throw answer
      return answer
    }
    expect(await siblingGate({ ...limits, name: 'windows', fetchJobs: succeeded(), askService, decides: 'host-and-service' })()).toBeNull()
  })

  it('closes at the deadline when the run state never holds the end', async () => {
    let clock = 0
    const gate = siblingGate({
      ...limits,
      now: () => (clock += 60),
      name: 'windows',
      fetchJobs: succeeded(),
      askService: async () => null,
      decides: 'host-and-service',
    })
    expect(await gate()).toBe('sibling-environment: the run state holds no end of windows')
  })

  it('stops polling the run state once the signal aborts', async () => {
    const controller = new AbortController()
    const askService = async (): Promise<string | null> => {
      controller.abort()
      return null
    }
    const gate = siblingGate({
      ...limits,
      name: 'windows',
      fetchJobs: succeeded(),
      askService,
      decides: 'host-and-service',
      signal: controller.signal,
    })
    expect(await gate()).toBe('sibling-environment: the run state holds no end of windows')
  })

  it('stops polling a run state that fails once the signal aborts, naming the failure', async () => {
    const controller = new AbortController()
    const askService = async (): Promise<string | null> => {
      controller.abort()
      throw createError('502')
    }
    const gate = siblingGate({
      ...limits,
      name: 'windows',
      fetchJobs: succeeded(),
      askService,
      decides: 'host-and-service',
      signal: controller.signal,
    })
    expect(await gate()).toBe('sibling-environment: asking the run state about windows failed: 502')
  })

  it('closes at the deadline when the run state keeps failing, naming the last failure', async () => {
    let clock = 0
    const gate = siblingGate({
      ...limits,
      now: () => (clock += 60),
      name: 'windows',
      fetchJobs: succeeded(),
      askService: () => Promise.reject('offline'),
      decides: 'host-and-service',
    })
    expect(await gate()).toBe('sibling-environment: asking the run state about windows failed: offline')
  })
})

describe('pause', () => {
  it('resolves after the time', async () => {
    await expect(pause(1)).resolves.toBeUndefined()
  })

  it('resolves after the time under a signal that never aborts', async () => {
    await expect(pause(1, new AbortController().signal)).resolves.toBeUndefined()
  })

  it('resolves as the signal aborts, long before the time', async () => {
    const controller = new AbortController()
    const pending = pause(600_000, controller.signal)
    controller.abort()
    await expect(pending).resolves.toBeUndefined()
  })

  it('resolves at once under a signal that already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(pause(600_000, controller.signal)).resolves.toBeUndefined()
  })
})
