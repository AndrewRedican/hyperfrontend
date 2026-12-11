import type { TransportForge } from '../__test-utils__/transport'
import { randomBytes } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { startTransport } from '../__test-utils__/transport'
import { WAIT_MS } from '../__test-utils__/wait'

const BOUND = 1048576

/**
 * Reads the id of the public repository.
 *
 * @param transport - The instance.
 * @returns Its id.
 */
async function publicId(transport: TransportForge): Promise<string> {
  return ((await transport.forge.stores.metadata.get('forge', 'repositories', 'acme/public'))?.value as { id: string }).id
}

describe('a push through the transport', () => {
  const temp = useTempDir()

  /**
   * Starts an instance whose objects are bounded at 1 MiB.
   *
   * @param env - Variables beside the bound.
   * @returns The instance.
   */
  const start = (env: Readonly<Record<string, string>> = {}): Promise<TransportForge> =>
    startTransport(temp.path, { env: { FORGE_MAX_OBJECT_BYTES: `${BOUND}`, ...env } })

  it('refuses a file a byte over the bound with what Git prints for a refused unpack, and keeps nothing', async () => {
    const transport = await start()
    const { client, work } = transport
    client.commit(work, { 'big.bin': randomBytes(BOUND + 1) }, 'too big')
    const pushed = await client.run(['push', transport.url('public'), 'main'], transport.token, work)
    const id = await publicId(transport)
    const refs = await client.run(['ls-remote', transport.url('public')])
    const audit = (await transport.forge.stores.audit.read('forge')).data.map((record) => [record.action, record.detail])
    await transport.idle()
    const objects = temp.resolve('data', 'repositories', `${id}.git`, 'objects')
    const names = readdirSync(objects)
    const kept = [...names.filter((name) => /^[0-9a-f]{2}$/.test(name)), ...readdirSync(join(objects, 'pack'))]
    // why: Git removes its quarantine when a signal it catches ends it; a tree kill on Windows gives it no chance, and removing what that leaves is maintenance's work
    const incoming = process.platform === 'win32' ? [] : names.filter((name) => name.startsWith('tmp_objdir'))
    await transport.forge.stop()
    expect({ code: pushed.code, stderr: pushed.stderr, refs: refs.stdout, kept, incoming, audit: audit[0] }).toEqual({
      code: 1,
      stderr: expect.stringContaining('remote unpack failed: object too large'),
      refs: '',
      kept: [],
      incoming: [],
      audit: ['push.refused', expect.objectContaining({ reason: 'object-too-large', size: BOUND + 1, part: 'object', limit: BOUND })],
    })
  })

  it('names the object and the bound in what the client prints', async () => {
    const transport = await start()
    transport.client.commit(transport.work, { 'big.bin': randomBytes(BOUND + 1) }, 'too big')
    const pushed = await transport.client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    await transport.idle()
    await transport.forge.stop()
    expect([
      pushed.stderr.includes(`bytes; this instance takes objects of at most ${BOUND} bytes`),
      pushed.stderr.includes('[remote rejected] main -> main (unpacker error)'),
    ]).toEqual([true, true])
  })

  it('takes a file of exactly the bound, and records the push', async () => {
    const transport = await start()
    transport.client.commit(transport.work, { 'exact.bin': randomBytes(BOUND) }, 'exact')
    const pushed = await transport.client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    const id = await publicId(transport)
    const recorded = await waitUntil(
      async () => {
        const refs = (await transport.forge.stores.metadata.get('forge', 'refs', id))?.value as { refs: Record<string, string> }
        return Object.keys(refs.refs).length > 0 ? Object.keys(refs.refs) : undefined
      },
      { timeout: WAIT_MS }
    )
    await transport.idle()
    await transport.forge.stop()
    expect({ code: pushed.code, recorded }).toEqual({ code: 0, recorded: ['refs/heads/main'] })
  })

  // why: four pushes, a clone and three commits each start several children on both sides of the transport, and a Windows runner starts a child several times slower, so the bound is the work's own, not the default
  it('takes a push from a shallow clone under the bound and refuses one over it with the report', async () => {
    const transport = await start()
    const { client } = transport
    await client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    client.commit(transport.work, { 'second.txt': 'second\n' }, 'second')
    await client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    const shallow = temp.resolve('shallow')
    await client.run(['clone', '--quiet', '--depth', '1', transport.url('public'), shallow], transport.token, temp.path)
    client.commit(shallow, { 'third.txt': 'third\n' }, 'third')
    const small = await client.run(['push', transport.url('public'), 'main'], transport.token, shallow)
    client.commit(shallow, { 'big.bin': randomBytes(BOUND + 1) }, 'big')
    const big = await client.run(['push', transport.url('public'), 'main'], transport.token, shallow)
    await transport.idle()
    await transport.forge.stop()
    expect({ small: small.code, big: [big.code, big.stderr.includes('object too large')] }).toEqual({ small: 0, big: [1, true] })
  }, 120_000)

  it("leaves no refusal of Git's probe in the audit for a push over 1 MiB", async () => {
    const transport = await start({ FORGE_MAX_OBJECT_BYTES: '4194304' })
    transport.client.commit(transport.work, { 'large.bin': randomBytes(3000000) }, 'large')
    const pushed = await transport.client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    const actions = (await transport.forge.stores.audit.read('forge')).data.map((record) => record.action)
    await transport.idle()
    await transport.forge.stop()
    expect({ code: pushed.code, refused: actions.filter((action) => action === 'push.refused') }).toEqual({ code: 0, refused: [] })
  })

  it('names a pusher whose profile is gone by profile alone, and reports a record that failed', async () => {
    const transport = await start()
    const id = await publicId(transport)
    const profiles = await transport.forge.stores.metadata.list('forge', 'profiles')
    for (const profile of profiles.data) await transport.forge.stores.metadata.delete('forge', 'profiles', profile.id, profile.version)
    const refs = await transport.forge.stores.metadata.get('forge', 'refs', id)
    await transport.forge.stores.metadata.delete('forge', 'refs', id, refs?.version as number)
    await transport.forge.stores.metadata.put('forge', 'refs', id, { schema: 2 }, null)
    const pushed = await transport.client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    await waitUntil(() => transport.forge.written.some((line) => line.includes('code=push-record-failed')), { timeout: WAIT_MS })
    await transport.idle()
    await transport.forge.stop()
    expect(pushed.code).toBe(0)
  })

  it('adds a pack and no loose object for a push of one object', async () => {
    const transport = await start()
    await transport.client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    const objects = readdirSync(temp.resolve('data', 'repositories', `${await publicId(transport)}.git`, 'objects'))
    await transport.idle()
    await transport.forge.stop()
    expect(objects.filter((name) => /^[0-9a-f]{2}$/.test(name))).toEqual([])
  })

  it('answers a clone past the address limit 429 and lets it through a minute later', async () => {
    const transport = await start({ FORGE_REQUESTS_PER_MINUTE: '10' })
    for (let index = 0; index < 10; index++) await transport.forge.send('GET', '/acme/public/info/refs?service=git-upload-pack')
    const refused = await transport.client.run(['clone', '--quiet', transport.url('public'), temp.resolve('one')])
    transport.forge.clock.now += 60000
    const admitted = await transport.client.run(['clone', '--quiet', transport.url('public'), temp.resolve('two')])
    await transport.forge.stop()
    expect({ refused: [refused.code !== 0, refused.stderr.includes('429')], admitted: admitted.code }).toEqual({
      refused: [true, true],
      admitted: 0,
    })
  })

  it('refuses an anonymous clone past the repository budget and serves one with a token', async () => {
    const transport = await start({ FORGE_REPOSITORY_ANONYMOUS_BYTES_PER_HOUR: '1048576', FORGE_MAX_OBJECT_BYTES: '4194304' })
    transport.client.commit(transport.work, { 'large.bin': randomBytes(2000000) }, 'large')
    await transport.client.run(['push', transport.url('public'), 'main'], transport.token, transport.work)
    const first = await transport.client.run(['clone', '--quiet', transport.url('public'), temp.resolve('one')])
    const second = await transport.client.run(['clone', '--quiet', transport.url('public'), temp.resolve('two')])
    const owner = await transport.client.run(['clone', '--quiet', transport.url('public'), temp.resolve('three')], transport.token)
    await transport.idle()
    await transport.forge.stop()
    expect({ first: first.code, second: [second.code !== 0, second.stderr.includes('503')], owner: owner.code }).toEqual({
      first: 0,
      second: [true, true],
      owner: 0,
    })
  })
})
