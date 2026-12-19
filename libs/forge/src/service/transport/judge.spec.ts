import type { TransportForge } from '../__test-utils__/transport'
import { request } from 'node:http'
import { after, before } from 'node:test'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { OWNED } from '../__test-utils__/owner'
import { startTransport } from '../__test-utils__/transport'
import { profileIdOf } from '../registry/profiles'
import { isVersionTwo, protocolOf } from './judge'

/**
 * Builds Basic credentials as Git sends them.
 *
 * @param token - A token of the instance.
 * @returns The header.
 */
function basic(token: string): Readonly<Record<string, string>> {
  return { Authorization: `Basic ${Buffer.from(`x:${token}`).toString('base64')}` }
}

const PUSH_TYPE = { 'Content-Type': 'application/x-git-receive-pack-request' }
const UPLOAD_TYPE = { 'Content-Type': 'application/x-git-upload-pack-request' }

describe('the transport refusing before it spawns', () => {
  const temp = useTempDir({ scope: 'all' })
  let transport: TransportForge
  let readToken = ''
  let adminToken = ''
  let aliceCookie = ''
  let aliceToken = ''

  before(async () => {
    transport = await startTransport(temp.path, { settings: { ...OWNED, namespaces: ['acme', 'mirrors'] } })
    aliceCookie = await transport.person('alice')
    await transport.api('PUT', `/repositories/acme/public/collaborators/${profileIdOf('https://one.test', 'alice')}`, transport.owner, {
      access: 'read',
    })
    aliceToken = await transport.tokenFor(aliceCookie, 'read')
    readToken = await transport.tokenFor(transport.owner, 'read')
    adminToken = await transport.tokenFor(transport.owner, 'admin')
    await transport.api('PUT', '/repositories/mirrors/pulled', transport.owner, { visibility: 'public', defaultBranch: 'main' })
    await transport.forge.stores.metadata.get('forge', 'repositories', 'mirrors/pulled').then((document) =>
      transport.forge.stores.metadata.put(
        'forge',
        'repositories',
        'mirrors/pulled',
        {
          ...(document?.value as Record<string, unknown>),
          mirror: { direction: 'pull', url: 'https://github.com/a/b.git', credential: null },
        } as never,
        document?.version as number
      )
    )
    transport.calls()
  })

  after(async () => {
    await transport.forge.stop()
  })

  it.each([
    [
      'a browser by its Origin',
      'GET',
      '/acme/public/info/refs?service=git-upload-pack',
      { Origin: 'https://evil.example' },
      undefined,
      403,
    ],
    [
      'a browser by its Sec-Fetch headers',
      'GET',
      '/acme/public/info/refs?service=git-upload-pack',
      { 'Sec-Fetch-Mode': 'no-cors' },
      undefined,
      403,
    ],
    [
      'a token of another prefix',
      'GET',
      '/acme/public/info/refs?service=git-upload-pack',
      basic('other_0123456789abcdefghijklmnopqrstuv'),
      undefined,
      401,
    ],
    ['the dumb protocol', 'GET', '/acme/public/info/refs', {}, undefined, 403],
    ['a service nobody runs', 'GET', '/acme/public/info/refs?service=git-annex', {}, undefined, 403],
    ['HEAD of an advertisement', 'HEAD', '/acme/public/info/refs?service=git-upload-pack', {}, undefined, 405],
    ['nobody on a private repository', 'GET', '/acme/private/info/refs?service=git-upload-pack', {}, undefined, 401],
    ['nobody on a repository nobody made', 'GET', '/acme/none/info/refs?service=git-upload-pack', {}, undefined, 401],
    ['nobody under a namespace nobody listed', 'GET', '/other/x/info/refs?service=git-upload-pack', {}, undefined, 401],
    ['nobody on a malformed name', 'GET', '/acme/Upper/info/refs?service=git-upload-pack', {}, undefined, 401],
    ['nobody pushing to a public repository', 'GET', '/acme/public/info/refs?service=git-receive-pack', {}, undefined, 401],
    ['an upload of another media type', 'POST', '/acme/public/git-upload-pack', { 'Content-Type': 'text/plain' }, '0000', 415],
    ['an upload of another encoding', 'POST', '/acme/public/git-upload-pack', { ...UPLOAD_TYPE, 'Content-Encoding': 'br' }, '0000', 415],
    [
      'a protocol outside its grammar',
      'GET',
      '/acme/public/info/refs?service=git-upload-pack',
      { 'Git-Protocol': 'version=2;rm' },
      undefined,
      400,
    ],
  ])('refuses %s', async (_name, method, path, headers, body, status) => {
    const answer = await transport.forge.send(method, path, headers as Record<string, string>, body)
    expect({ status: answer.status, spawned: transport.calls().filter((call) => call.includes('pack')) }).toEqual({ status, spawned: [] })
  })

  it('refuses an upload declared over its cap before its body arrives', async () => {
    const status = await new Promise<number>((resolve, reject) => {
      const outgoing = request(
        `${transport.forge.origin}/acme/public/git-upload-pack`,
        { method: 'POST', headers: { ...UPLOAD_TYPE, 'Content-Length': '1048577' } },
        (incoming) => {
          incoming.resume()
          outgoing.destroy()
          resolve(incoming.statusCode as number)
        }
      )
      outgoing.on('error', reject)
      // why: the answer comes before the body is read and the connection then closes; a client still writing draws a reset, and on Windows a reset discards an answer the client has not read
      outgoing.write('x')
    })
    expect({ status, spawned: transport.calls().filter((call) => call.includes('pack')) }).toEqual({ status: 413, spawned: [] })
  })

  it('refuses a token that holds no Git scope as such, before any lookup', async () => {
    const answer = await transport.forge.send('GET', '/acme/public/info/refs?service=git-upload-pack', basic(adminToken))
    expect({ status: answer.status, body: answer.body, spawned: transport.calls().filter((call) => call.includes('pack')) }).toEqual({
      status: 403,
      body: 'This token has neither the git:read nor the git:write scope, so it cannot reach a repository.\n',
      spawned: [],
    })
  })

  it('answers an unknown repository, a private one and a malformed name byte for byte the same', async () => {
    const answers = await Promise.all(
      ['/acme/none', '/acme/private', '/other/x'].map((path) => transport.forge.send('GET', `${path}/info/refs?service=git-upload-pack`))
    )
    expect(answers.map((answer) => [answer.status, answer.body, answer.headers.get('www-authenticate')])).toEqual(
      Array.from({ length: 3 }, () => [401, 'Unauthorized', 'Basic realm="Spec Forge", charset="UTF-8"'])
    )
  })

  it('answers a caller who cannot read the 404 and one who cannot write 403', async () => {
    const hidden = await transport.forge.send('GET', '/acme/private/info/refs?service=git-upload-pack', basic(aliceToken))
    const readOnly = await transport.forge.send('GET', '/acme/public/info/refs?service=git-receive-pack', basic(aliceToken))
    const narrowed = await transport.forge.send('GET', '/acme/public/info/refs?service=git-receive-pack', basic(readToken))
    const cannotWrite = [
      403,
      'You may read this repository but not push to it: a push needs a token with the git:write scope, and write access for its owner.\n',
    ]
    expect({
      hidden: [hidden.status, hidden.body],
      readOnly: [readOnly.status, readOnly.body],
      narrowed: [narrowed.status, narrowed.body],
    }).toEqual({ hidden: [404, 'Not Found'], readOnly: cannotWrite, narrowed: cannotWrite })
  })

  it('refuses a write to a repository its mirror pulls', async () => {
    const answer = await transport.forge.send('GET', '/mirrors/pulled/info/refs?service=git-receive-pack', basic(transport.token))
    expect({ status: answer.status, body: answer.body, spawned: transport.calls().filter((call) => call.includes('pack')) }).toEqual({
      status: 403,
      body: 'This repository is a pull mirror and takes no pushes: push to the repository it mirrors.\n',
      spawned: [],
    })
  })

  it('logs the code of a refusal it explains', async () => {
    await transport.forge.send('GET', '/mirrors/pulled/info/refs?service=git-receive-pack', basic(transport.token))
    expect(transport.forge.written.some((line) => line.includes('route=git.info-refs') && line.includes('failure=mirror-read-only'))).toBe(
      true
    )
  })

  it("answers Git's probe of a lone flush without a child, a lock or a record", async () => {
    const answer = await transport.forge.send('POST', '/acme/public/git-receive-pack', { ...basic(transport.token), ...PUSH_TYPE }, '0000')
    const audit = (await transport.forge.stores.audit.read('forge')).data.filter((record) => record.action.startsWith('push'))
    expect({ status: answer.status, body: answer.body, spawned: transport.calls().filter((call) => call.includes('pack')), audit }).toEqual(
      { status: 200, body: '', spawned: [], audit: [] }
    )
  })

  it('feeds a four-byte body that is no probe to the pack check, which refuses it', async () => {
    const answer = await transport.forge.send('POST', '/acme/public/git-receive-pack', { ...basic(transport.token), ...PUSH_TYPE }, 'zzzz')
    expect({ status: answer.status, body: answer.body }).toEqual({ status: 200, body: '' })
  })

  it('answers a gzip body that is no gzip 400 malformed-gzip', async () => {
    const answer = await transport.forge.send(
      'POST',
      '/acme/public/git-upload-pack',
      { ...UPLOAD_TYPE, 'Content-Encoding': 'gzip' },
      'not gzip'
    )
    expect(answer.status).toBe(400)
  })

  it('takes a gzip body', async () => {
    const answer = await transport.forge.send(
      'POST',
      '/acme/public/git-upload-pack',
      { ...UPLOAD_TYPE, 'Content-Encoding': 'gzip' },
      gzipSync('0000').toString('latin1')
    )
    expect(answer.status).toBe(200)
  })
})

describe('the Git-Protocol header', () => {
  it.each([
    ['version=2', true],
    ['version=1:version=2', true],
    ['version=2:version=1', true],
    ['version=1', false],
    ['object-format=sha256', false],
    [null, false],
  ])('reads %s as version 2: %s', (protocol, two) => {
    expect(isVersionTwo(protocol)).toBe(two)
  })

  it('refuses a header over 256 characters', () => {
    expect(() => protocolOf({ headers: { 'git-protocol': `version=2:${'a'.repeat(250)}` } } as never)).toThrow('malformed-git-protocol')
  })

  it.each([
    ['version=2', 'version=2'],
    ['version=2:agent', 'version=2:agent'],
    ['version=', 'refused'],
    ['=2', 'refused'],
    ['a b', 'refused'],
  ])('reads %j as %s', (header, read) => {
    expect(
      (() => {
        try {
          return protocolOf({ headers: { 'git-protocol': header } } as never)
        } catch {
          return 'refused'
        }
      })()
    ).toBe(read)
  })

  it('reads no header as none', () => {
    expect(protocolOf({ headers: {} } as never)).toBeNull()
  })
})
