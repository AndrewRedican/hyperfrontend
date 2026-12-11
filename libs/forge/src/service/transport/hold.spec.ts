import type { ClientRequest } from 'node:http'
import { request } from 'node:http'
import { storeLease } from '@hyperfrontend/server/store'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { OWNED } from '../__test-utils__/owner'
import { startForge } from '../__test-utils__/service'
import { memoryStores } from '../__test-utils__/stores'
import { startTransport } from '../__test-utils__/transport'
import { WAIT_MS } from '../__test-utils__/wait'

/**
 * Starts a request whose body is declared longer than what is sent, so it stays in flight until it is aborted.
 *
 * @param origin - The instance's origin.
 * @param path - The route's path.
 * @param headers - The request's headers, its length added.
 * @returns The request.
 */
function hold(origin: string, path: string, headers: Readonly<Record<string, string>>): ClientRequest {
  const outgoing = request(`${origin}${path}`, { method: 'POST', headers: { ...headers, 'Content-Length': '100000' } })
  outgoing.on('error', () => undefined)
  outgoing.write('0032want')
  return outgoing
}

/**
 * Builds Basic credentials as Git sends them.
 *
 * @param token - A token of the instance.
 * @returns The header.
 */
function basic(token: string): Readonly<Record<string, string>> {
  return { Authorization: `Basic ${Buffer.from(`x:${token}`).toString('base64')}` }
}

const UPLOAD = { 'Content-Type': 'application/x-git-upload-pack-request' }
const PUSH = { 'Content-Type': 'application/x-git-receive-pack-request' }

describe('the transport while transfers are in flight', () => {
  const temp = useTempDir()

  it('refuses an anonymous address its third transfer at once', async () => {
    const transport = await startTransport(temp.path, { env: { FORGE_GIT_CHILDREN: '8' } })
    const held = [
      hold(transport.forge.origin, '/acme/public/git-upload-pack', UPLOAD),
      hold(transport.forge.origin, '/acme/public/git-upload-pack', UPLOAD),
    ]
    await waitUntil(async () => JSON.parse((await transport.api('GET', '/status', transport.owner)).body).children.transport === 2, {
      timeout: WAIT_MS,
    })
    const third = await transport.forge.send('POST', '/acme/public/git-upload-pack', UPLOAD, '0000')
    held.forEach((outgoing) => outgoing.destroy())
    await transport.idle()
    await transport.forge.stop()
    expect({ status: third.status, retry: third.headers.get('retry-after') }).toEqual({ status: 429, retry: '10' })
  })

  it("gives up a transfer's wait for a slot when its client goes", async () => {
    const transport = await startTransport(temp.path, { env: { FORGE_GIT_CHILDREN: '2' } })
    const first = hold(transport.forge.origin, '/acme/public/git-upload-pack', UPLOAD)
    await waitUntil(async () => JSON.parse((await transport.api('GET', '/status', transport.owner)).body).children.transport === 1, {
      timeout: WAIT_MS,
    })
    const second = hold(transport.forge.origin, '/acme/public/git-upload-pack', UPLOAD)
    // why: a client that goes before its request has arrived leaves no wait to give up; an arrival is waiting by the loop's next turn, so a poll that counts it finds it waiting
    await waitUntil(() => transport.forge.arrivals('/acme/public/git-upload-pack') === 2, { timeout: WAIT_MS })
    second.destroy()
    await waitUntil(() => transport.forge.written.some((line) => line.includes('route=git.upload-pack') && line.includes('failure=busy')), {
      timeout: WAIT_MS,
    })
    first.destroy()
    await transport.idle()
    expect(await transport.forge.stop()).toBe(0)
  })

  it("gives up a push's wait for its repository's lock when its client goes", async () => {
    const transport = await startTransport(temp.path)
    const first = hold(transport.forge.origin, '/acme/public/git-receive-pack', { ...PUSH, ...basic(transport.token) })
    await waitUntil(async () => JSON.parse((await transport.api('GET', '/status', transport.owner)).body).children.transport === 1, {
      timeout: WAIT_MS,
    })
    const second = hold(transport.forge.origin, '/acme/public/git-receive-pack', { ...PUSH, ...basic(transport.token) })
    // why: a client that goes before its request has arrived leaves no wait to give up; an arrival is waiting by the loop's next turn, so a poll that counts it finds it waiting
    await waitUntil(() => transport.forge.arrivals('/acme/public/git-receive-pack') === 2, { timeout: WAIT_MS })
    second.destroy()
    await waitUntil(
      () => transport.forge.written.some((line) => line.includes('route=git.receive-pack') && line.includes('failure=repository-busy')),
      { timeout: WAIT_MS }
    )
    first.destroy()
    await transport.idle()
    expect(await transport.forge.stop()).toBe(0)
  })

  it('refuses a push while the lease is lost', async () => {
    const transport = await startTransport(temp.path)
    transport.forge.clock.now += 30001
    await storeLease(transport.forge.stores.keyValue, 'forge', { holder: 'other' }).acquire('instance', 60000)
    const answer = await transport.forge.send('GET', '/acme/public/info/refs?service=git-receive-pack', basic(transport.token))
    await transport.forge.stop()
    expect(answer.status).toBe(503)
  })

  it('refuses a push when the volume is short of space', async () => {
    const stores = memoryStores(() => 1765238400000)
    const transport = await startTransport(temp.path, { stores })
    await transport.forge.stop()
    const full = await startForge({
      dataDir: temp.resolve('data'),
      stores,
      settings: OWNED,
      env: { FORGE_MIN_FREE_BYTES: '1099511627776' },
    })
    const answer = await waitUntil(
      async () => {
        const sent = await full.send('GET', '/acme/public/info/refs?service=git-receive-pack', basic(transport.token))
        return sent.status === 503 ? undefined : sent
      },
      { timeout: WAIT_MS }
    )
    await full.stop()
    expect(answer.status).toBe(507)
  })
})
