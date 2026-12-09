import { memoryJobQueue } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createJobs } from './jobs'

describe('createJobs', () => {
  it('names the queues after the tenant and counts what this process did', async () => {
    const jobs = createJobs(memoryJobQueue(), 'acme')
    await jobs.enqueue('webhooks', { a: 1 })
    jobs.finished('webhooks')
    await jobs.enqueue('mirror-push', { b: 1 })
    expect(jobs.counts()).toEqual({ 'acme-webhooks': { enqueued: 1, finished: 1 }, 'acme-mirror-push': { enqueued: 1, finished: 0 } })
  })

  it("keeps two tenants on one queue from leasing each other's jobs", async () => {
    const queue = memoryJobQueue()
    await createJobs(queue, 'acme').enqueue('webhooks', { tenant: 'acme' })
    await createJobs(queue, 'beta').enqueue('webhooks', { tenant: 'beta' })
    const leased = await queue.lease(createJobs(queue, 'beta').nameOf('webhooks'), { limit: 10, leaseMs: 30000 })
    expect(leased.map((job) => job.payload)).toEqual([{ tenant: 'beta' }])
  })
})
