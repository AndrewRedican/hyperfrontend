import type { JobStatus } from './__test-utils__/polling'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { describe, expect, it } from '@hyperfrontend/testing'
import { polling, RUNNING } from './__test-utils__/polling'
import { pause, waitForJob } from './siblings'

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

  it('asks again after a poll that fails', async () => {
    const lister = polling([createError("listing the run's jobs answered 502"), [{ ...RUNNING, state: 'ended', outcome: 'success' }]])
    const outcome = await waitForJob({
      fetchJobs: lister.fetchJobs,
      name: 'windows',
      timeoutMs: 100,
      intervalMs: 1,
      now: () => 0,
      sleep: async () => undefined,
    })
    expect({ outcome, polls: lister.count() }).toEqual({ outcome: 'success', polls: 2 })
  })

  it('rejects with the failure of the last poll when the polls keep failing until the deadline', async () => {
    const lister = polling([createError("listing the run's jobs answered 503")])
    let clock = 0
    const waiting = waitForJob({
      fetchJobs: lister.fetchJobs,
      name: 'windows',
      timeoutMs: 100,
      intervalMs: 1,
      now: () => (clock += 60),
      sleep: async () => undefined,
    })
    await expect(waiting).rejects.toThrow("listing the run's jobs answered 503")
  })

  it('pauses with a timer by default', async () => {
    const { fetchJobs } = polling([
      [{ name: 'j', leg: 'j', state: 'waiting', outcome: null }],
      [{ name: 'j', leg: 'j', state: 'ended', outcome: 'success' }],
    ])
    expect(await waitForJob({ fetchJobs, name: 'j', timeoutMs: 1000, intervalMs: 1 })).toBe('success')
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
