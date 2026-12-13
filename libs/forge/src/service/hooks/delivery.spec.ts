import type { ReceivedDelivery } from '../__test-utils__/receiver'
import type { SpecForgeSetup } from '../__test-utils__/service'
import type { TransportForge } from '../__test-utils__/transport'
import type { ForgeStores } from '../runtime'
import type { ForgeSettings } from '../settings'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { checkPushEvent, verifyPushSignature } from '../../forge/push-event'
import { eventOf } from '../__test-utils__/deliveries'
import { OWNED } from '../__test-utils__/owner'
import { loopbackReceiver, standInReceiver } from '../__test-utils__/receiver'
import { memoryStores } from '../__test-utils__/stores'
import { startTransport } from '../__test-utils__/transport'

const SECRET = 'the-secret-in-use-16'
const BEFORE = 'the-secret-before-16'
const HOOKED: ForgeSettings = {
  ...OWNED,
  outbound: ['https://hooks.acme.example'],
  hookSecrets: [{ name: 'ci', variable: 'FORGE_HOOK_CI', previous: 'FORGE_HOOK_CI_BEFORE' }],
}
const URL = 'https://hooks.acme.example/forge'
const HOOKS = '/repositories/acme/public/hooks'

/** Stores that tell when the worker has given a job back and when it has ended one. */
interface WatchedStores {
  /** The stores. */
  readonly stores: ForgeStores
  /** The clock they read. */
  readonly clock: { now: number }
  /** Settles once a job was given back to be tried again. */
  readonly retried: Promise<void>
  /** Settles once a job was completed. */
  readonly completed: Promise<void>
}

/**
 * Builds memory stores on a hand clock whose job queue tells when a job was given back and when one was completed, so that a spec waits on
 * the worker's own step and never on a time.
 *
 * @returns The stores, their clock and the two waits.
 */
function watchedStores(): WatchedStores {
  const clock = { now: 1765238400000 }
  const stores = memoryStores(() => clock.now)
  let retried: () => void = () => undefined
  let completed: () => void = () => undefined
  return {
    clock,
    retried: new Promise<void>((resolve) => {
      retried = resolve
    }),
    completed: new Promise<void>((resolve) => {
      completed = resolve
    }),
    stores: {
      ...stores,
      jobs: {
        ...stores.jobs,
        retry: async (job) => {
          const outcome = await stores.jobs.retry(job)
          retried()
          return outcome
        },
        complete: async (job) => {
          const held = await stores.jobs.complete(job)
          completed()
          return held
        },
      },
    },
  }
}

/**
 * Reads the signature header of a delivery.
 *
 * @param delivery - A delivery a receiver took in.
 * @returns The value of `X-Forge-Signature-256`.
 */
function signatureOf(delivery: ReceivedDelivery): string {
  return delivery.headers['x-forge-signature-256'] as string
}

describe('a push to a repository with a hook', () => {
  const temp = useTempDir()

  /**
   * Starts an instance with a hook secret in its settings and environment, and makes a hook on `acme/public`.
   *
   * @param setup - What differs: the HTTP function of the options among it.
   * @param hook - What differs of the hook.
   * @returns The instance.
   */
  const start = async (setup: Partial<SpecForgeSetup>, hook: Readonly<Record<string, unknown>> = {}): Promise<TransportForge> => {
    const transport = await startTransport(temp.path, { settings: HOOKED, ...setup, env: { FORGE_HOOK_CI: SECRET, ...setup.env } })
    await transport.api('POST', HOOKS, transport.owner, { url: URL, events: ['push', 'tag'], secret: 'ci', ...hook })
    return transport
  }

  /**
   * Ends an instance once none of its Git children is left.
   *
   * @param transport - The instance.
   */
  const end = async (transport: TransportForge): Promise<void> => {
    await transport.idle()
    await transport.forge.stop()
  }

  it('is delivered through the HTTP function of the options, as an event the reader of a receiver accepts', async () => {
    const receiver = standInReceiver()
    const transport = await start({ options: { fetch: receiver.fetch } })
    await transport.client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    const delivery = await receiver.arrival(1)
    await end(transport)
    expect({ url: delivery.url, event: checkPushEvent(eventOf(delivery.body)) }).toEqual({
      url: URL,
      event: expect.objectContaining({
        event: 'push',
        delivery: delivery.headers['x-forge-delivery'],
        ref: 'refs/heads/main',
        repository: expect.objectContaining({ path: 'acme/public' }),
      }),
    })
  })

  it("is signed with one value, which the reader accepts under the hook's secret", async () => {
    const receiver = standInReceiver()
    const transport = await start({ options: { fetch: receiver.fetch } })
    await transport.client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    const delivery = await receiver.arrival(1)
    await end(transport)
    expect({
      values: signatureOf(delivery).split(', ').length,
      accepted: verifyPushSignature(delivery.body, signatureOf(delivery), SECRET),
    }).toEqual({ values: 1, accepted: true })
  })

  it('is signed with two values while the environment holds the previous secret, and the reader accepts it under either', async () => {
    const receiver = standInReceiver()
    const transport = await start({ options: { fetch: receiver.fetch }, env: { FORGE_HOOK_CI_BEFORE: BEFORE } })
    await transport.client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    const delivery = await receiver.arrival(1)
    await end(transport)
    expect({
      values: signatureOf(delivery).split(', ').length,
      inUse: verifyPushSignature(delivery.body, signatureOf(delivery), SECRET),
      before: verifyPushSignature(delivery.body, signatureOf(delivery), BEFORE),
    }).toEqual({ values: 2, inUse: true, before: true })
  })

  it('reaches a hook of tags alone only when a tag is pushed, as a tag event', async () => {
    const receiver = standInReceiver()
    const transport = await start({ options: { fetch: receiver.fetch } }, { events: ['tag'] })
    await transport.client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    transport.client.local(['tag', 'v1.0.0'], transport.work)
    await transport.client.run(['push', transport.url('public'), 'v1.0.0'], transport.token, transport.work)
    const delivery = await receiver.arrival(1)
    await end(transport)
    expect([delivery.headers['x-forge-event'], eventOf(delivery.body)['ref']]).toEqual(['tag', 'refs/tags/v1.0.0'])
  })

  it('is delivered again after its wait when the receiver refused it, the body and the delivery id unchanged', async () => {
    const receiver = standInReceiver((_delivery, index) => new Response(null, { status: index === 0 ? 500 : 204 }))
    const watched = watchedStores()
    const transport = await start({
      options: { fetch: receiver.fetch },
      stores: watched.stores,
      clock: watched.clock,
      env: { FORGE_HOOK_RETRY_BASE: '1s' },
    })
    await transport.client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    const first = await receiver.arrival(1)
    await watched.retried
    // how: the wait after a first failure is the base and at most a fifth more, so twice the base is past it
    watched.clock.now += 2000
    const second = await receiver.arrival(2)
    await end(transport)
    expect([second.body, second.headers['x-forge-delivery']]).toEqual([first.body, first.headers['x-forge-delivery']])
  })

  it('counts a delivered event as a finished job in the status', async () => {
    const receiver = standInReceiver()
    const watched = watchedStores()
    const transport = await start({ options: { fetch: receiver.fetch }, stores: watched.stores, clock: watched.clock })
    await transport.client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    await watched.completed
    const status = eventOf((await transport.api('GET', '/status', transport.owner)).body)
    await end(transport)
    expect((status['jobs'] as Record<string, unknown>)['forge-webhooks']).toEqual({ enqueued: 1, finished: 1 })
  })

  it("is sent by the platform's own HTTP function when the options hand none in", async () => {
    const receiver = await loopbackReceiver()
    const transport = await start({ settings: { ...HOOKED, outbound: [receiver.origin] } }, { url: `${receiver.origin}/forge` })
    await transport.client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    const delivery = await receiver.arrival(1)
    await end(transport)
    await receiver.close()
    expect({
      agent: delivery.headers['user-agent'],
      path: delivery.url,
      accepted: verifyPushSignature(delivery.body, signatureOf(delivery), SECRET),
    }).toEqual({ agent: 'forge-webhooks/1', path: '/forge', accepted: true })
  })
})
