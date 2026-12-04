import type { LeasedJob } from '../contract'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { jobsConformance } from '../__test-utils__/conformance-jobs'
import { codeOf } from '../__test-utils__/harness'
import { engine, openTempStores, sqliteJobsHarness, withHandle } from './__test-utils__/temp-stores'

const directory = useTempDir({ prefix: 'hf-sqlite-jobs-' })

/**
 * Reads the rows of the jobs table through a plain handle.
 *
 * @param path - The database file.
 * @param columns - The columns to read.
 * @returns The rows, in the order the jobs were enqueued.
 */
const rowsOf = (path: string, columns: string): Record<string, unknown>[] =>
  withHandle(path, (handle) => handle.prepare(`SELECT ${columns} FROM jobs ORDER BY seq`).all())

/**
 * Cuts the stored payload of one job short through a plain handle, so that its text no longer parses.
 *
 * @param path - The database file.
 * @param id - The job's id within its tenant.
 */
const cutPayload = (path: string, id: number): void => {
  withHandle(path, (handle) => handle.prepare('UPDATE jobs SET payload = \'{"cut":\' WHERE id = ?').run(id))
}

describe('the SQLite job queue', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it('SQ-8 keeps a leased job leased across a reopen, and its delivery still completes it', async () => {
    const first = openTempStores(directory.path)
    await first.stores.jobs.enqueue('acme', 'webhooks', { hook: 'deploy' })
    const [job] = await first.stores.jobs.lease('webhooks', { leaseMs: 30000 })
    await first.stores.close()
    const { stores } = openTempStores(directory.path)
    const again = await stores.jobs.lease('webhooks', { leaseMs: 30000 })
    const completed = await stores.jobs.complete(job)
    await stores.close()
    expect({ again, completed }).toEqual({ again: [], completed: true })
  })

  it('SQ-8 keeps the attempts and the deliveries of a job across a reopen', async () => {
    const first = openTempStores(directory.path)
    await first.stores.jobs.enqueue('acme', 'webhooks', { hook: 'deploy' })
    await first.stores.jobs.lease('webhooks', { leaseMs: 30000 })
    await first.stores.close()
    const { stores, clock } = openTempStores(directory.path)
    clock.shift(30000)
    const again = await stores.jobs.lease('webhooks', { leaseMs: 30000 })
    await stores.close()
    expect(again).toEqual([
      {
        tenant: 'acme',
        queue: 'webhooks',
        id: '1',
        payload: { hook: 'deploy' },
        createdAt: 1700000000000,
        attempt: 2,
        maxAttempts: 5,
        delivery: 2,
        leaseUntil: 1700000060000,
      },
    ])
  })

  it('SQ-8 goes on counting the ids of a tenant where it stopped before the reopen', async () => {
    const first = openTempStores(directory.path)
    await first.stores.jobs.enqueue('acme', 'webhooks', {})
    await first.stores.jobs.enqueue('acme', 'mail', {})
    await first.stores.close()
    const { stores } = openTempStores(directory.path)
    const enqueued = await stores.jobs.enqueue('acme', 'webhooks', {})
    await stores.close()
    expect(enqueued.id).toBe('3')
  })

  it('stores a job with its resolved policy, ready, with no attempt spent', async () => {
    const { stores, path } = openTempStores(directory.path)
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'deploy' }, { retry: { attempts: 8, baseMs: 5000 }, delayMs: 250 })
    const rows = rowsOf(path, 'tenant, id, queue, state, run_at, lease_until, attempts, deliveries, max_attempts, retry, payload, ended_at')
    await stores.close()
    expect(rows).toEqual([
      {
        tenant: 'acme',
        id: 1,
        queue: 'webhooks',
        state: 'ready',
        run_at: 1700000000250,
        lease_until: null,
        attempts: 0,
        deliveries: 0,
        max_attempts: 8,
        retry: '{"attempts":8,"baseMs":5000,"factor":2,"capMs":300000,"jitter":0.5}',
        payload: '{"hook":"deploy"}',
        ended_at: null,
      },
    ])
  })

  it('removes the row of a completed job', async () => {
    const { stores, path } = openTempStores(directory.path)
    await stores.jobs.enqueue('acme', 'webhooks', {})
    const [job] = await stores.jobs.lease('webhooks', { leaseMs: 30000 })
    await stores.jobs.complete(job)
    const rows = rowsOf(path, 'state')
    await stores.close()
    expect(rows).toEqual([])
  })

  it('keeps the row of a job that died at a retry, where an operator reads it', async () => {
    const { stores, path } = openTempStores(directory.path, { retry: { attempts: 1 } })
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'deploy' })
    const [job] = await stores.jobs.lease('webhooks', { leaseMs: 30000 })
    const outcome = await stores.jobs.retry(job)
    const rows = withHandle(path, (handle) =>
      handle.prepare("SELECT tenant, id, queue, payload, attempts, ended_at FROM jobs WHERE state = 'dead'").all()
    )
    await stores.close()
    expect({ outcome, rows }).toEqual({
      outcome: 'dead',
      rows: [{ tenant: 'acme', id: 1, queue: 'webhooks', payload: '{"hook":"deploy"}', attempts: 1, ended_at: 1700000000000 }],
    })
  })

  it('SQ-19 keeps a dead row through the turns of the reaper until its retention has passed', async () => {
    const { stores, clock, path } = openTempStores(directory.path, { retry: { attempts: 1 }, deadRetentionMs: 5000, reapEveryMs: 1000 })
    await stores.jobs.enqueue('acme', 'webhooks', {})
    await stores.jobs.retry((await stores.jobs.lease('webhooks', { leaseMs: 30000 }))[0])
    await clock.run(4000)
    const rows = rowsOf(path, 'state')
    await stores.close()
    expect(rows).toEqual([{ state: 'dead' }])
  })

  it('SQ-19 deletes a dead row at the first turn of the reaper after its retention', async () => {
    const { stores, clock, path } = openTempStores(directory.path, { retry: { attempts: 1 }, deadRetentionMs: 5000, reapEveryMs: 1000 })
    await stores.jobs.enqueue('acme', 'webhooks', {})
    await stores.jobs.retry((await stores.jobs.lease('webhooks', { leaseMs: 30000 }))[0])
    await clock.run(5000)
    const rows = rowsOf(path, 'state')
    await stores.close()
    expect(rows).toEqual([])
  })

  it('SQ-39 ends a job whose payload does not parse at the lease that meets it, hands out the others and reports one failure', async () => {
    const { stores, path, events } = openTempStores(directory.path)
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'first' })
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'cut' })
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'third' })
    cutPayload(path, 2)
    const leased = await stores.jobs.lease('webhooks', { leaseMs: 30000, limit: 3 })
    const reported = [...events]
    const again = await stores.jobs.lease('webhooks', { leaseMs: 30000, limit: 3 })
    const rows = rowsOf(path, 'id, state, attempts, deliveries, lease_until, ended_at')
    await stores.close()
    expect({ leased: leased.map((job) => job.payload), again, rows, reported, later: events.length }).toEqual({
      leased: [{ hook: 'first' }, { hook: 'third' }],
      again: [],
      rows: [
        { id: 1, state: 'leased', attempts: 1, deliveries: 1, lease_until: 1700000030000, ended_at: null },
        { id: 2, state: 'dead', attempts: 0, deliveries: 0, lease_until: null, ended_at: 1700000000000 },
        { id: 3, state: 'leased', attempts: 1, deliveries: 1, lease_until: 1700000030000, ended_at: null },
      ],
      reported: [{ type: 'failure', code: 'store-corrupt', name: 'SyntaxError', method: null, route: null, path: null }],
      later: 1,
    })
  })

  it('SQ-39 leaves the attempts and the deliveries of an unreadable job as they were before the lease that ended it', async () => {
    const { stores, clock, path } = openTempStores(directory.path)
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'deploy' })
    await stores.jobs.lease('webhooks', { leaseMs: 1000 })
    clock.shift(1000)
    cutPayload(path, 1)
    await stores.jobs.lease('webhooks', { leaseMs: 1000 })
    const rows = rowsOf(path, 'state, attempts, deliveries, ended_at')
    await stores.close()
    expect(rows).toEqual([{ state: 'dead', attempts: 1, deliveries: 1, ended_at: 1700000001000 }])
  })

  it('SQ-39 leases nothing from a queue whose only job is unreadable, and does not reject', async () => {
    const { stores, path } = openTempStores(directory.path)
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'deploy' })
    cutPayload(path, 1)
    const leased = await stores.jobs.lease('webhooks', { leaseMs: 30000 })
    await stores.close()
    expect(leased).toEqual([])
  })

  it('SQ-39 leaves the other queues as they were: their leases meet no unreadable job and report nothing', async () => {
    const { stores, path, events } = openTempStores(directory.path)
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'cut' })
    await stores.jobs.enqueue('acme', 'mail', { letter: 1 })
    cutPayload(path, 1)
    const leased = await stores.jobs.lease('mail', { leaseMs: 30000, limit: 3 })
    const rows = rowsOf(path, 'queue, state')
    await stores.close()
    expect({ leased: leased.map((job) => job.payload), rows, events }).toEqual({
      leased: [{ letter: 1 }],
      rows: [
        { queue: 'webhooks', state: 'ready' },
        { queue: 'mail', state: 'leased' },
      ],
      events: [],
    })
  })

  it('SQ-39 reports one failure for each unreadable job of a lease, and nothing of any job', async () => {
    const { stores, path, events } = openTempStores(directory.path)
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'cut' })
    await stores.jobs.enqueue('globex', 'webhooks', { hook: 'kept' })
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'cut too' })
    withHandle(path, (handle) => handle.exec("UPDATE jobs SET payload = 'secret, and no JSON' WHERE tenant = 'acme'"))
    const leased = await stores.jobs.lease('webhooks', { leaseMs: 30000, limit: 3 })
    await stores.close()
    const failure = { type: 'failure', code: 'store-corrupt', name: 'SyntaxError', method: null, route: null, path: null }
    expect({ leased: leased.map((job) => job.payload), events }).toEqual({ leased: [{ hook: 'kept' }], events: [failure, failure] })
  })

  it('SQ-39 hands out only what its statement took: a lease of one that meets an unreadable job is empty, and the next takes the job behind it', async () => {
    const { stores, path } = openTempStores(directory.path)
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'cut' })
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'behind' })
    cutPayload(path, 1)
    const first = await stores.jobs.lease('webhooks', { leaseMs: 30000 })
    const second = await stores.jobs.lease('webhooks', { leaseMs: 30000 })
    await stores.close()
    expect({ first, second: second.map((job) => job.payload) }).toEqual({ first: [], second: [{ hook: 'behind' }] })
  })

  it('SQ-39 ends an unreadable job when the stores were given no sink', async () => {
    const { stores, path } = openTempStores(directory.path, {}, { report: undefined })
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'cut' })
    cutPayload(path, 1)
    const leased = await stores.jobs.lease('webhooks', { leaseMs: 30000 })
    const rows = rowsOf(path, 'state')
    await stores.close()
    expect({ leased, rows }).toEqual({ leased: [], rows: [{ state: 'dead' }] })
  })

  it('SQ-39 hands out the readable jobs of a lease whose sink throws', async () => {
    const { stores, path } = openTempStores(
      directory.path,
      {},
      {
        report: () => {
          throw new Error('the sink failed')
        },
      }
    )
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'cut' })
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'kept' })
    cutPayload(path, 1)
    const leased = await stores.jobs.lease('webhooks', { leaseMs: 30000, limit: 2 })
    await stores.close()
    expect(leased.map((job) => job.payload)).toEqual([{ hook: 'kept' }])
  })

  it('SQ-39 removes the row of an unreadable job at the first turn of the reaper after its retention, as any dead job', async () => {
    const { stores, clock, path } = openTempStores(directory.path, { deadRetentionMs: 5000, reapEveryMs: 1000 })
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'cut' })
    cutPayload(path, 1)
    await stores.jobs.lease('webhooks', { leaseMs: 30000 })
    await clock.run(4000)
    const before = rowsOf(path, 'state')
    await clock.run(1000)
    const after = rowsOf(path, 'state')
    await stores.close()
    expect({ before, after }).toEqual({ before: [{ state: 'dead' }], after: [] })
  })

  it('SQ-39 rejects the retry of a job whose policy does not parse with store-corrupt, and leaves the job with its delivery', async () => {
    const { stores, path } = openTempStores(directory.path)
    await stores.jobs.enqueue('acme', 'webhooks', {})
    const [job] = await stores.jobs.lease('webhooks', { leaseMs: 30000 })
    withHandle(path, (handle) => handle.exec("UPDATE jobs SET retry = 'not json'"))
    const code = await codeOf(stores.jobs.retry(job))
    const completed = await stores.jobs.complete(job)
    await stores.close()
    expect({ code, completed }).toEqual({ code: 'store-corrupt', completed: true })
  })

  it('SQ-39 lets a job whose policy does not parse spend its attempts and die at the reaper, while its queue goes on', async () => {
    const { stores, clock, path, events } = openTempStores(directory.path, { retry: { attempts: 2 }, reapEveryMs: 60000 })
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'policy cut' })
    await stores.jobs.enqueue('acme', 'webhooks', { hook: 'whole' })
    withHandle(path, (handle) => handle.exec("UPDATE jobs SET retry = 'not json' WHERE id = 1"))
    const [cut, whole] = await stores.jobs.lease('webhooks', { leaseMs: 1000, limit: 2 })
    const codes = [await codeOf(stores.jobs.retry(cut)), await codeOf(stores.jobs.retry(whole))]
    await clock.run(1000)
    const second = await stores.jobs.lease('webhooks', { leaseMs: 1000, limit: 2 })
    codes.push(await codeOf(stores.jobs.retry(second[0])), `${await stores.jobs.complete(second[1])}`)
    await clock.run(1000)
    const third = await stores.jobs.lease('webhooks', { leaseMs: 1000, limit: 2 })
    await clock.run(58000)
    const rows = rowsOf(path, 'id, state, attempts')
    await stores.close()
    expect({ codes, second: second.map((job) => job.payload), third, rows, dead: events.map((event) => event.type) }).toEqual({
      codes: ['store-corrupt', 'resolved', 'store-corrupt', 'true'],
      second: [{ hook: 'policy cut' }, { hook: 'whole' }],
      third: [],
      rows: [{ id: 1, state: 'dead', attempts: 2 }],
      dead: ['turn'],
    })
  })

  it('SQ-40 never returns a job whose lease ran out on its last attempt to a worker that polls, and reports it dead at the next turn of the reaper', async () => {
    const { stores, clock, events } = openTempStores(directory.path, { retry: { attempts: 1 }, reapEveryMs: 60000 })
    await stores.jobs.enqueue('acme', 'webhooks', {})
    await stores.jobs.lease('webhooks', { leaseMs: 1000 })
    const polled: LeasedJob[] = []
    for (let second = 1; second < 60; second += 1) {
      await clock.run(1000)
      polled.push(...(await stores.jobs.lease('webhooks', { leaseMs: 1000 })))
    }
    await clock.run(1000)
    await stores.close()
    expect({ polled, events }).toEqual({
      polled: [],
      events: [
        expect.objectContaining({
          type: 'turn',
          schedule: 'store-reaper',
          outcome: 'completed',
          annotations: { dead: 1, released: 0, purged: 0 },
        }),
      ],
    })
  })

  it('leaves a job whose lease ran out on its last attempt leased until the reaper marks it dead', async () => {
    const { stores, clock, path } = openTempStores(directory.path, { retry: { attempts: 1 } })
    await stores.jobs.enqueue('acme', 'webhooks', {})
    await stores.jobs.lease('webhooks', { leaseMs: 1000 })
    clock.shift(1000)
    await stores.jobs.lease('webhooks', { leaseMs: 1000 })
    const rows = rowsOf(path, 'state, ended_at')
    await stores.close()
    expect(rows).toEqual([{ state: 'leased', ended_at: null }])
  })

  it('hands back the run-out leases of every queue at a lease of any queue', async () => {
    const { stores, clock } = openTempStores(directory.path)
    await stores.jobs.enqueue('acme', 'mail', { letter: 1 })
    const [first] = await stores.jobs.lease('mail', { leaseMs: 1000 })
    clock.shift(1000)
    await stores.jobs.lease('webhooks', { leaseMs: 1000 })
    const completed = await stores.jobs.complete(first)
    const [second] = await stores.jobs.lease('mail', { leaseMs: 1000 })
    await stores.close()
    expect({ completed, delivery: second.delivery, attempt: second.attempt }).toEqual({ completed: false, delivery: 2, attempt: 2 })
  })

  it('makes a handed-back job due from the moment its lease ran out', async () => {
    const { stores, clock, path } = openTempStores(directory.path)
    await stores.jobs.enqueue('acme', 'mail', {})
    await stores.jobs.lease('mail', { leaseMs: 1000 })
    clock.shift(4000)
    await stores.jobs.lease('webhooks', { leaseMs: 1000 })
    const rows = rowsOf(path, 'state, run_at, lease_until')
    await stores.close()
    expect(rows).toEqual([{ state: 'ready', run_at: 1700000001000, lease_until: null }])
  })

  it('takes the jitter of a backoff from the random source it was given', async () => {
    const { stores, path } = openTempStores(directory.path, {}, { random: () => 0.5 })
    await stores.jobs.enqueue('acme', 'webhooks', {})
    await stores.jobs.retry((await stores.jobs.lease('webhooks', { leaseMs: 30000 }))[0])
    const rows = rowsOf(path, 'state, run_at')
    await stores.close()
    expect(rows).toEqual([{ state: 'ready', run_at: 1700000000750 }])
  })
})

jobsConformance(
  { describe, it, expect },
  sqliteJobsHarness(() => directory.path)
)
