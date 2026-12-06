import type { RetryPolicy } from '../../service/retry'
import type { JobQueue, LeasedJob } from '../contract'
import type { ConformanceApi, JobsHarness, Opened } from './conformance-api'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { isInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { resolveRetryPolicy, retryDelayMs } from '../../service/retry'
import { withStore } from './conformance-api'
import { jobOrderCases } from './conformance-jobs-order'
import { jobsMemberCases } from './conformance-members'

/** One case of the run, given a queue of its own. */
type Case = (opened: Opened<JobQueue>) => Promise<void>

/**
 * Leases the one job a case expects to be due.
 *
 * @param queue - The queue under test.
 * @param leaseMs - How long the lease runs.
 * @returns The job.
 * @throws {Error} When nothing was due, which fails the case.
 */
async function leased(queue: JobQueue, leaseMs: number): Promise<LeasedJob> {
  const [job] = await queue.lease('webhooks', { leaseMs })
  if (job === undefined) {
    throw createError('The queue leased nothing.')
  }
  return job
}

/**
 * Counts the jobs a lease returns now.
 *
 * @param queue - The queue under test.
 * @param leaseMs - How long the lease runs.
 * @returns How many jobs were due.
 */
async function dueNow(queue: JobQueue, leaseMs: number): Promise<number> {
  return (await queue.lease('webhooks', { leaseMs, limit: 10 })).length
}

/**
 * Registers the cases of the life of one job: J-1 to J-17.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 */
function lifeCases(api: ConformanceApi, harness: JobsHarness): void {
  const { unitMs: unit } = harness
  const lease = 30 * unit
  // note: The waits of this policy are 10, 20 and then 30 units, since the queue under test draws 0 for its jitter.
  const policy: RetryPolicy = { attempts: 4, baseMs: 10 * unit, capMs: 30 * unit }
  const waitAfter = (attempt: number): number => retryDelayMs(resolveRetryPolicy(policy), attempt, () => 0)
  // note: An instant "just before": one millisecond where time is exact, one unit where it is not.
  const step = harness.exact ? 1 : unit
  const suffix = harness.exact ? '' : 'r'
  const run = (name: string, body: Case): void => api.it(name, () => withStore(harness, body))

  if (harness.exact) {
    run('J-1 enqueue resolves with the id, the tenant, the queue and runAt equal to the clock', async ({ store, pass }) => {
      const first = await store.enqueue('acme', 'webhooks', { hook: 1 })
      await pass(7)
      const second = await store.enqueue('acme', 'webhooks', { hook: 2 })
      api
        .expect({
          id: second.id,
          tenant: second.tenant,
          queue: second.queue,
          created: second.createdAt - first.createdAt,
          due: second.runAt - second.createdAt,
        })
        .toEqual({ id: '2', tenant: 'acme', queue: 'webhooks', created: 7, due: 0 })
    })
  } else {
    run('J-1r enqueue resolves with the id, the tenant, the queue and a runAt that is a positive integer', async ({ store }) => {
      const job = await store.enqueue('acme', 'webhooks', { hook: 1 })
      api
        .expect({ id: job.id, tenant: job.tenant, queue: job.queue, whole: isInteger(job.runAt) && job.runAt > 0 })
        .toEqual({ id: '1', tenant: 'acme', queue: 'webhooks', whole: true })
    })
  }
  run('J-2 lease returns the job with its payload, attempt 1 and delivery 1', async ({ store }) => {
    const enqueued = await store.enqueue('acme', 'webhooks', { hook: 'deploy', tries: [1, 2] })
    const job = await leased(store, lease)
    api
      .expect({
        tenant: job.tenant,
        queue: job.queue,
        id: job.id,
        payload: job.payload,
        createdAt: job.createdAt,
        attempt: job.attempt,
        delivery: job.delivery,
      })
      .toEqual({
        tenant: 'acme',
        queue: 'webhooks',
        id: enqueued.id,
        payload: { hook: 'deploy', tries: [1, 2] },
        createdAt: enqueued.createdAt,
        attempt: 1,
        delivery: 1,
      })
  })
  run('J-3 a leased job is not leased again while its lease runs', async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', {})
    await leased(store, lease)
    await pass(lease - unit)
    api.expect(await dueNow(store, lease)).toEqual(0)
  })
  run('J-4 complete is true', async ({ store }) => {
    await store.enqueue('acme', 'webhooks', {})
    api.expect(await store.complete(await leased(store, lease))).toEqual(true)
  })
  run('J-5 a completed job is never leased again', async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', {})
    await store.complete(await leased(store, lease))
    await pass(10 * lease)
    api.expect(await dueNow(store, lease)).toEqual(0)
  })
  run('J-6 a second complete is false', async ({ store }) => {
    await store.enqueue('acme', 'webhooks', {})
    const job = await leased(store, lease)
    await store.complete(job)
    api.expect(await store.complete(job)).toEqual(false)
  })
  run('J-7 a job whose lease ran out is leased again with attempt 2 and delivery 2', async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', { hook: 'deploy' })
    await leased(store, lease)
    await pass(lease)
    const again = await leased(store, lease)
    api
      .expect({ payload: again.payload, attempt: again.attempt, delivery: again.delivery })
      .toEqual({ payload: { hook: 'deploy' }, attempt: 2, delivery: 2 })
  })
  run(`J-8${suffix} a job is not leased just before its lease runs out`, async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', {})
    await leased(store, lease)
    await pass(lease - step)
    api.expect(await dueNow(store, lease)).toEqual(0)
  })
  run(
    'J-9 once a second delivery holds the job, complete by the first is false and the second still completes',
    async ({ store, pass }) => {
      await store.enqueue('acme', 'webhooks', {})
      const first = await leased(store, lease)
      await pass(lease)
      const second = await leased(store, lease)
      api.expect([await store.complete(first), await store.complete(second)]).toEqual([false, true])
    }
  )
  run('J-10 complete after the lease ran out, before anyone took the job, is true', async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', {})
    const job = await leased(store, lease)
    await pass(2 * lease)
    api.expect([await store.complete(job), await dueNow(store, lease)]).toEqual([true, 0])
  })
  run('J-11 retry answers retrying, and the job is leased again once its wait has passed', async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', {}, { retry: policy })
    const outcome = await store.retry(await leased(store, lease))
    await pass(waitAfter(1))
    const again = await leased(store, lease)
    api.expect({ outcome, attempt: again.attempt, delivery: again.delivery }).toEqual({ outcome: 'retrying', attempt: 2, delivery: 2 })
  })
  run(`J-12${suffix} a retried job is not leased just before its wait has passed`, async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', {}, { retry: policy })
    await store.retry(await leased(store, lease))
    await pass(waitAfter(1) - step)
    api.expect(await dueNow(store, lease)).toEqual(0)
  })
  run('J-13 the wait grows by the factor of the policy', async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', {}, { retry: policy })
    await store.retry(await leased(store, lease))
    await pass(waitAfter(1))
    await store.retry(await leased(store, lease))
    await pass(2 * waitAfter(1) - unit)
    const early = await dueNow(store, lease)
    await pass(unit)
    api.expect({ early, attempt: (await leased(store, lease)).attempt }).toEqual({ early: 0, attempt: 3 })
  })
  run('J-14 the wait stops at the capMs of the policy', async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', {}, { retry: policy })
    for (const attempt of [1, 2]) {
      await store.retry(await leased(store, lease))
      await pass(waitAfter(attempt))
    }
    await store.retry(await leased(store, lease))
    await pass(30 * unit - unit)
    const early = await dueNow(store, lease)
    await pass(unit)
    api
      .expect({ early, attempt: (await leased(store, lease)).attempt, capped: waitAfter(3) })
      .toEqual({ early: 0, attempt: 4, capped: 30 * unit })
  })
  run('J-15 retry on the last attempt answers dead, and the job is never leased again', async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', {}, { retry: { attempts: 2, baseMs: 10 * unit } })
    await store.retry(await leased(store, lease))
    await pass(10 * unit)
    const outcome = await store.retry(await leased(store, lease))
    await pass(100 * lease)
    api.expect([outcome, await dueNow(store, lease)]).toEqual(['dead', 0])
  })
  run('J-16 a lease that runs out on the last attempt ends the job: it is never leased again', async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', {}, { retry: { attempts: 1 } })
    await leased(store, lease)
    await pass(lease)
    const after = await dueNow(store, lease)
    await pass(100 * lease)
    api.expect([after, await dueNow(store, lease)]).toEqual([0, 0])
  })
  run('J-17 retry by a delivery that lost its job answers lost', async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', {})
    const first = await leased(store, lease)
    await pass(lease)
    const second = await leased(store, lease)
    api.expect([await store.retry(first), await store.complete(second)]).toEqual(['lost', true])
  })
}

/**
 * Registers the conformance run of a job queue: one group named `JobQueue (<label>)` and one case per behaviour the interface promises.
 * It imports no test runner and never touches a clock, so an adapter in another repository runs it as a built-in does.
 * The queue under test is opened with a `random` that returns 0, which the cases rest on and cannot check.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 *
 * @example Running it against a built-in from a spec file
 * ```typescript
 * import { describe, expect, it } from '@hyperfrontend/testing'
 *
 * jobsConformance({ describe, it, expect }, harness)
 * ```
 */
export function jobsConformance(api: ConformanceApi, harness: JobsHarness): void {
  api.describe(`JobQueue (${harness.label})`, () => {
    lifeCases(api, harness)
    jobOrderCases(api, harness)
    jobsMemberCases(api, harness)
  })
}
