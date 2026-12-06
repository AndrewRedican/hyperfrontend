import type { JobQueueMemoryOptions } from './contract'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { jobsConformance } from './__test-utils__/conformance-jobs'
import { codeOf, memoryJobsHarness } from './__test-utils__/harness'
import { memoryJobQueue } from './jobs-memory'

jobsConformance({ describe, it, expect }, memoryJobsHarness())
jobsConformance({ describe, it, expect }, memoryJobsHarness(true))

/**
 * Lists the lines of the error a factory throws for its options.
 *
 * @param build - Calls the factory.
 * @returns The lines of the thrown error's message, or an empty list when nothing was thrown.
 */
const refusedLines = (build: () => unknown): string[] => {
  try {
    build()
  } catch (error) {
    return error instanceof TypeError ? error.message.split(/\r?\n/) : ['not a TypeError']
  }
  return []
}

describe('memoryJobQueue', () => {
  it('ME-3 names each bad option on one line of one TypeError', () => {
    expect(refusedLines(() => memoryJobQueue({ maxPayloadBytes: 0, retry: { attempts: 0, jitter: 2 }, maxJobs: 10000001 }))).toEqual([
      'Invalid memoryJobQueue options:',
      '  - "maxPayloadBytes" must be an integer between 1 and 1048576.',
      '  - retry: "attempts" must be an integer between 1 and 100.',
      '  - retry: "jitter" must be a number between 0 and 1.',
      '  - "maxJobs" must be an integer between 1 and 10000000.',
    ])
  })

  it('refuses an option it does not know by its name, after the options it knows', () => {
    expect(refusedLines(() => memoryJobQueue({ maxJobs: 0, retries: { attempts: 3 } } as JobQueueMemoryOptions))).toEqual([
      'Invalid memoryJobQueue options:',
      '  - "maxJobs" must be an integer between 1 and 10000000.',
      '  - "retries" is not an option.',
    ])
  })

  it('refuses a member of retry that is no field of a policy by its name', () => {
    expect(refusedLines(() => memoryJobQueue({ retry: { attempts: 3, baseMS: 5000 } } as JobQueueMemoryOptions))).toEqual([
      'Invalid memoryJobQueue options:',
      '  - retry: "baseMS" is not an option.',
    ])
  })

  it('accepts each option at the edges of its range', () => {
    expect(
      refusedLines(() => [
        memoryJobQueue({ maxPayloadBytes: 1, maxJobs: 1, retry: { attempts: 1 } }),
        memoryJobQueue({ maxPayloadBytes: 1048576, maxJobs: 10000000, retry: { attempts: 100 } }),
      ])
    ).toEqual([])
  })

  it('ME-5 at maxJobs, an enqueue is store-full', async () => {
    const queue = memoryJobQueue({ maxJobs: 2 }, { now: handClock().now })
    await queue.enqueue('acme', 'webhooks', 'a')
    await queue.enqueue('globex', 'mail', 'b')
    expect(await codeOf(queue.enqueue('acme', 'webhooks', 'c'))).toBe('store-full')
  })

  it('ME-5 reads as before after an enqueue that was refused for the bound', async () => {
    const queue = memoryJobQueue({ maxJobs: 1 }, { now: handClock().now })
    await queue.enqueue('acme', 'webhooks', 'a')
    await codeOf(queue.enqueue('acme', 'webhooks', 'b'))
    expect((await queue.lease('webhooks', { leaseMs: 1000, limit: 10 })).map((job) => `${job.id}:${job.payload as string}`)).toEqual([
      '1:a',
    ])
  })

  it('spends no id on an enqueue that was refused for the bound', async () => {
    const queue = memoryJobQueue({ maxJobs: 1 }, { now: handClock().now })
    await queue.enqueue('acme', 'webhooks', 'a')
    await codeOf(queue.enqueue('acme', 'webhooks', 'b'))
    await queue.complete((await queue.lease('webhooks', { leaseMs: 1000 }))[0])
    expect((await queue.enqueue('acme', 'webhooks', 'c')).id).toBe('2')
  })

  it.each([
    ['completed', 5],
    ['dead', 1],
  ])('counts a %s job out of the bound', async (_name, attempts) => {
    const queue = memoryJobQueue({ maxJobs: 1, retry: { attempts } }, { now: handClock().now })
    await queue.enqueue('acme', 'webhooks', 'a')
    const [job] = await queue.lease('webhooks', { leaseMs: 1000 })
    await (attempts === 1 ? queue.retry(job) : queue.complete(job))
    expect(await codeOf(queue.enqueue('acme', 'webhooks', 'b'))).toBe('resolved')
  })

  it('counts a job whose last lease ran out out of the bound at the next lease', async () => {
    const clock = handClock()
    const queue = memoryJobQueue({ maxJobs: 1, retry: { attempts: 1 } }, { now: clock.now })
    await queue.enqueue('acme', 'webhooks', 'a')
    await queue.lease('webhooks', { leaseMs: 1000 })
    clock.shift(1000)
    await queue.lease('mail', { leaseMs: 1000 })
    expect(await codeOf(queue.enqueue('acme', 'webhooks', 'b'))).toBe('resolved')
  })

  it('answers lost to the delivery whose last lease ran out, once a lease call has ended the job', async () => {
    const clock = handClock()
    const queue = memoryJobQueue({ retry: { attempts: 1 } }, { now: clock.now })
    await queue.enqueue('acme', 'webhooks', 'a')
    const [job] = await queue.lease('webhooks', { leaseMs: 1000 })
    clock.shift(1000)
    await queue.lease('webhooks', { leaseMs: 1000 })
    expect([await queue.retry(job), await queue.complete(job)]).toEqual(['lost', false])
  })

  it('makes a job whose lease ran out due at the moment it ran out, ahead of one enqueued later', async () => {
    const clock = handClock()
    const queue = memoryJobQueue({}, { now: clock.now })
    await queue.enqueue('acme', 'webhooks', 'leased first')
    await queue.lease('webhooks', { leaseMs: 1000 })
    clock.shift(500)
    await queue.enqueue('acme', 'webhooks', 'enqueued while it ran', { delayMs: 600 })
    clock.shift(5000)
    expect((await queue.lease('webhooks', { leaseMs: 1000, limit: 10 })).map((job) => job.payload)).toEqual([
      'leased first',
      'enqueued while it ran',
    ])
  })

  it('ME-6 with jitter 0.5 and a random that returns 0.5, makes a retried job due after three quarters of its backoff', async () => {
    const clock = handClock()
    const queue = memoryJobQueue({ retry: { attempts: 3, baseMs: 1000, jitter: 0.5 } }, { now: clock.now, random: () => 0.5 })
    await queue.enqueue('acme', 'webhooks', 'a')
    await queue.retry((await queue.lease('webhooks', { leaseMs: 100 }))[0])
    clock.shift(749)
    const early = (await queue.lease('webhooks', { leaseMs: 100 })).length
    clock.shift(1)
    expect({ early, due: (await queue.lease('webhooks', { leaseMs: 100 })).length }).toEqual({ early: 0, due: 1 })
  })

  it('uses the policy of the queue for a job enqueued without one', async () => {
    const queue = memoryJobQueue({ retry: { attempts: 9 } }, { now: handClock().now })
    await queue.enqueue('acme', 'webhooks', 'a')
    expect((await queue.lease('webhooks', { leaseMs: 100 }))[0].maxAttempts).toBe(9)
  })

  it('ME-7 with no dependencies, stamps a job between two readings of Date.now and retries it with a wait of its own drawing', async () => {
    const before = Date.now()
    const queue = memoryJobQueue()
    const { createdAt } = await queue.enqueue('acme', 'webhooks', 'a')
    const outcome = await queue.retry((await queue.lease('webhooks', { leaseMs: 100 }))[0])
    expect({ stamped: createdAt >= before && createdAt <= Date.now(), outcome }).toEqual({ stamped: true, outcome: 'retrying' })
  })

  it('is frozen', () => {
    expect(Object.isFrozen(memoryJobQueue())).toBe(true)
  })
})
