/**
 * The built service, end to end: built from its own sources by the service executor, sealed with settings whose one issuer is a stand-in
 * that serves its key set on the loopback interface, started as the platform starts it under plain Node.js on a SQLite store and a blob
 * directory of its own, sent the demo shells its task packed first with workload tokens of that issuer, read back by digest, by name and
 * version and by range, stopped with SIGTERM, and started again on the same directory. A second process of the same build, on a directory
 * that holds nothing, is published to by the script of the main run's `artifact-host` job: refused, published, found held, and found held
 * with other bytes than a later run packed.
 *
 * @module service-artifact-host/e2e
 */

import type { ChildExit } from '@hyperfrontend/testing/process'
import type { StandInIssuer } from '../src/__test-utils__/issuer'
import type { ArtifactHostSettings } from '../src/settings'
import type { BuiltService } from './__test-utils__/build'
import type { ServedIssuer } from './__test-utils__/issuer'
import type { JobExit, TokenEndpoint } from './__test-utils__/job'
import type { ServiceProcess, Started } from './__test-utils__/process'
import type { DemoShell } from './__test-utils__/shells'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { after, before, it as nodeIt } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { cleanSignalExit, sendSignal } from '@hyperfrontend/testing/process'
import config from '../service.config'
import { buildWithSettings } from './__test-utils__/build'
import { serveIssuer } from './__test-utils__/issuer'
import { runPublishScript, serveTokens } from './__test-utils__/job'
import { discard, ended, started, startService } from './__test-utils__/process'
import { demoShells, packShell } from './__test-utils__/shells'

/** The workspace root: the build reads the service's sources and the toolchain from it, and its settings are written below it. */
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

/** Where the `pack-shells` target, which the suite's task runs first, gathers the shell each demo packed. */
const PACKED = join(ROOT, 'dist', 'apps', 'artifact-host', 'shells')

/** The tenant the shells are published to. */
const TENANT = 'hyperfrontend'

/** The private name the suite publishes a shell of its own to. */
const PRIVATE = 'demo-private-shell'

/** What a caller sees of an answer: its status, its headers but those of the connection and the clock, and its body. */
interface Face {
  /** The status. */
  readonly status: number
  /** The headers that do not tell the connection or the clock. */
  readonly headers: Readonly<Record<string, string>>
  /** The body. */
  readonly body: string
}

/**
 * The settings the suite seals: the stand-in issuer, whose repository 42 publishes the shells and reads the private name and whose
 * repository 43 reads in another tenant, and the three shells' names, a private one and one more private name with a reader of its own.
 *
 * @param issuer - The stand-in issuer.
 * @returns The immutable section.
 */
function settingsFor(issuer: StandInIssuer): ArtifactHostSettings {
  const name = (
    shell: string,
    visibility: 'public' | 'private',
    readers: readonly string[]
  ): ArtifactHostSettings['tenants'][number]['names'][number] => ({
    name: shell,
    package: `@hyperfrontend/${shell}`,
    visibility,
    publishers: ['ci:42:shells'],
    readers,
    withdrawn: [],
  })
  return {
    issuers: [
      {
        host: 'ci',
        issuer: issuer.issuer,
        audience: 'artifact-host',
        jwksUri: issuer.jwksUri,
        repositoryClaim: 'repository_id',
        maxTokenLifetimeMs: null,
        repositories: [
          {
            repositoryId: '42',
            tenant: TENANT,
            grants: [
              { name: 'shells', role: 'releases:publish', claims: { ref: 'refs/heads/main', environment: 'artifact-host' } },
              { name: 'read', role: 'releases:read', claims: { job: 'read' } },
              { name: 'gauge', role: 'releases:read', claims: { job: 'gauge' } },
            ],
          },
          { repositoryId: '43', tenant: 'other', grants: [{ name: 'read', role: 'releases:read', claims: { job: 'read' } }] },
        ],
      },
    ],
    keys: [],
    tenants: [
      {
        tenant: TENANT,
        quotaBytes: 1073741824,
        names: [
          name('demo-clock-shell', 'public', []),
          name('demo-heartbeat-shell', 'public', []),
          name('demo-koi-pond-shell', 'public', []),
          name(PRIVATE, 'private', ['ci:42:read']),
          name('demo-gauge-shell', 'private', ['ci:42:gauge']),
        ],
      },
      { tenant: 'other', quotaBytes: 1048576, names: [] },
    ],
    publishLimits: { perCredential: { limit: 10, perMs: 60000 }, perName: { limit: 60, perMs: 3600000 } },
  }
}

/**
 * Reads what a caller sees of an answer.
 *
 * @param response - What `fetch` resolved with, its body unread.
 * @returns Its face.
 */
async function faceOf(response: Response): Promise<Face> {
  const headers: Record<string, string> = {}
  response.headers.forEach((value, name) => {
    if (!['date', 'connection', 'keep-alive'].includes(name)) {
      headers[name] = value
    }
  })
  return { status: response.status, headers, body: Buffer.from(await response.arrayBuffer()).toString('base64') }
}

/**
 * Sends a target as written, which `fetch` would normalise first, and resolves with the status the service answered.
 *
 * @param origin - The service's address.
 * @param target - The request target.
 * @returns The status code of the answer, which the kernel gives before any route for a target it refuses.
 */
function rawStatus(origin: string, target: string): Promise<number> {
  const url = createURL(origin)
  return createPromise((resolve, reject) => {
    const sent = request({ host: url.hostname, port: url.port, path: target, method: 'GET' }, (response) => {
      response.resume()
      response.on('end', () => resolve(response.statusCode ?? 0))
    })
    sent.on('error', reject)
    sent.end()
  })
}

describe('the built artifact host, sealed with a stand-in issuer', () => {
  const shells = demoShells(PACKED)
  const shellNamed = (name: string): DemoShell => {
    const found = shells.find((candidate) => candidate.name === name)
    if (found === undefined) {
      throw createError(`no packed ${name} in ${PACKED}`)
    }
    return found
  }
  const major = (version: string): number => parseInt(version.split('.')[0] as string, 10)
  const clock = shellNamed('demo-clock-shell')
  let work: ReturnType<typeof createTempDir> | undefined
  let served: ServedIssuer | undefined
  let built: BuiltService
  let data: string
  let service: ServiceProcess | undefined
  let again: ServiceProcess | undefined
  let first: Started
  let issuer: StandInIssuer
  let signed = 0
  // why: every token carries an id of its own, as an issuer's do; a reader's carries no ref or environment, so the publishing grant never matches it first
  const token = (claims: Readonly<Record<string, unknown>> = { ref: 'refs/heads/main', environment: 'artifact-host' }): string =>
    issuer.sign({ aud: 'artifact-host', jti: `e2e-${(signed += 1)}`, repository_id: '42', ...claims })
  const tokens: string[] = []
  const published: { status: number; body: unknown }[] = []
  const reads = async (origin: string): Promise<string[]> => {
    const answers: string[] = []
    for (const shell of shells) {
      for (const path of ['index.mjs', 'hf-release.json']) {
        answers.push(
          Buffer.from(await (await fetch(`${origin}/v1/${TENANT}/artifacts/${shell.release}/${path}`)).arrayBuffer()).toString('base64')
        )
      }
      answers.push(
        Buffer.from(await (await fetch(`${origin}/v1/${TENANT}/releases/${shell.name}/${shell.version}/tarball`)).arrayBuffer()).toString(
          'base64'
        )
      )
    }
    return answers
  }
  const publish = (origin: string, name: string, version: string, bytes: Uint8Array, bearer: string): Promise<Response> =>
    fetch(`${origin}/v1/${TENANT}/releases/${name}/${version}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/gzip' },
      body: Buffer.from(bytes),
    })

  before(async () => {
    mkdirSync(join(ROOT, 'tmp'), { recursive: true })
    work = createTempDir({ parent: join(ROOT, 'tmp'), prefix: 'artifact-host-e2e-' })
    served = await serveIssuer()
    issuer = served.issuer
    built = await buildWithSettings(ROOT, work.path, settingsFor(issuer))
    data = work.mkdir('data')
    service = startService(built.directory, { ARTIFACT_HOST_DATA_DIR: data })
    first = await started(service)
    for (const shell of shells) {
      tokens.push(token())
      const response = await publish(first.origin, shell.name, shell.version, shell.bytes, tokens[tokens.length - 1] as string)
      published.push({ status: response.status, body: await response.json() })
    }
  })

  after(async () => {
    await discard(service)
    await discard(again)
    await served?.close()
    work?.remove()
  })

  describe('while it runs', () => {
    it('boots on the release its build wrote', () => {
      expect(first.release).toBe(built.release)
    })

    nodeIt('publishes each demo shell under the digest of its own manifest', (t) => {
      shells.forEach((shell) => t.diagnostic(`artifact-host release ${shell.name}: ${shell.release}`))
      expect(published).toEqual(
        shells.map((shell) => ({
          status: 201,
          body: expect.objectContaining({ applied: true, name: shell.name, version: shell.version, release: shell.release }),
        }))
      )
    })

    it('publishes one shell for every name the deployed settings hold, so what the main run packs is what the host takes', () => {
      expect(shells.map((packed) => ({ name: packed.name, package: packed.package }))).toEqual(
        config.immutable.tenants.flatMap((tenant) => tenant.names.map((held) => ({ name: held.name, package: held.package })))
      )
    })

    it('answers the same shell again 200 without applying it', async () => {
      const response = await publish(first.origin, clock.name, clock.version, clock.bytes, token())
      expect({ status: response.status, body: await response.json() }).toEqual({
        status: 200,
        body: expect.objectContaining({ applied: false }),
      })
    })

    it('refuses another manifest at a held version with 409 release-differs', async () => {
      const files = createMap(clock.files)
      const readme = Buffer.from(files.get('README.md') as Buffer)
      readme[0] = readme[0] === 0x23 ? 0x2a : 0x23
      files.set('README.md', readme)
      const response = await publish(first.origin, clock.name, clock.version, packShell(clock.package, clock.version, files).bytes, token())
      expect(await response.json()).toEqual({ schema: 1, code: 'release-differs', member: null })
    })

    it('refuses a token that published one shell for another with 403 token-spent', async () => {
      const heartbeat = shellNamed('demo-heartbeat-shell')
      const response = await publish(first.origin, heartbeat.name, heartbeat.version, heartbeat.bytes, tokens[0] as string)
      expect(await response.json()).toEqual({ schema: 1, code: 'token-spent', member: null })
    })

    it('lists each name with its one release', async () => {
      const lists = await Promise.all(
        shells.map(async (shell) => (await fetch(`${first.origin}/v1/${TENANT}/releases/${shell.name}`)).json())
      )
      expect(lists).toEqual(
        shells.map((shell) => ({
          schema: 1,
          name: shell.name,
          releases: [
            expect.objectContaining({ version: shell.version, package: shell.package, release: shell.release, visibility: 'public' }),
          ],
          next: null,
        }))
      )
    })

    it.each([
      ['demo-clock-shell', `^${clock.version}`, 200, clock.version],
      ['demo-heartbeat-shell', `${major(shellNamed('demo-heartbeat-shell').version)}.x`, 200, shellNamed('demo-heartbeat-shell').version],
      ['demo-koi-pond-shell', `>=${major(shellNamed('demo-koi-pond-shell').version) + 1}`, 404, undefined],
      ['demo-clock-shell', `^${clock.version}-0`, 400, undefined],
    ])('selects for %s by %s', async (name, range, status, version) => {
      const response = await fetch(`${first.origin}/v1/${TENANT}/select/${name}?range=${encodeURIComponent(range)}`)
      const body =
        response.headers.get('content-type')?.startsWith('application/json') === true
          ? ((await response.json()) as { version?: string })
          : {}
      expect({ status: response.status, version: body.version }).toEqual({ status, version })
    })

    it('serves each shell entry and manifest by its release digest, and each tarball as it was uploaded', async () => {
      const expected = shells.flatMap((shell) => [
        (shell.files.get('index.mjs') as Buffer).toString('base64'),
        (shell.files.get('hf-release.json') as Buffer).toString('base64'),
        shell.bytes.toString('base64'),
      ])
      expect(await reads(first.origin)).toEqual(expected)
    })

    it('answers 304 to a read that holds the entity tag', async () => {
      const path = `${first.origin}/v1/${TENANT}/artifacts/${clock.release}/index.mjs`
      const tag = (await fetch(path)).headers.get('etag') ?? ''
      expect((await fetch(path, { headers: { 'If-None-Match': tag } })).status).toBe(304)
    })

    describe('a private release', () => {
      let release = ''
      let unknown: Face

      before(async () => {
        const files = createMap(clock.files)
        files.set('package.json', Buffer.from(`${stringify({ name: `@hyperfrontend/${PRIVATE}`, version: '1.0.0' }, null, 2)}\n`))
        const shell = packShell(`@hyperfrontend/${PRIVATE}`, '1.0.0', files)
        release = shell.release
        await publish(first.origin, PRIVATE, '1.0.0', shell.bytes, token())
        unknown = await faceOf(await fetch(`${first.origin}/v1/${TENANT}/artifacts/${'0'.repeat(64)}/index.mjs`))
      })

      it.each([
        ['nobody', {}],
        ['a caller of another tenant', { repository_id: '43', job: 'read' }],
        ['a listed reader of another name', { job: 'gauge' }],
      ])('answers %s the 404 of an unknown digest', async (_name, claims) => {
        const headers = 'job' in claims ? { Authorization: `Bearer ${token(claims)}` } : {}
        const answer = await faceOf(await fetch(`${first.origin}/v1/${TENANT}/artifacts/${release}/index.mjs`, { headers }))
        expect(answer).toEqual(unknown)
      })

      it('answers nobody who sends the release tag the 404 too, never a 304', async () => {
        const tag = `"${createHash('sha256')
          .update(clock.files.get('index.mjs') as Buffer)
          .digest('hex')}"`
        const answer = await faceOf(
          await fetch(`${first.origin}/v1/${TENANT}/artifacts/${release}/index.mjs`, { headers: { 'If-None-Match': tag } })
        )
        expect(answer).toEqual(unknown)
      })

      it('answers a listed reader, cached by that reader alone', async () => {
        const response = await fetch(`${first.origin}/v1/${TENANT}/artifacts/${release}/index.mjs`, {
          headers: { Authorization: `Bearer ${token({ job: 'read' })}` },
        })
        expect({ status: response.status, cache: response.headers.get('cache-control') }).toEqual({
          status: 200,
          cache: 'private, max-age=31536000, immutable',
        })
      })
    })

    it.each(['..%2Fx', 'a/../b', '%2e%2e/x'])('answers 400 to the target %s, sent as written', async (rest) => {
      expect(await rawStatus(first.origin, `/v1/${TENANT}/artifacts/${clock.release}/${rest}`)).toBe(400)
    })
  })

  describe("published to by the script of the main run's job, on a data directory that holds nothing", () => {
    let fresh: ServiceProcess | undefined
    let origin = ''
    let endpoint: TokenEndpoint | undefined
    let refused: JobExit
    let first: JobExit
    let second: JobExit
    let repacked: JobExit
    const env = (tokens: TokenEndpoint): Record<string, string> => ({
      ACTIONS_ID_TOKEN_REQUEST_URL: tokens.url,
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: tokens.bearer,
      HF_ARTIFACT_HOST: origin,
      HF_ARTIFACT_HOST_AUDIENCE: 'artifact-host',
    })

    before(async () => {
      const directory = work as ReturnType<typeof createTempDir>
      fresh = startService(built.directory, { ARTIFACT_HOST_DATA_DIR: directory.mkdir('job-data') })
      origin = (await started(fresh)).origin
      // why: a job that declares no environment gets a token without the claim, which the publishing grant does not match; it runs first, while the host holds nothing, since a release the host holds is never uploaded
      const elsewhere = await serveTokens((aud) => token({ aud, ref: 'refs/heads/main' }))
      refused = await runPublishScript(ROOT, env(elsewhere), PACKED).finally(() => elsewhere.close())
      endpoint = await serveTokens((aud) => token({ aud, ref: 'refs/heads/main', environment: 'artifact-host' }))
      first = await runPublishScript(ROOT, env(endpoint), PACKED)
      second = await runPublishScript(ROOT, env(endpoint), PACKED)
      // why: a later run packs other bytes at a version it did not raise, here the clock's with one byte of its README changed
      const files = createMap(clock.files)
      const readme = Buffer.from(files.get('README.md') as Buffer)
      readme[0] = readme[0] === 0x23 ? 0x2a : 0x23
      files.set('README.md', readme)
      writeFileSync(
        join(directory.mkdir('repacked'), `hyperfrontend-${clock.name}-${clock.version}.tgz`),
        packShell(clock.package, clock.version, files).bytes
      )
      repacked = await runPublishScript(ROOT, env(endpoint), join(directory.path, 'repacked'))
    })

    after(async () => {
      await endpoint?.close()
      await discard(fresh)
    })

    it('exits 1 and names the refusal of each shell when the job is not the one the grant names', () => {
      expect({ code: refused.code, said: refused.stderr.trimEnd().split('\n') }).toEqual({
        code: 1,
        said: shells.map((packed) => expect.stringContaining(`shell ${packed.name}@${packed.version}: refused with 40`)),
      })
    })

    it('publishes each demo shell under the digest of its manifest and exits 0', () => {
      expect({ code: first.code, said: first.stdout.trimEnd().split('\n') }).toEqual({
        code: 0,
        said: shells.map((packed) =>
          expect.stringContaining(`shell ${packed.name}@${packed.version}: published, release ${packed.release}, tarball sha256 `)
        ),
      })
    })

    it('finds each shell held when it runs again, and exits 0', () => {
      expect({ code: second.code, said: second.stdout.trimEnd().split('\n') }).toEqual({
        code: 0,
        said: shells.map((packed) => expect.stringContaining(`shell ${packed.name}@${packed.version}: held, tarball sha256 `)),
      })
    })

    it('says that a held release was packed with other bytes, and exits 0', () => {
      expect({ code: repacked.code, said: repacked.stdout }).toEqual({
        code: 0,
        said: expect.stringContaining(`shell ${clock.name}@${clock.version}: held, and this run packed another tarball`),
      })
    })

    it('asks one token for each shell it uploads, and none for a release the host holds', () => {
      expect((endpoint as TokenEndpoint).asked()).toEqual(shells.map(() => 'artifact-host'))
    })

    it('serves each tarball as the first run packed it, whatever a later run packed', async () => {
      const served = await Promise.all(
        shells.map(async (packed) =>
          Buffer.from(await (await fetch(`${origin}/v1/${TENANT}/releases/${packed.name}/${packed.version}/tarball`)).arrayBuffer()).equals(
            packed.bytes
          )
        )
      )
      expect(served).toEqual(shells.map(() => true))
    })
  })

  describe('stopped by SIGTERM, then started again on the same data directory', () => {
    let signalled: ChildExit
    let held: string[]
    let reread: string[]

    before(async () => {
      held = await reads(first.origin)
      signalled = await sendSignal((service as ServiceProcess).child, 'SIGTERM')
      await ended(service as ServiceProcess)
      again = startService(built.directory, { ARTIFACT_HOST_DATA_DIR: data })
      reread = await reads((await started(again)).origin)
      await sendSignal(again.child, 'SIGTERM')
      await ended(again)
    })

    it('exits cleanly', () => {
      expect(signalled).toEqual(cleanSignalExit('SIGTERM'))
    })

    it('answers every read the same bytes', () => {
      expect(reread).toEqual(held)
    })
  })
})
