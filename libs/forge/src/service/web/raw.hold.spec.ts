import type { ClientRequest } from 'node:http'
import { request } from 'node:http'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { startPages } from '../__test-utils__/pages'
import { WAIT_MS } from '../__test-utils__/wait'

const HUGE = '/acme/public/raw/huge/big/huge.bin'

/**
 * Asks for a file and reads nothing of the answer, so the transfer stays in flight once the connection's buffers are full.
 *
 * @param origin - The instance's origin.
 * @param path - The file's address.
 * @returns The request.
 */
function hold(origin: string, path: string): ClientRequest {
  const outgoing = request(`${origin}${path}`, { method: 'GET' })
  outgoing.on('error', () => undefined)
  // why: a response nobody listens for is read and thrown away, while one that is listened for and not read stays where it is
  outgoing.on('response', (incoming) => incoming.on('error', () => undefined))
  outgoing.end()
  return outgoing
}

describe("a file's bytes while transfers are in flight", () => {
  const temp = useTempDir()

  it('refuses an anonymous address its third transfer at once', async () => {
    const pages = await startPages(temp.path, { huge: true }, { env: { FORGE_GIT_CHILDREN: '8' } })
    const held = [hold(pages.forge.origin, HUGE), hold(pages.forge.origin, HUGE)]
    await waitUntil(async () => JSON.parse((await pages.api('GET', '/status', pages.owner)).body).children.transport === 2, {
      timeout: WAIT_MS,
    })
    const third = await pages.forge.send('GET', HUGE)
    held.forEach((outgoing) => outgoing.destroy())
    await pages.idle()
    await pages.forge.stop()
    expect({ status: third.status, retry: third.headers.get('retry-after') }).toEqual({ status: 429, retry: '10' })
  })

  it('gives its slot back when the client of a transfer goes before it read the file', async () => {
    const pages = await startPages(temp.path, { huge: true })
    const held = hold(pages.forge.origin, HUGE)
    await waitUntil(async () => JSON.parse((await pages.api('GET', '/status', pages.owner)).body).children.transport === 1, {
      timeout: WAIT_MS,
    })
    held.destroy()
    await expect(pages.idle()).resolves.toBeUndefined()
  })
})
