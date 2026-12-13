import type { ReceivedDelivery } from '../__test-utils__/receiver'
import { memoryJobQueue } from '@hyperfrontend/server/store'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { checkPushEvent, verifyPushSignature } from '../../forge/push-event'
import {
  eventOf,
  HOOK_ID,
  HOOK_SECRET,
  HOOK_SETTINGS,
  HOOK_URL,
  PREVIOUS_SECRET,
  REPOSITORY_ID,
  workerBench,
} from '../__test-utils__/deliveries'
import { loopbackReceiver, standInReceiver, unanswered } from '../__test-utils__/receiver'
import { WAIT_MS } from '../__test-utils__/wait'
import { HOOK_JOBS_A_TURN, HOOK_LEASE_MS, hookRetryPolicy, HOOK_TIMEOUT_MS } from './worker'

const BASE_MS = 30000
const POLICY = { retry: hookRetryPolicy(BASE_MS) }
const ROTATING = { FORGE_HOOK_CI: HOOK_SECRET, FORGE_HOOK_CI_BEFORE: PREVIOUS_SECRET }

/**
 * Reads the signature header of a delivery.
 *
 * @param delivery - A delivery a receiver took in.
 * @returns The value of `X-Forge-Signature-256`.
 */
function signatureOf(delivery: ReceivedDelivery | undefined): string | undefined {
  return delivery?.headers['x-forge-signature-256']
}

describe('the policy of a webhook job', () => {
  it('is eight attempts, doubling from the base to an hour, a fifth of each wait left to chance', () => {
    expect(hookRetryPolicy(BASE_MS)).toEqual({ attempts: 8, baseMs: BASE_MS, factor: 2, capMs: 3600000, jitter: 0.2 })
  })
})

describe('a webhook delivery', () => {
  it('is a schedule named webhooks, every second, of turns of at most twenty', async () => {
    const { schedule } = await workerBench({ fetch: standInReceiver().fetch })
    expect({ name: schedule.name, everyMs: schedule.everyMs, maxTurnMs: schedule.maxTurnMs }).toEqual({
      name: 'webhooks',
      everyMs: 1000,
      maxTurnMs: 20000,
    })
  })

  it("is posted to the hook's URL with the published headers, its body unchanged and its redirects not followed", async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch })
    const written = await bench.enqueue()
    await bench.turn()
    expect(receiver.deliveries).toEqual([
      {
        url: HOOK_URL,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'forge-webhooks/1',
          'x-forge-event': 'push',
          'x-forge-delivery': written.delivery,
          'x-forge-signature-256': expect.stringMatching(/^sha256=[0-9a-f]{64}$/),
        },
        body: written.body,
        redirect: 'manual',
        signal: expect.any(AbortSignal),
      },
    ])
  })

  it('names a tag event in its header as its body does', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue({ event: 'tag', ref: 'refs/tags/v1.0.0' })
    await bench.turn()
    expect({
      header: receiver.deliveries[0]?.headers['x-forge-event'],
      body: eventOf(receiver.deliveries[0]?.body as string)['event'],
    }).toEqual({
      header: 'tag',
      body: 'tag',
    })
  })

  it('carries an event the reader of a receiver accepts', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue()
    await bench.turn()
    expect(checkPushEvent(eventOf(receiver.deliveries[0]?.body as string))).not.toBeNull()
  })

  it("is signed with one value, which the reader of a receiver accepts under the hook's secret", async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue()
    await bench.turn()
    expect(verifyPushSignature(receiver.deliveries[0]?.body as string, signatureOf(receiver.deliveries[0]), HOOK_SECRET)).toBe(true)
  })

  it('is signed with one value which the reader refuses under any other secret', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue()
    await bench.turn()
    expect(verifyPushSignature(receiver.deliveries[0]?.body as string, signatureOf(receiver.deliveries[0]), PREVIOUS_SECRET)).toBe(false)
  })

  it('is signed with two values while the secret has a previous value, the one in use first', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch, held: ROTATING })
    await bench.enqueue()
    await bench.turn()
    expect(signatureOf(receiver.deliveries[0])).toMatch(/^sha256=[0-9a-f]{64}, sha256=[0-9a-f]{64}$/)
  })

  it.each([
    ['the secret in use', HOOK_SECRET],
    ['the previous secret', PREVIOUS_SECRET],
  ])('is accepted by the reader of a receiver that holds %s, while a rotation lasts', async (_name, secret) => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch, held: ROTATING })
    await bench.enqueue()
    await bench.turn()
    expect(verifyPushSignature(receiver.deliveries[0]?.body as string, signatureOf(receiver.deliveries[0]), secret)).toBe(true)
  })

  it('is signed with one value when the settings name no previous variable', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({
      fetch: receiver.fetch,
      settings: { ...HOOK_SETTINGS, hookSecrets: [{ name: 'ci', variable: 'FORGE_HOOK_CI' }] },
      held: { FORGE_HOOK_CI: HOOK_SECRET },
    })
    await bench.enqueue()
    await bench.turn()
    expect(signatureOf(receiver.deliveries[0])).toMatch(/^sha256=[0-9a-f]{64}$/)
  })

  it.each([
    ['200 with a body', () => new Response('accepted', { status: 200 })],
    ['204 with none', () => new Response(null, { status: 204 })],
    ['299', () => new Response(null, { status: 299 })],
  ])('is completed by an answer of %s', async (_name, answer) => {
    const receiver = standInReceiver(answer)
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue({}, POLICY)
    await bench.turn()
    bench.clock.now += 3600000
    expect({ due: await bench.due(), counts: bench.jobs.counts()['forge-webhooks'] }).toEqual({
      due: [],
      counts: { enqueued: 1, finished: 1 },
    })
  })

  it.each([
    ['500', () => new Response('the receiver failed', { status: 500 })],
    ['404', () => new Response(null, { status: 404 })],
    ['a redirect', () => new Response(null, { status: 302, headers: { Location: 'https://elsewhere.example/' } })],
    ['a failure of the network', () => Promise.reject(new TypeError('fetch failed'))],
  ])('is tried again after its backoff when it meets %s, with the same body', async (_name, answer) => {
    const receiver = standInReceiver(answer)
    const bench = await workerBench({ fetch: receiver.fetch })
    const written = await bench.enqueue({}, POLICY)
    await bench.turn()
    // why: a fifth of the base is left to chance, so nothing is due before four fifths of it and everything is once it has passed
    bench.clock.now += BASE_MS * 0.8 - 1
    const early = await bench.due()
    bench.clock.now += BASE_MS * 0.2 + 1
    expect({ early, later: await bench.due() }).toEqual({
      early: [],
      later: [expect.objectContaining({ attempt: 2, maxAttempts: 8, payload: expect.objectContaining({ body: written.body }) })],
    })
  })

  it('is given up as failed when the receiver has not answered within the bound of one attempt', async () => {
    const receiver = standInReceiver(unanswered)
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue({}, POLICY)
    const turning = bench.turn()
    await receiver.arrival(1)
    const waited = bench.timers.map((timer) => timer.ms)
    bench.timers[0]?.fire()
    await turning
    bench.clock.now += BASE_MS
    expect({ waited, later: await bench.due() }).toEqual({ waited: [HOOK_TIMEOUT_MS], later: [expect.objectContaining({ attempt: 2 })] })
  })

  it('clears the timer of an attempt once the receiver has answered', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue()
    await bench.turn()
    expect(bench.timers.map((timer) => timer.cleared)).toEqual([true])
  })

  it('is sent eight times in all, each time the same body under the same delivery id, and then given up', async () => {
    const receiver = standInReceiver(() => new Response(null, { status: 503 }))
    const bench = await workerBench({ fetch: receiver.fetch })
    const written = await bench.enqueue({}, POLICY)
    for (let attempt = 0; attempt < 9; attempt++) {
      await bench.turn()
      bench.clock.now += 3600000
    }
    expect(receiver.deliveries.map((delivery) => [delivery.headers['x-forge-delivery'], delivery.body])).toEqual(
      Array.from({ length: 8 }, () => [written.delivery, written.body])
    )
  })

  it('is audited as dead and reported once its last attempt has failed', async () => {
    const receiver = standInReceiver(() => new Response(null, { status: 500 }))
    const bench = await workerBench({ fetch: receiver.fetch })
    const written = await bench.enqueue({}, { retry: { attempts: 1 } })
    await bench.turn()
    const records = (await bench.audit.read('forge')).data.map((entry) => [entry.action, entry.actor, entry.target, entry.detail])
    expect({ records, codes: bench.codes(), counts: bench.jobs.counts()['forge-webhooks'] }).toEqual({
      records: [['hook.dead', null, REPOSITORY_ID, { hook: HOOK_ID, delivery: written.delivery }]],
      codes: ['hook-dead'],
      counts: { enqueued: 1, finished: 1 },
    })
  })

  it('reports a dead delivery under its schedule', async () => {
    const receiver = standInReceiver(() => new Response(null, { status: 500 }))
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue({}, { retry: { attempts: 1 } })
    await bench.turn()
    expect(bench.events).toEqual([
      { type: 'failure', code: 'hook-dead', name: 'Error', method: null, route: null, path: null, schedule: 'webhooks' },
    ])
  })

  it('puts nothing of the secret, the URL or the body in what it reports and records', async () => {
    const receiver = standInReceiver(() => new Response(null, { status: 500 }))
    const bench = await workerBench({ fetch: receiver.fetch, held: ROTATING })
    await bench.enqueue({}, { retry: { attempts: 1 } })
    await bench.turn()
    const kept = JSON.stringify([bench.events, (await bench.audit.read('forge')).data])
    expect(
      [HOOK_SECRET, PREVIOUS_SECRET, HOOK_URL, 'hooks.acme.example', 'refs/heads/main', 'sha256='].filter((text) => kept.includes(text))
    ).toEqual([])
  })

  it('goes through the global fetch when the options give none, as a receiver on the loopback interface sees it', async () => {
    const receiver = await loopbackReceiver()
    const bench = await workerBench({
      url: `${receiver.origin}/hook?source=spec`,
      settings: { ...HOOK_SETTINGS, outbound: [receiver.origin] },
    })
    const written = await bench.enqueue()
    await bench.turn()
    await receiver.close()
    expect(receiver.deliveries).toEqual([
      expect.objectContaining({
        url: '/hook?source=spec',
        method: 'POST',
        body: written.body,
        headers: expect.objectContaining({
          'content-type': 'application/json',
          'user-agent': 'forge-webhooks/1',
          'x-forge-event': 'push',
          'x-forge-delivery': written.delivery,
          'x-forge-signature-256': expect.stringMatching(/^sha256=[0-9a-f]{64}$/),
        }),
      }),
    ])
  })

  it('reaches a receiver on the loopback interface with a signature its reader accepts over the bytes that arrived', async () => {
    const receiver = await loopbackReceiver()
    const bench = await workerBench({ url: `${receiver.origin}/hook`, settings: { ...HOOK_SETTINGS, outbound: [receiver.origin] } })
    await bench.enqueue()
    await bench.turn()
    await receiver.close()
    expect(verifyPushSignature(receiver.deliveries[0]?.body as string, signatureOf(receiver.deliveries[0]), HOOK_SECRET)).toBe(true)
  })

  it('never follows a redirect a real receiver answers, and tries the delivery again', async () => {
    const elsewhere = await loopbackReceiver()
    const receiver = await loopbackReceiver(() => ({ status: 307, headers: { Location: `${elsewhere.origin}/taken` } }))
    const bench = await workerBench({ url: `${receiver.origin}/hook`, settings: { ...HOOK_SETTINGS, outbound: [receiver.origin] } })
    await bench.enqueue({}, POLICY)
    await bench.turn()
    await receiver.close()
    await elsewhere.close()
    bench.clock.now += BASE_MS
    expect({ asked: receiver.deliveries.length, followed: elsewhere.deliveries.length, later: await bench.due() }).toEqual({
      asked: 1,
      followed: 0,
      later: [expect.objectContaining({ attempt: 2 })],
    })
  })
})

describe('a turn of the webhook worker', () => {
  it('leases the due jobs of its own queue, four at most, for thirty seconds', async () => {
    const queue = memoryJobQueue()
    const asked: unknown[] = []
    const bench = await workerBench({
      fetch: standInReceiver().fetch,
      queue: { ...queue, lease: (name, options) => (asked.push([name, options]), queue.lease(name, options)) },
    })
    await bench.turn()
    expect(asked).toEqual([['forge-webhooks', { leaseMs: HOOK_LEASE_MS, limit: HOOK_JOBS_A_TURN }]])
  })

  it('sends the deliveries of a turn at once, and no more than four of them', async () => {
    const receiver = standInReceiver(unanswered)
    const bench = await workerBench({ fetch: receiver.fetch })
    for (let index = 0; index < HOOK_JOBS_A_TURN + 1; index++) await bench.enqueue()
    const stop = new AbortController()
    const turning = bench.turn(stop.signal)
    await receiver.arrival(HOOK_JOBS_A_TURN)
    stop.abort()
    await turning
    expect(receiver.deliveries.length).toBe(HOOK_JOBS_A_TURN)
  })

  it('completes the other deliveries of a turn while one receiver hangs', async () => {
    const receiver = standInReceiver((delivery, index) => (index === 0 ? unanswered(delivery) : new Response(null, { status: 204 })))
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue()
    await bench.enqueue()
    const turning = bench.turn()
    const meanwhile = await waitUntil(() => bench.jobs.counts()['forge-webhooks']?.finished === 1, { timeout: WAIT_MS })
    bench.timers.forEach((timer) => timer.fire())
    await turning
    expect(meanwhile).toBe(true)
  })

  it('leaves a delivery to its lease when the turn is told to stop, spending no backoff on it', async () => {
    const receiver = standInReceiver(unanswered)
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue({}, { retry: hookRetryPolicy(1000) })
    const stop = new AbortController()
    const turning = bench.turn(stop.signal)
    await receiver.arrival(1)
    stop.abort()
    await turning
    bench.clock.now += HOOK_LEASE_MS - 1
    const held = await bench.due()
    bench.clock.now += 1
    expect({ held, handedOn: await bench.due(), codes: bench.codes() }).toEqual({
      held: [],
      handedOn: [expect.objectContaining({ attempt: 2 })],
      codes: [],
    })
  })

  it('completes a delivery whose answer came as the turn was told to stop', async () => {
    const stop = new AbortController()
    const receiver = standInReceiver(() => (stop.abort(), new Response(null, { status: 204 })))
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue()
    await bench.turn(stop.signal)
    expect(bench.jobs.counts()['forge-webhooks']).toEqual({ enqueued: 1, finished: 1 })
  })

  it('does nothing while the instance does not hold its lease', async () => {
    const receiver = standInReceiver()
    const bench = await workerBench({ fetch: receiver.fetch })
    await bench.enqueue()
    bench.state.held = false
    await bench.turn()
    expect({ sent: receiver.deliveries.length, due: await bench.due() }).toEqual({
      sent: 0,
      due: [expect.objectContaining({ attempt: 1 })],
    })
  })

  it('does not count a delivery finished when its lease had run out before the answer came', async () => {
    const taken: unknown[] = []
    const bench = await workerBench({
      fetch: standInReceiver(async () => {
        bench.clock.now += HOOK_LEASE_MS + 1
        taken.push(...(await bench.due()))
        return new Response(null, { status: 204 })
      }).fetch,
    })
    await bench.enqueue()
    await bench.turn()
    expect({ taken: taken.length, counts: bench.jobs.counts()['forge-webhooks'] }).toEqual({
      taken: 1,
      counts: { enqueued: 1, finished: 0 },
    })
  })

  it('fails when the store does, once every delivery of the turn has settled', async () => {
    const receiver = standInReceiver()
    const queue = memoryJobQueue()
    let completions = 0
    const bench = await workerBench({
      fetch: receiver.fetch,
      queue: {
        ...queue,
        complete: (job) => ((completions += 1) === 1 ? Promise.reject(new Error('store-unavailable')) : queue.complete(job)),
      },
    })
    await bench.enqueue()
    await bench.enqueue()
    const failure = await bench.turn().catch((error: Error) => error.message)
    expect({ failure, sent: receiver.deliveries.length, counts: bench.jobs.counts()['forge-webhooks'] }).toEqual({
      failure: 'store-unavailable',
      sent: 2,
      counts: { enqueued: 2, finished: 1 },
    })
  })

  it('delivers only the jobs of its own tenant when two instances share one store', async () => {
    const first = standInReceiver()
    const second = standInReceiver()
    const one = await workerBench({ fetch: first.fetch })
    const other = await workerBench({ fetch: second.fetch, tenant: 'other', queue: one.queue })
    const own = await one.enqueue()
    const theirs = await other.enqueue()
    await one.turn()
    const afterFirst = [first.deliveries.length, second.deliveries.length]
    await other.turn()
    expect({
      afterFirst,
      first: first.deliveries.map((delivery) => delivery.body),
      second: second.deliveries.map((delivery) => delivery.body),
    }).toEqual({
      afterFirst: [1, 0],
      first: [own.body],
      second: [theirs.body],
    })
  })
})
