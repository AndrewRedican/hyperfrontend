import type { WorkerBench } from '../__test-utils__/deliveries'
import { describe, expect, it } from '@hyperfrontend/testing'
import { HOOK_ID, HOOK_SECRET, HOOK_SETTINGS, PREVIOUS_SECRET, REPOSITORY_ID, workerBench } from '../__test-utils__/deliveries'
import { standInReceiver } from '../__test-utils__/receiver'

/**
 * Runs one turn over one job and reads what became of it.
 *
 * @param bench - The worker, its job enqueued.
 * @param sent - The deliveries the receiver took in.
 * @returns How many deliveries were sent, what is still due an hour later, the queue's counts and the failures reported.
 */
async function outcomeOf(bench: WorkerBench, sent: readonly unknown[]): Promise<Record<string, unknown>> {
  await bench.turn()
  bench.clock.now += 3600000
  return { sent: sent.length, due: await bench.due(), counts: bench.jobs.counts()[bench.jobs.nameOf('webhooks')], codes: bench.codes() }
}

describe('a webhook job that is completed without a delivery', () => {
  it('is one whose repository is gone', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue()
    const record = await bench.collections.repositories.get('forge', 'acme/widgets')
    await bench.collections.repositories.delete('forge', 'acme/widgets', record?.version as number)
    expect(await outcomeOf(bench, receiver.deliveries)).toEqual({ sent: 0, due: [], counts: { enqueued: 1, finished: 1 }, codes: [] })
  })

  it('is one whose path now holds a repository of another id', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue({ repository: 'b'.repeat(32) })
    await bench.collections.hooks.put(
      'forge',
      `${'b'.repeat(32)}/${HOOK_ID}`,
      { schema: 1, url: 'https://hooks.acme.example/old', events: ['push'], secret: 'ci', createdAt: 0 },
      null
    )
    expect(await outcomeOf(bench, receiver.deliveries)).toEqual({ sent: 0, due: [], counts: { enqueued: 1, finished: 1 }, codes: [] })
  })

  it('is one whose repository is being deleted', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue()
    bench.state.closing = true
    expect(await outcomeOf(bench, receiver.deliveries)).toEqual({ sent: 0, due: [], counts: { enqueued: 1, finished: 1 }, codes: [] })
  })

  it('is one whose hook is gone', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue()
    const hook = await bench.collections.hooks.get('forge', `${REPOSITORY_ID}/${HOOK_ID}`)
    await bench.collections.hooks.delete('forge', `${REPOSITORY_ID}/${HOOK_ID}`, hook?.version as number)
    expect(await outcomeOf(bench, receiver.deliveries)).toEqual({ sent: 0, due: [], counts: { enqueued: 1, finished: 1 }, codes: [] })
  })

  it('is one whose secret the settings no longer name, reported as hook-secret-missing', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch, settings: { ...HOOK_SETTINGS, hookSecrets: [] }, held: {} })
    await bench.enqueue()
    expect(await outcomeOf(bench, receiver.deliveries)).toEqual({
      sent: 0,
      due: [],
      counts: { enqueued: 1, finished: 1 },
      codes: ['hook-secret-missing'],
    })
  })

  it('is one whose secret the environment does not hold, never signed under the previous value alone', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch, held: { FORGE_HOOK_CI: null, FORGE_HOOK_CI_BEFORE: PREVIOUS_SECRET } })
    await bench.enqueue()
    expect(await outcomeOf(bench, receiver.deliveries)).toEqual({
      sent: 0,
      due: [],
      counts: { enqueued: 1, finished: 1 },
      codes: ['hook-secret-missing'],
    })
  })

  it('is one whose URL is of an origin the settings no longer list, reported as hook-url-not-allowed', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch, settings: { ...HOOK_SETTINGS, outbound: ['https://elsewhere.example'] } })
    await bench.enqueue()
    expect(await outcomeOf(bench, receiver.deliveries)).toEqual({
      sent: 0,
      due: [],
      counts: { enqueued: 1, finished: 1 },
      codes: ['hook-url-not-allowed'],
    })
  })

  it('reports a skipped hook under its schedule and with nothing of the hook', async () => {
    const bench = await workerBench({ fetch: standInReceiver().fetch, settings: { ...HOOK_SETTINGS, hookSecrets: [] }, held: {} })
    await bench.enqueue()
    await bench.turn()
    expect(bench.events).toEqual([
      { type: 'failure', code: 'hook-secret-missing', name: 'Error', method: null, route: null, path: null, schedule: 'webhooks' },
    ])
  })

  it('is delivered all the same when another hook of the instance lost its secret', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({
      fetch: receiver.fetch,
      settings: {
        ...HOOK_SETTINGS,
        hookSecrets: [
          { name: 'gone', variable: 'FORGE_HOOK_GONE' },
          { name: 'ci', variable: 'FORGE_HOOK_CI' },
        ],
      },
      held: { FORGE_HOOK_GONE: null, FORGE_HOOK_CI: HOOK_SECRET },
    })
    await bench.enqueue()
    expect(await outcomeOf(bench, receiver.deliveries)).toEqual({ sent: 1, due: [], counts: { enqueued: 1, finished: 1 }, codes: [] })
  })
})
