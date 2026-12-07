import type { WatchedBlobs } from '../__test-utils__/reads'
import type { Credential, Running } from '../__test-utils__/run'
import type { Shell } from '../__test-utils__/shell'
import type { ReleaseSummary } from '../state/documents'
import { after, before } from 'node:test'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { memoryBlobStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { watchedBlobs } from '../__test-utils__/reads'
import { runArtifactHost, TENANT } from '../__test-utils__/run'
import { sha256, shellTarball } from '../__test-utils__/shell'
import { releaseStore } from '../state/store'

/**
 * Reads the versions of a list's answer.
 *
 * @param body - The answer's body.
 * @returns The versions, in the order answered, and the next page's start.
 */
function listed(body: unknown): { readonly versions: readonly string[]; readonly next: unknown } {
  const { releases, next } = body as { readonly releases: readonly { readonly version: string }[]; readonly next: unknown }
  return { versions: releases.map((release) => release.version), next }
}

/**
 * Picks headers of an answer.
 *
 * @param headers - The answer's headers.
 * @param names - The headers to read.
 * @returns Each header's value, or null.
 */
function picked(headers: Headers, ...names: string[]): Record<string, string | null> {
  return fromEntries(names.map((name) => [name, headers.get(name)]))
}

describe('the reads', () => {
  const blobs: WatchedBlobs = watchedBlobs(memoryBlobStore({ maxBytes: 67108864 }))
  const shells: Record<string, Shell> = {}
  let running: Running

  /**
   * Reads a path.
   *
   * @param path - What the request asks for, its query included.
   * @param credential - Who reads, nobody when omitted.
   * @param headers - Headers laid over the defaults.
   * @param method - The method, GET when omitted.
   * @returns The answer.
   */
  const read = (path: string, credential: Credential = null, headers: Readonly<Record<string, string>> = {}, method = 'GET') =>
    running.send(path, { credential, headers, method })

  before(async () => {
    running = await runArtifactHost({ stores: { blobs: blobs.store } })
    for (const version of ['1.0.0', '1.1.0', '10.0.0', '2.0.0-rc.1']) {
      shells[version] = shellTarball({ package: '@acme/clock-shell', version, files: { 'LOUD.JS': 'export const loud = 1\n' } })
      await running.publish('clock', version, (shells[version] as Shell).bytes)
    }
    shells['secret'] = shellTarball({ package: '@acme/secret-shell', version: '1.0.0' })
    await running.publish('secret', '1.0.0', shells['secret'].bytes)
    shells['lost'] = shellTarball({ package: '@acme/gauge-shell', version: '1.0.0', files: { 'lost.js': 'export const lost = 1\n' } })
    await running.publish('gauge', '1.0.0', shells['lost'].bytes)
    blobs.lose(sha256('export const lost = 1\n'))
  })

  after(async () => {
    await running.stop()
  })

  describe('the list', () => {
    it('answers the releases of a name newest first by precedence', async () => {
      expect(listed((await read('/v1/acme/releases/clock')).body)).toEqual({
        versions: ['10.0.0', '2.0.0-rc.1', '1.1.0', '1.0.0'],
        next: null,
      })
    })

    it('answers each release with what it was published as', async () => {
      const shell = shells['1.0.0'] as Shell
      const { releases } = (await read('/v1/acme/releases/clock')).body as { readonly releases: readonly unknown[] }
      expect(releases[3]).toEqual({
        version: '1.0.0',
        package: '@acme/clock-shell',
        release: shell.release,
        tarball: shell.tarball,
        visibility: 'public',
        receivedAt: running.clock.now,
      })
    })

    it.each([
      ['a version it holds', '1.1.0', ['1.0.0']],
      ['a version it does not hold', '1.5.0', ['1.1.0', '1.0.0']],
      ['its lowest version', '1.0.0', []],
    ])('answers the releases below %s', async (_name, below, versions) => {
      expect(listed((await read(`/v1/acme/releases/clock?after=${below}`)).body).versions).toEqual(versions)
    })

    it.each([
      ['malformed', '?after=1.0'],
      ['given twice', '?after=1.0.0&after=1.1.0'],
    ])('refuses an after %s with 400 naming it', async (_name, query) => {
      const answer = await read(`/v1/acme/releases/clock${query}`)
      expect({ status: answer.status, body: answer.body }).toEqual({ status: 400, body: { schema: 1, code: 'invalid', member: 'after' } })
    })

    it.each([
      ['a tenant', '/v1/Acme/releases/clock', 'tenant'],
      ['a name', '/v1/acme/releases/-clock', 'name'],
    ])('refuses %s of no shape with 400 naming it', async (_name, path, member) => {
      expect((await read(path)).body).toEqual({ schema: 1, code: 'invalid', member })
    })

    it('lets anyone keep a list a minute, varying by the credential', async () => {
      expect(picked((await read('/v1/acme/releases/clock')).headers, 'cache-control', 'vary')).toEqual({
        'cache-control': 'public, max-age=60',
        vary: 'Authorization, X-Api-Key',
      })
    })

    it('lets an identified caller alone keep its list a minute', async () => {
      expect(picked((await read('/v1/acme/releases/secret', { key: 'reader' })).headers, 'cache-control', 'vary')).toEqual({
        'cache-control': 'private, max-age=60',
        vary: 'Authorization, X-Api-Key',
      })
    })

    it('answers 304 to a caller that holds the list', async () => {
      const tag = (await read('/v1/acme/releases/clock')).headers.get('etag') as string
      expect((await read('/v1/acme/releases/clock', null, { 'If-None-Match': tag })).status).toBe(304)
    })

    it('pages a name of more than a hundred releases', async () => {
      const paged = await runArtifactHost()
      const store = releaseStore(paged.stores.metadata, TENANT)
      for (const index of from({ length: 205 }, (_, at) => at)) {
        const summary: ReleaseSummary = {
          schema: 1,
          version: `1.${index}.0`,
          package: '@acme/clock-shell',
          release: sha256(`${index}`),
          tarball: sha256(`${index}`),
          visibility: 'public',
          files: 1,
          bytes: 1,
          manifestSize: 1,
          tarballSize: 1,
          receivedAt: 0,
        }
        await store.createSummary(summary, 'clock')
      }
      const first = listed((await paged.send('/v1/acme/releases/clock')).body)
      const second = listed((await paged.send(`/v1/acme/releases/clock?after=${first.next as string}`)).body)
      const third = listed((await paged.send(`/v1/acme/releases/clock?after=${second.next as string}`)).body)
      await paged.stop()
      expect([first, second, third].map(({ versions, next }) => [versions.length, versions[0], next])).toEqual([
        [100, '1.204.0', '1.105.0'],
        [100, '1.104.0', '1.5.0'],
        [5, '1.4.0', null],
      ])
    })
  })

  describe('the selection', () => {
    it.each([
      ['^1.0.0', '1.1.0'],
      ['1.0.x', '1.0.0'],
      ['>=1', '10.0.0'],
      ['>=2 <10', null],
      ['1 || 10', '10.0.0'],
    ])('selects among the releases of a name for %s', async (range, version) => {
      const answer = await read(`/v1/acme/select/clock?range=${encodeURIComponent(range)}`)
      expect(answer.status === 200 ? (answer.body as { readonly version: string }).version : answer.status).toEqual(version ?? 404)
    })

    it('answers the release it selects', async () => {
      const shell = shells['1.1.0'] as Shell
      expect((await read('/v1/acme/select/clock?range=%5E1.0.0')).body).toEqual({
        schema: 1,
        name: 'clock',
        package: '@acme/clock-shell',
        version: '1.1.0',
        release: shell.release,
        tarball: shell.tarball,
      })
    })

    it.each([
      ['names a prerelease', '?range=2.0.0-rc.1'],
      ['is given twice', '?range=1&range=2'],
      ['is missing', ''],
      ['is empty', '?range='],
    ])('refuses a range that %s with 400 naming it', async (_name, query) => {
      expect((await read(`/v1/acme/select/clock${query}`)).body).toEqual({ schema: 1, code: 'invalid', member: 'range' })
    })

    it('selects a private release for a caller who may read it', async () => {
      expect((await read('/v1/acme/select/secret?range=1', { key: 'reader' })).body).toEqual(expect.objectContaining({ version: '1.0.0' }))
    })

    it('lets an identified caller alone keep a selection a minute', async () => {
      expect((await read('/v1/acme/select/secret?range=1', { key: 'reader' })).headers.get('cache-control')).toBe('private, max-age=60')
    })
  })

  describe('a release by name and version', () => {
    it('answers the manifest it received', async () => {
      const shell = shells['1.0.0'] as Shell
      const answer = await read('/v1/acme/releases/clock/1.0.0/manifest')
      expect({ text: answer.bytes.toString('utf8'), ...picked(answer.headers, 'etag', 'content-type', 'content-length') }).toEqual({
        text: shell.manifest,
        etag: `"${shell.release}"`,
        'content-type': 'application/json; charset=utf-8',
        'content-length': `${Buffer.byteLength(shell.manifest)}`,
      })
    })

    it('answers the tarball it received', async () => {
      const shell = shells['1.0.0'] as Shell
      const answer = await read('/v1/acme/releases/clock/1.0.0/tarball')
      expect({ same: answer.bytes.equals(Buffer.from(shell.bytes)), ...picked(answer.headers, 'etag', 'content-type') }).toEqual({
        same: true,
        etag: `"${shell.tarball}"`,
        'content-type': 'application/gzip',
      })
    })

    it.each(['manifest', 'tarball'])('answers 304 to a caller that holds the %s', async (kind) => {
      const tag = (await read(`/v1/acme/releases/clock/1.0.0/${kind}`)).headers.get('etag') as string
      expect((await read(`/v1/acme/releases/clock/1.0.0/${kind}`, null, { 'If-None-Match': tag })).status).toBe(304)
    })

    it('refuses a version of no shape with 400 naming it', async () => {
      expect((await read('/v1/acme/releases/clock/1.0/manifest')).body).toEqual({ schema: 1, code: 'invalid', member: 'version' })
    })
  })

  describe('a file by the release digest', () => {
    it('answers a listed file', async () => {
      expect((await read(`/v1/acme/artifacts/${shells['1.0.0']?.release}/index.mjs`)).bytes.toString('utf8')).toBe(
        'export const tick = 1\n'
      )
    })

    it('answers the manifest under its own name', async () => {
      const shell = shells['1.0.0'] as Shell
      expect((await read(`/v1/acme/artifacts/${shell.release}/hf-release.json`)).bytes.toString('utf8')).toBe(shell.manifest)
    })

    it('serves an upper-case extension as its lower-case type', async () => {
      expect((await read(`/v1/acme/artifacts/${shells['1.0.0']?.release}/LOUD.JS`)).headers.get('content-type')).toBe(
        'text/javascript; charset=utf-8'
      )
    })

    it('marks a file of a public release for any cache and any origin, never to run as a page', async () => {
      const answer = await read(`/v1/acme/artifacts/${shells['1.0.0']?.release}/index.mjs`)
      expect(
        picked(
          answer.headers,
          'cache-control',
          'etag',
          'content-type',
          'content-length',
          'x-content-type-options',
          'content-security-policy',
          'cross-origin-resource-policy'
        )
      ).toEqual({
        'cache-control': 'public, max-age=31536000, immutable',
        etag: `"${sha256('export const tick = 1\n')}"`,
        'content-type': 'text/javascript; charset=utf-8',
        'content-length': '22',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; sandbox",
        'cross-origin-resource-policy': 'cross-origin',
      })
    })

    it('marks a file of a private release for its caller alone and its own origin', async () => {
      const answer = await read(`/v1/acme/artifacts/${shells['secret']?.release}/index.mjs`, { key: 'reader' })
      expect(picked(answer.headers, 'cache-control', 'cross-origin-resource-policy')).toEqual({
        'cache-control': 'private, max-age=31536000, immutable',
        'cross-origin-resource-policy': 'same-origin',
      })
    })

    it('answers 304 to a caller that holds the file', async () => {
      const path = `/v1/acme/artifacts/${shells['1.0.0']?.release}/index.mjs`
      expect((await read(path, null, { 'If-None-Match': `"${sha256('export const tick = 1\n')}"` })).status).toBe(304)
    })

    it('answers a HEAD with the head of the file and opens no stream of it', async () => {
      const before = blobs.opened()
      const answer = await read(`/v1/acme/artifacts/${shells['1.0.0']?.release}/index.mjs`, null, {}, 'HEAD')
      expect({ status: answer.status, length: answer.headers.get('content-length'), opened: blobs.opened() - before }).toEqual({
        status: 200,
        length: '22',
        opened: 0,
      })
    })

    it('answers a blob the release names and the store lacks with 500 blob-missing', async () => {
      const answer = await read(`/v1/acme/artifacts/${shells['lost']?.release}/lost.js`, { key: 'gauge' })
      expect({ status: answer.status, body: answer.body }).toEqual({ status: 500, body: { schema: 1, code: 'blob-missing', member: null } })
    })

    it('refuses a digest of no shape with 400 naming it', async () => {
      expect((await read('/v1/acme/artifacts/ABC/index.mjs')).body).toEqual({ schema: 1, code: 'invalid', member: 'digest' })
    })

    it('refuses a tenant of no shape with 400 naming it', async () => {
      expect((await read(`/v1/Acme/artifacts/${shells['1.0.0']?.release}/index.mjs`)).body).toEqual({
        schema: 1,
        code: 'invalid',
        member: 'tenant',
      })
    })
  })
})
