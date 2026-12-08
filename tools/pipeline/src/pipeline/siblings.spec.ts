import type { HostJob } from '@hyperfrontend/forge'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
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

  it('names a failure that is not an error object', async () => {
    const lister = polling(['offline'])
    expect(await siblingGate({ ...limits, name: 'windows', fetchJobs: lister.fetchJobs, now: () => 0, timeoutMs: 0 })()).toBe(
      'sibling-environment: asking about windows failed: offline'
    )
  })
})

describe('pause', () => {
  it('resolves after the time', async () => {
    await expect(pause(1)).resolves.toBeUndefined()
  })
})
