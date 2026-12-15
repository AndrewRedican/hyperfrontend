import type { JsonValue } from '../../service/run-contract'
import type { EnqueueOptions, JobQueue, LeasedJob, LeaseOptions } from '../contract'
import type { ConformanceApi, JobsHarness, Opened } from './conformance-api'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { NUMBER_NaN } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { isFrozen } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { withStore } from './conformance-api'
import { codeOf } from './harness'

/** One case of the run, given a queue of its own. */
type Case = (opened: Opened<JobQueue>) => Promise<void>

const INVALID = 'store-argument-invalid'

const BAD_LEASES: readonly (readonly [string, unknown])[] = [
  ['no options', undefined],
  ['a leaseMs of 0', { leaseMs: 0 }],
  ['a leaseMs of 86400001', { leaseMs: 86400001 }],
  ['a leaseMs of 1.5', { leaseMs: 1.5 }],
  ['no leaseMs', { limit: 1 }],
  ['a limit of 0', { leaseMs: 1000, limit: 0 }],
  ['a limit of 101', { leaseMs: 1000, limit: 101 }],
  ['a limit of 1.5', { leaseMs: 1000, limit: 1.5 }],
]

const BAD_ENQUEUES: readonly (readonly [string, unknown])[] = [
  ['a delayMs of -1', { delayMs: -1 }],
  ['a delayMs of 1.5', { delayMs: 1.5 }],
  ['a delayMs of 315360000001', { delayMs: 315360000001 }],
  ['a retry policy of no attempts', { retry: { attempts: 0 } }],
  ['a retry policy with a jitter of 2', { retry: { attempts: 3, jitter: 2 } }],
  ['a retry policy that is no object', { retry: 'never' }],
  ['options that are no object', 'soon'],
]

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
 * Registers the cases of order, of several jobs and of refused arguments, J-18 to J-36 and the case of the stored attempt count, inside the group `jobsConformance` opens.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 *
 * @example Registering them inside a run's group
 * ```typescript
 * api.describe(`JobQueue (${harness.label})`, () => {
 *   jobOrderCases(api, harness)
 * })
 * ```
 */
export function jobOrderCases(api: ConformanceApi, harness: JobsHarness): void {
  const { unitMs: unit, maxPayloadBytes } = harness
  const lease = 30 * unit
  const run = (name: string, body: Case): void => api.it(name, () => withStore(harness, body))
  const hooks = async (queue: JobQueue, options: LeaseOptions, name = 'webhooks'): Promise<JsonValue[]> =>
    (await queue.lease(name, options)).map((job) => job.payload)

  run('J-18 a job enqueued with delayMs is not leased before it', async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', 'later', { delayMs: 20 * unit })
    const atOnce = await hooks(store, { leaseMs: lease })
    await pass(19 * unit)
    const early = await hooks(store, { leaseMs: lease })
    await pass(unit)
    api.expect({ atOnce, early, due: await hooks(store, { leaseMs: lease }) }).toEqual({ atOnce: [], early: [], due: ['later'] })
  })
  run('J-19 jobs are leased by due time, then by the order they were enqueued in', async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', 'delayed', { delayMs: 20 * unit })
    await store.enqueue('acme', 'webhooks', 'second')
    await store.enqueue('globex', 'webhooks', 'third')
    await store.enqueue('acme', 'webhooks', 'sooner', { delayMs: 10 * unit })
    await pass(20 * unit)
    api.expect(await hooks(store, { leaseMs: lease, limit: 10 })).toEqual(['second', 'third', 'sooner', 'delayed'])
  })
  run('J-20 lease returns at most limit jobs', async ({ store }) => {
    for (const hook of ['a', 'b', 'c', 'd']) {
      await store.enqueue('acme', 'webhooks', hook)
    }
    api
      .expect([await hooks(store, { leaseMs: lease, limit: 3 }), await hooks(store, { leaseMs: lease, limit: 3 })])
      .toEqual([['a', 'b', 'c'], ['d']])
  })
  run('J-21 lease returns one job when limit is omitted', async ({ store }) => {
    for (const hook of ['a', 'b']) {
      await store.enqueue('acme', 'webhooks', hook)
    }
    api.expect(await hooks(store, { leaseMs: lease })).toEqual(['a'])
  })
  run('J-22 a job of one queue is not leased from another', async ({ store }) => {
    await store.enqueue('acme', 'webhooks', 'a hook')
    api
      .expect([await hooks(store, { leaseMs: lease }, 'mail'), (await store.lease('webhooks', { leaseMs: lease })).map((job) => job.queue)])
      .toEqual([[], ['webhooks']])
  })
  run('J-23 one lease returns jobs of two tenants, each with its own tenant', async ({ store }) => {
    await store.enqueue('acme', 'webhooks', 'of acme')
    await store.enqueue('globex', 'webhooks', 'of globex')
    api
      .expect(
        (await store.lease('webhooks', { leaseMs: lease, limit: 10 })).map((job) => `${job.tenant}:${job.id}:${job.payload as string}`)
      )
      .toEqual(['acme:1:of acme', 'globex:1:of globex'])
  })
  run('J-24 the ids of one tenant are 1, 2, 3 whatever another tenant enqueues', async ({ store }) => {
    const ids: string[] = []
    for (const tenant of ['acme', 'globex', 'acme', 'globex', 'globex', 'acme']) {
      ids.push(`${tenant}:${(await store.enqueue(tenant, tenant === 'acme' ? 'webhooks' : 'mail', {})).id}`)
    }
    api.expect(ids).toEqual(['acme:1', 'globex:1', 'acme:2', 'globex:2', 'globex:3', 'acme:3'])
  })
  run('J-25 two leases started together over one job return it once', async ({ store }) => {
    await store.enqueue('acme', 'webhooks', 'only one')
    const [left, right] = await promiseAll([store.lease('webhooks', { leaseMs: lease }), store.lease('webhooks', { leaseMs: lease })])
    api.expect(left.length + right.length).toEqual(1)
  })
  run('J-26 a payload is read back as its JSON text gives it, and changing it after enqueue changes nothing', async ({ store }) => {
    const payload = { kept: 1, gone: undefined, size: NUMBER_NaN, broken: 'half \uD83D', steps: [1] }
    await store.enqueue('acme', 'webhooks', payload as unknown as JsonValue)
    payload.steps.push(2)
    payload.kept = 2
    api.expect((await leased(store, lease)).payload).toEqual({ kept: 1, size: null, broken: 'half \uD83D', steps: [1] })
  })
  run('J-27 a payload over the bound is store-value-too-large', async ({ store }) => {
    // note: a string of n characters is n + 2 bytes of JSON text
    api
      .expect([
        await codeOf(store.enqueue('acme', 'webhooks', 'x'.repeat(maxPayloadBytes - 2))),
        await codeOf(store.enqueue('acme', 'webhooks', 'x'.repeat(maxPayloadBytes - 1))),
      ])
      .toEqual(['resolved', 'store-value-too-large'])
  })
  for (const queue of ['', 'Webhooks', 'web hooks', 'q'.repeat(64)]) {
    run(`J-28 the queue "${queue.slice(0, 12)}" of ${queue.length} characters is store-argument-invalid`, async ({ store }) => {
      api
        .expect([await codeOf(store.enqueue('acme', queue, {})), await codeOf(store.lease(queue, { leaseMs: lease }))])
        .toEqual([INVALID, INVALID])
    })
  }
  for (const [name, options] of BAD_LEASES) {
    run(`J-28 a lease with ${name} is store-argument-invalid`, async ({ store }) => {
      api.expect(await codeOf(store.lease('webhooks', options as LeaseOptions))).toEqual(INVALID)
    })
  }
  for (const [name, options] of BAD_ENQUEUES) {
    run(`J-28 an enqueue with ${name} is store-argument-invalid`, async ({ store }) => {
      api.expect(await codeOf(store.enqueue('acme', 'webhooks', {}, options as EnqueueOptions))).toEqual(INVALID)
    })
  }
  run('J-28 a bad tenant and a payload that has no JSON text are store-argument-invalid', async ({ store }) => {
    api
      .expect([
        await codeOf(store.enqueue('', 'webhooks', {})),
        await codeOf(store.enqueue('acme', 'webhooks', { count: BigInt(1) } as unknown as JsonValue)),
      ])
      .toEqual([INVALID, INVALID])
  })
  run('J-29 a job enqueued without a policy has maxAttempts 5', async ({ store }) => {
    await store.enqueue('acme', 'webhooks', {})
    api.expect((await leased(store, lease)).maxAttempts).toEqual(5)
  })
  run('J-30 lease of a queue with nothing due is an empty list', async ({ store }) => {
    api.expect(await store.lease('webhooks', { leaseMs: lease })).toEqual([])
  })
  run('J-31 complete and retry of a job nobody enqueued answer false and lost', async ({ store }) => {
    const stranger = {
      tenant: 'acme',
      queue: 'webhooks',
      id: '7',
      payload: {},
      createdAt: 1,
      attempt: 1,
      maxAttempts: 5,
      delivery: 1,
      leaseUntil: 2,
    }
    api.expect([await store.complete(stranger), await store.retry(stranger)]).toEqual([false, 'lost'])
  })
  for (const [name, change] of [
    ['no delivery', { delivery: undefined }],
    ['a delivery of 0', { delivery: 0 }],
    ['an id of 16 digits', { id: '1234567890123456' }],
    ['a tenant outside its rule', { tenant: '' }],
  ] as const) {
    run(`J-32 a value with ${name} is no job: store-argument-invalid`, async ({ store }) => {
      await store.enqueue('acme', 'webhooks', {})
      const value = { ...(await leased(store, lease)), ...change } as LeasedJob
      api.expect([await codeOf(store.complete(value)), await codeOf(store.retry(value))]).toEqual([INVALID, INVALID])
    })
  }
  run('J-32 a value that is no object is no job: store-argument-invalid', async ({ store }) => {
    api
      .expect([await codeOf(store.complete(null as unknown as LeasedJob)), await codeOf(store.retry('1' as unknown as LeasedJob))])
      .toEqual([INVALID, INVALID])
  })
  run('J-33 retry by a delivery whose lease ran out, and whose job nothing has moved since, answers retrying', async ({ store, pass }) => {
    await store.enqueue('acme', 'webhooks', {})
    const job = await leased(store, lease)
    await pass(2 * lease)
    api.expect(await store.retry(job)).toEqual('retrying')
  })
  if (harness.exact) {
    run(
      'J-34 leaseUntil is the clock plus leaseMs, and runAt of a job enqueued with delayMs is the clock plus it',
      async ({ store, pass }) => {
        const enqueued = await store.enqueue('acme', 'webhooks', {}, { delayMs: 20 })
        await pass(25)
        const job = await leased(store, 30)
        api.expect({ due: enqueued.runAt - enqueued.createdAt, until: job.leaseUntil - enqueued.createdAt }).toEqual({ due: 20, until: 55 })
      }
    )
  } else {
    run('J-34r leaseUntil is later than runAt, and runAt of a delayed job is later than its createdAt', async ({ store, pass }) => {
      const enqueued = await store.enqueue('acme', 'webhooks', {}, { delayMs: 20 * unit })
      await pass(25 * unit)
      const job = await leased(store, lease)
      api.expect([job.leaseUntil > enqueued.runAt, enqueued.runAt > enqueued.createdAt]).toEqual([true, true])
    })
  }
  run(
    'J-35 a job enqueued with a policy of its own has the maxAttempts and the waits of that policy, not of the queue',
    async ({ store, pass }) => {
      await store.enqueue('acme', 'webhooks', {}, { retry: { attempts: 2, baseMs: 3 * unit, capMs: 3 * unit } })
      const first = await leased(store, lease)
      await store.retry(first)
      await pass(3 * unit)
      const second = await leased(store, lease)
      api
        .expect({ maxAttempts: first.maxAttempts, attempt: second.attempt, last: await store.retry(second) })
        .toEqual({ maxAttempts: 2, attempt: 2, last: 'dead' })
    }
  )
  run(
    'J-36 complete with a delivery one below the current one is false, although attempt is unchanged in the value passed',
    async ({ store, pass }) => {
      await store.enqueue('acme', 'webhooks', {})
      await leased(store, lease)
      await pass(lease)
      const current = await leased(store, lease)
      api
        .expect([await store.complete({ ...current, delivery: current.delivery - 1 }), await store.complete(current)])
        .toEqual([false, true])
    }
  )
  run(
    'J-37 retry computes its wait and its last attempt from the attempt count the queue holds, not from the value passed',
    async ({ store, pass }) => {
      await store.enqueue('acme', 'webhooks', {}, { retry: { attempts: 3, baseMs: 10 * unit, capMs: 40 * unit } })
      const job = await leased(store, lease)
      const outcome = await store.retry({ ...job, attempt: 3 })
      await pass(10 * unit)
      api.expect({ outcome, attempt: (await leased(store, lease)).attempt }).toEqual({ outcome: 'retrying', attempt: 2 })
    }
  )
  run('a leased job and the list it comes in are frozen', async ({ store }) => {
    await store.enqueue('acme', 'webhooks', {})
    const jobs = await store.lease('webhooks', { leaseMs: lease })
    api.expect([isFrozen(jobs), isFrozen(jobs[0]), isFrozen(await store.enqueue('acme', 'webhooks', {}))]).toEqual([true, true, true])
  })
}
