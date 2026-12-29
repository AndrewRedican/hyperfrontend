/**
 * The script of the main run's `artifact-host` job, run as the job runs it against a stand-in for the host that answers what the suite
 * tells it to: a release it lacks and one it holds, with the bytes the run packed or with others, a request sent again, a refusal, a
 * read the host will not answer, and a job that may ask no token; and on what it must send nowhere: a file that is not the shell its name
 * spells, and any destination but the host and this machine.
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
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { gzipOf, npmFile, tarOf } from '../src/upload/__test-utils__/tar-writer'
import { runPublishScript, serveTokens } from './__test-utils__/job'
import { packShell } from './__test-utils__/shells'

/** The workspace root, which the script is run from. */
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

/**
 * Packs a shell as the suite publishes one: a `package.json` that names it, one module, and the manifest that lists them.
 *
 * @param pkg - The package the tarball holds.
 * @param version - Its version.
 * @returns The tarball.
 */
function shellOf(pkg: string, version: string): Buffer {
  return packShell(
    pkg,
    version,
    createMap([
      ['package.json', Buffer.from(stringify({ name: pkg, version }))],
      ['index.mjs', Buffer.from('export {}\n')],
    ])
  ).bytes
}

/** The one tarball the suite publishes: the script reads its name, checks the package inside against it and sends its bytes as they are. */
const FILE = 'hyperfrontend-demo-clock-shell-1.2.3.tgz'
const BYTES = shellOf('@hyperfrontend/demo-clock-shell', '1.2.3')

/** A package document alone, with no manifest beside it, and a module alone, with no package document. */
const UNLISTED = Buffer.from(
  gzipOf(tarOf([npmFile('package/package.json', Buffer.from(stringify({ name: '@hyperfrontend/demo-clock-shell', version: '1.2.3' })))]))
)
const UNNAMED = Buffer.from(gzipOf(tarOf([npmFile('package/index.mjs', Buffer.from('export {}\n'))])))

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
  /** The status of each read of the tarball in turn; the last one stands for every read after it. */
  readonly reads: readonly number[]
  /** The status of each upload in turn; the last one stands for every upload after it. */
  readonly uploads: readonly number[]
  /** The bytes a read answered 200 carries. */
  readonly served: Buffer
  /** The code a refused upload carries. */
  readonly code: string
}

/** A host that lacks the release, takes it, and serves it back as it was sent. */
const LACKING: Script = { reads: [404, 200], uploads: [201], served: BYTES, code: 'busy' }

/** A host that holds the release with the bytes the run packed. */
const HOLDING: Script = { ...LACKING, reads: [200] }

/** The bytes of a release whose first tarball was another. */
const OTHER = Buffer.from('the first tarball the release was uploaded with')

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
  let script: Script = LACKING
  const uploads: Upload[] = []
  let reads = 0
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
  const turn = (statuses: readonly number[], taken: number): number => statuses[taken - 1] ?? (statuses[statuses.length - 1] as number)

  before(async () => {
    tokens = await serveTokens(() => `token-${(minted += 1)}`)
    host = createServer((request, response) => {
      void bodyOf(request).then((body) => {
        if (request.method !== 'PUT') {
          const status = turn(script.reads, (reads += 1))
          response
            .writeHead(status, { 'Content-Type': status === 200 ? 'application/gzip' : 'application/json' })
            .end(status === 200 ? script.served : stringify({ schema: 1, code: 'not-found' }))
          return
        }
        uploads.push({
          path: request.url ?? '',
          token: (request.headers.authorization ?? '').slice('Bearer '.length),
          type: request.headers['content-type'] ?? '',
          whole: body.equals(BYTES),
        })
        const status = turn(script.uploads, uploads.length)
        const answer = status < 300 ? { schema: 1, applied: status === 201, release: 'a'.repeat(64) } : { schema: 1, code: script.code }
        response.writeHead(status, { 'Content-Type': 'application/json' }).end(stringify(answer))
      })
    })
    await createPromise<void>((resolve) => host.listen(0, '127.0.0.1', resolve))
    origin = `http://127.0.0.1:${(host.address() as AddressInfo).port}`
  })

  afterEach(() => {
    uploads.length = 0
    reads = 0
    script = LACKING
  })

  after(async () => {
    await tokens.close()
    host.closeAllConnections()
    await createPromise<void>((resolve) => host.close(() => resolve()))
  })

  describe('for a release the host lacks', () => {
    it('sends the tarball to the release its file name spells, as gzip under the token it asked for', async () => {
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

    it.each([502, 503, 504])('sends an upload answered %i again under a new token', async (status) => {
      script = { ...LACKING, uploads: [status, 201] }
      const exit = await runPublishScript(ROOT, env(), directory())
      expect({ code: exit.code, tokens: uploads.map((upload) => upload.token) }).toEqual({
        code: 0,
        tokens: [`token-${minted - 1}`, `token-${minted}`],
      })
    })

    it('gives up after five uploads the host was busy for, and exits 1', async () => {
      script = { ...LACKING, uploads: [503] }
      const exit = await runPublishScript(ROOT, env(), directory())
      expect({ code: exit.code, sent: uploads.length, said: exit.stderr }).toEqual({
        code: 1,
        sent: 5,
        said: expect.stringContaining('demo-clock-shell@1.2.3: refused with 503 busy'),
      })
    })

    it('never sends a refused upload again, and exits 1 with the refusal', async () => {
      script = { ...LACKING, uploads: [403], code: 'forbidden' }
      const exit = await runPublishScript(ROOT, env(), directory())
      expect({ code: exit.code, sent: uploads.length, said: exit.stderr }).toEqual({
        code: 1,
        sent: 1,
        said: expect.stringContaining('refused with 403 forbidden'),
      })
    })

    it('exits 1 when the host serves other bytes than were sent', async () => {
      script = { ...LACKING, served: OTHER }
      const exit = await runPublishScript(ROOT, env(), directory())
      expect({ code: exit.code, said: exit.stderr }).toEqual({
        code: 1,
        said: expect.stringContaining('the host serves a tarball of sha256'),
      })
    })

    it('exits 1 when the tarball it published is not read back', async () => {
      script = { ...LACKING, reads: [404, 500] }
      const exit = await runPublishScript(ROOT, env(), directory())
      expect({ code: exit.code, said: exit.stderr }).toEqual({
        code: 1,
        said: expect.stringContaining('demo-clock-shell@1.2.3: its tarball was not read back (status 500)'),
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
  })

  describe('for a release the host holds', () => {
    it('uploads nothing, asks no token, and exits 0 saying it is held', async () => {
      script = HOLDING
      const before = minted
      const exit = await runPublishScript(ROOT, env(), directory())
      expect({ code: exit.code, sent: uploads.length, asked: minted - before, said: exit.stdout }).toEqual({
        code: 0,
        sent: 0,
        asked: 0,
        said: expect.stringContaining('shell demo-clock-shell@1.2.3: held, tarball sha256 '),
      })
    })

    it('passes in a job that may ask no token', async () => {
      script = HOLDING
      expect((await runPublishScript(ROOT, { HF_ARTIFACT_HOST: origin }, directory())).code).toBe(0)
    })

    it('uploads nothing and exits 0 when the run packed other bytes, saying a raised version releases them', async () => {
      script = { ...HOLDING, served: OTHER }
      const exit = await runPublishScript(ROOT, env(), directory())
      expect({ code: exit.code, sent: uploads.length, said: exit.stdout }).toEqual({
        code: 0,
        sent: 0,
        said: expect.stringContaining('shell demo-clock-shell@1.2.3: held, and this run packed another tarball (sha256 '),
      })
    })
  })

  describe('for a read the host answers neither 200 nor 404', () => {
    it.each([502, 503, 504])('sends a read answered %i again, and goes by its next answer', async (status) => {
      script = { ...HOLDING, reads: [status, 200] }
      const exit = await runPublishScript(ROOT, env(), directory())
      expect({ code: exit.code, read: reads, sent: uploads.length }).toEqual({ code: 0, read: 2, sent: 0 })
    })

    it('uploads all the same once the read was refused five times, so a spent budget holds no release back', async () => {
      script = { ...LACKING, reads: [503, 503, 503, 503, 503, 200] }
      const exit = await runPublishScript(ROOT, env(), directory())
      expect({ code: exit.code, sent: uploads.length, said: exit.stdout }).toEqual({
        code: 0,
        sent: 1,
        said: expect.stringContaining('shell demo-clock-shell@1.2.3: published'),
      })
    })

    it('says the release is held when the upload is answered 200', async () => {
      script = { ...LACKING, reads: [429], uploads: [200] }
      const exit = await runPublishScript(ROOT, env(), directory())
      expect({ code: exit.code, said: exit.stdout }).toEqual({
        code: 0,
        said: expect.stringContaining('shell demo-clock-shell@1.2.3: held, tarball sha256 '),
      })
    })

    it('says the release is held with other bytes when the upload is answered 409 release-differs', async () => {
      script = { ...LACKING, reads: [429], uploads: [409], code: 'release-differs' }
      const exit = await runPublishScript(ROOT, env(), directory())
      expect({ code: exit.code, said: exit.stdout }).toEqual({
        code: 0,
        said: expect.stringContaining('shell demo-clock-shell@1.2.3: held, and this run packed another tarball'),
      })
    })

    it('exits 1 for any other 409', async () => {
      script = { ...LACKING, reads: [429], uploads: [409], code: 'version-withdrawn' }
      const exit = await runPublishScript(ROOT, env(), directory())
      expect({ code: exit.code, said: exit.stderr }).toEqual({
        code: 1,
        said: expect.stringContaining('refused with 409 version-withdrawn'),
      })
    })
  })

  describe('for a file that is not the shell its name spells', () => {
    it.each([
      ['plain bytes', Buffer.from('the bytes of a file that is no archive'), 'it is not a gzip archive'],
      ['another package', shellOf('@hyperfrontend/demo-heartbeat-shell', '1.2.3'), 'it holds @hyperfrontend/demo-heartbeat-shell@1.2.3'],
      [
        'another version',
        shellOf('@hyperfrontend/demo-clock-shell', '1.2.4'),
        'it holds @hyperfrontend/demo-clock-shell@1.2.4, which packs as hyperfrontend-demo-clock-shell-1.2.4.tgz',
      ],
      ['an archive with no package document', UNNAMED, 'it holds no package.json with a name and a version'],
      ['a package with no manifest', UNLISTED, 'it carries no hf-release.json'],
      ['more than the host takes', Buffer.alloc(16 * 1024 * 1024 + 1), 'it is over 16 MiB'],
    ])('asks the host nothing for %s, and exits 1 saying why it was not sent', async (_what, bytes, why) => {
      temp.write(FILE, bytes)
      const exit = await runPublishScript(ROOT, env(), temp.path)
      expect({ code: exit.code, read: reads, sent: uploads.length, said: exit.stderr }).toEqual({
        code: 1,
        read: 0,
        sent: 0,
        said: expect.stringContaining(`shell demo-clock-shell@1.2.3: not sent: ${why}`),
      })
    })
  })

  describe('for a destination that is neither the host nor this machine', () => {
    it.each(['https://example.com', 'http://artifacts.hyperfrontend.dev', 'ftp://127.0.0.1', 'nowhere'])(
      'asks no token and sends nothing to %s, and exits 1',
      async (named) => {
        const before = minted
        const exit = await runPublishScript(ROOT, { ...env(), HF_ARTIFACT_HOST: named }, directory())
        expect({ code: exit.code, asked: minted - before, said: exit.stderr, written: exit.stdout }).toEqual({
          code: 1,
          asked: 0,
          said: 'HF_ARTIFACT_HOST must be https://artifacts.hyperfrontend.dev or a loopback address: a tarball and a token are sent nowhere else\n',
          written: '',
        })
      }
    )
  })

  it('exits 1 for a directory that holds no shell', async () => {
    temp.write('hyperfrontend-demo-koi-lib-0.1.0.tgz', BYTES)
    const exit = await runPublishScript(ROOT, env(), temp.path)
    expect({ code: exit.code, said: exit.stderr }).toEqual({ code: 1, said: expect.stringContaining('no shell tarball in') })
  })

  it('exits 1 for a directory that does not exist', async () => {
    const exit = await runPublishScript(ROOT, env(), `${temp.path}/never-packed`)
    expect({ code: exit.code, said: exit.stderr }).toEqual({ code: 1, said: expect.stringContaining('no shell tarball in') })
  })
})
