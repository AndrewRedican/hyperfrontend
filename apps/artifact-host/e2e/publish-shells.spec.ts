/**
 * The script of the main run's `artifact-host` job, run as the job runs it against a stand-in for the host that answers what the suite
 * tells it to: an upload sent again under a new token, a refusal, a tarball read back with other bytes, and a job that may ask no token.
 *
 * @module service-artifact-host/e2e/publish-shells
 */

import type { IncomingMessage, Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { TokenEndpoint } from './__test-utils__/job'
import { createServer } from 'node:http'
import { after, afterEach, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { runPublishScript, serveTokens } from './__test-utils__/job'

/** The workspace root, which the script is run from. */
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

/** The one tarball the suite publishes: the script reads its name and sends its bytes as they are. */
const FILE = 'hyperfrontend-demo-clock-shell-1.2.3.tgz'
const BYTES = Buffer.from('the bytes of a tarball, which the stand-in never unpacks')

/** One upload as the stand-in received it. */
interface Upload {
  /** The path it was sent to. */
  readonly path: string
  /** The token it carried. */
  readonly token: string
  /** Its content type. */
  readonly type: string
  /** Whether its body is the tarball's bytes. */
  readonly whole: boolean
}

/** What the stand-in answers. */
interface Script {
  /** The status of each upload in turn; the last one stands for every upload after it. */
  readonly uploads: readonly number[]
  /** The bytes a read of the tarball answers. */
  readonly served: Buffer
}

/**
 * Collects everything a request carries after its head.
 *
 * @param request - The upload or the read as the stand-in received it.
 * @returns The bytes that arrived, none for a read.
 */
async function bodyOf(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks)
}

describe('the publish script of the artifact-host job', () => {
  const temp = useTempDir({ prefix: 'publish-shells-' })
  let tokens: TokenEndpoint
  let host: Server
  let origin = ''
  let script: Script = { uploads: [201], served: BYTES }
  const uploads: Upload[] = []
  let minted = 0
  const env = (): Record<string, string> => ({
    ACTIONS_ID_TOKEN_REQUEST_URL: tokens.url,
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: tokens.bearer,
    HF_ARTIFACT_HOST: origin,
    HF_ARTIFACT_HOST_AUDIENCE: 'artifact-host',
  })
  const directory = (): string => {
    temp.write(FILE, BYTES)
    return temp.path
  }

  before(async () => {
    tokens = await serveTokens(() => `token-${(minted += 1)}`)
    host = createServer((request, response) => {
      void bodyOf(request).then((body) => {
        if (request.method !== 'PUT') {
          response.writeHead(200, { 'Content-Type': 'application/gzip' }).end(script.served)
          return
        }
        uploads.push({
          path: request.url ?? '',
          token: (request.headers.authorization ?? '').slice('Bearer '.length),
          type: request.headers['content-type'] ?? '',
          whole: body.equals(BYTES),
        })
        const status = script.uploads[uploads.length - 1] ?? (script.uploads[script.uploads.length - 1] as number)
        const answer = status < 300 ? { schema: 1, applied: status === 201, release: 'a'.repeat(64) } : { schema: 1, code: 'busy' }
        response.writeHead(status, { 'Content-Type': 'application/json' }).end(stringify(answer))
      })
    })
    await createPromise<void>((resolve) => host.listen(0, '127.0.0.1', resolve))
    origin = `http://127.0.0.1:${(host.address() as AddressInfo).port}`
  })

  afterEach(() => {
    uploads.length = 0
    script = { uploads: [201], served: BYTES }
  })

  after(async () => {
    await tokens.close()
    host.closeAllConnections()
    await createPromise<void>((resolve) => host.close(() => resolve()))
  })

  it('sends a tarball to the release its file name spells, as gzip under the token it asked for', async () => {
    await runPublishScript(ROOT, env(), directory())
    expect(uploads).toEqual([
      { path: '/v1/hyperfrontend/releases/demo-clock-shell/1.2.3', token: `token-${minted}`, type: 'application/gzip', whole: true },
    ])
  })

  it('asks its tokens for the audience it is given', async () => {
    await runPublishScript(ROOT, env(), directory())
    expect(tokens.asked().at(-1)).toBe('artifact-host')
  })

  it('exits 0 and says the release was published', async () => {
    const exit = await runPublishScript(ROOT, env(), directory())
    expect({ code: exit.code, said: exit.stdout }).toEqual({
      code: 0,
      said: expect.stringContaining(`shell demo-clock-shell@1.2.3: published, release ${'a'.repeat(64)}`),
    })
  })

  it('exits 0 and says the release is held when the host holds it already', async () => {
    script = { uploads: [200], served: BYTES }
    const exit = await runPublishScript(ROOT, env(), directory())
    expect({ code: exit.code, said: exit.stdout }).toEqual({ code: 0, said: expect.stringContaining('demo-clock-shell@1.2.3: held') })
  })

  it.each([502, 503, 504])('sends an upload answered %i again under a new token', async (status) => {
    script = { uploads: [status, 201], served: BYTES }
    const exit = await runPublishScript(ROOT, env(), directory())
    expect({ code: exit.code, tokens: uploads.map((upload) => upload.token) }).toEqual({
      code: 0,
      tokens: [`token-${minted - 1}`, `token-${minted}`],
    })
  })

  it('gives up after five uploads the host was busy for, and exits 1', async () => {
    script = { uploads: [503], served: BYTES }
    const exit = await runPublishScript(ROOT, env(), directory())
    expect({ code: exit.code, sent: uploads.length, said: exit.stderr }).toEqual({
      code: 1,
      sent: 5,
      said: expect.stringContaining('demo-clock-shell@1.2.3: refused with 503 busy'),
    })
  })

  it('never sends a refused upload again, and exits 1 with the refusal', async () => {
    script = { uploads: [409], served: BYTES }
    const exit = await runPublishScript(ROOT, env(), directory())
    expect({ code: exit.code, sent: uploads.length, said: exit.stderr }).toEqual({
      code: 1,
      sent: 1,
      said: expect.stringContaining('refused with 409'),
    })
  })

  it('exits 1 when the host serves other bytes than were sent', async () => {
    script = { uploads: [200], served: Buffer.from('the first tarball the release was uploaded with') }
    const exit = await runPublishScript(ROOT, env(), directory())
    expect({ code: exit.code, said: exit.stderr }).toEqual({
      code: 1,
      said: expect.stringContaining('the host serves a tarball of sha256'),
    })
  })

  it('exits 1 where the job may ask no token, and sends nothing', async () => {
    const exit = await runPublishScript(ROOT, { HF_ARTIFACT_HOST: origin }, directory())
    expect({ code: exit.code, sent: uploads.length, said: exit.stderr }).toEqual({
      code: 1,
      sent: 0,
      said: expect.stringContaining('ACTIONS_ID_TOKEN_REQUEST_URL is not set'),
    })
  })

  it('exits 1 for a directory that holds no shell', async () => {
    temp.write('hyperfrontend-demo-koi-lib-0.1.0.tgz', BYTES)
    const exit = await runPublishScript(ROOT, env(), temp.path)
    expect({ code: exit.code, said: exit.stderr }).toEqual({ code: 1, said: expect.stringContaining('no shell tarball in') })
  })
})
