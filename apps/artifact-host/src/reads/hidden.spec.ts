import type { Face } from '../__test-utils__/reads'
import type { Credential, Running } from '../__test-utils__/run'
import type { Shell } from '../__test-utils__/shell'
import type { ArtifactHostSettings } from '../settings'
import { after, before } from 'node:test'
import { memoryBlobStore, memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { faceOf } from '../__test-utils__/reads'
import { runArtifactHost, SETTINGS, TENANT } from '../__test-utils__/run'
import { shellTarball } from '../__test-utils__/shell'
import { pathId, releaseStore } from '../state/store'

/** The specs' tenant as the settings hold it. */
const ACME = SETTINGS.tenants[0] as ArtifactHostSettings['tenants'][number]

/** The specs' settings with nothing of the clock withdrawn, under which its withdrawn version is published. */
const UNWITHDRAWN: ArtifactHostSettings = {
  ...SETTINGS,
  tenants: [{ ...ACME, names: ACME.names.map((name) => ({ ...name, withdrawn: [] })) }, ...SETTINGS.tenants.slice(1)],
}

/** The specs' settings after the clock and the gauge were removed from the specs' tenant. */
const REMOVED: ArtifactHostSettings = {
  ...SETTINGS,
  tenants: [{ ...ACME, names: ACME.names.filter((name) => name.name === 'secret') }, ...SETTINGS.tenants.slice(1)],
}

// note: A digest no release has.
const UNKNOWN_DIGEST = '0'.repeat(64)

describe('the one 404', () => {
  const metadata = memoryMetadataStore()
  const blobs = memoryBlobStore({ maxBytes: 67108864 })
  const shells: Record<string, Shell> = {}
  let running: Running
  let removed: Running
  let unknown: Face

  /**
   * Reads a path as a caller.
   *
   * @param path - What the request asks for, its query included.
   * @param credential - Who reads, nobody when omitted.
   * @param headers - Headers laid over the defaults.
   * @returns What the caller sees.
   */
  const seen = async (path: string, credential: Credential = null, headers: Readonly<Record<string, string>> = {}): Promise<Face> =>
    faceOf(await running.send(path, { credential, headers }))

  before(async () => {
    const early = await runArtifactHost({ settings: UNWITHDRAWN, stores: { metadata, blobs } })
    shells['withdrawn'] = shellTarball({ package: '@acme/clock-shell', version: '0.9.0' })
    await early.publish('clock', '0.9.0', shells['withdrawn'].bytes)
    await early.stop()
    running = await runArtifactHost({ stores: { metadata, blobs } })
    removed = await runArtifactHost({ settings: REMOVED, stores: { metadata, blobs } })
    shells['clock'] = shellTarball({ package: '@acme/clock-shell', version: '1.0.0' })
    shells['secret'] = shellTarball({ package: '@acme/secret-shell', version: '1.0.0' })
    shells['gauge'] = shellTarball({ package: '@acme/gauge-shell', version: '1.0.0' })
    shells['other'] = shellTarball({ package: '@acme/clock-shell', version: '3.0.0' })
    await running.publish('clock', '1.0.0', shells['clock'].bytes)
    await running.publish('secret', '1.0.0', shells['secret'].bytes)
    await running.publish('gauge', '1.0.0', shells['gauge'].bytes)
    await running.publish('clock', '3.0.0', shells['other'].bytes, { token: running.token({ repository_id: '43' }) }, 'other')
    // how: a pointer that names a release whose summary carries another digest, as a publish that never committed leaves after a settings change
    await releaseStore(metadata, TENANT).putPointer('f'.repeat(64), { schema: 1, name: 'clock', version: '1.0.0' }, null)
    // how: a pointer that names a release whose summary was never written, as a publish that crashed before its commit leaves
    await releaseStore(metadata, TENANT).putPointer('d'.repeat(64), { schema: 1, name: 'clock', version: '7.7.7' }, null)
    // how: a path document filed under one path's id that holds another path, which only a collision of SHA-256 could write
    const planted = await releaseStore(metadata, TENANT).pathDocument((shells['clock'] as Shell).release, 'index.mjs')
    await metadata.put(
      TENANT,
      'paths',
      pathId((shells['clock'] as Shell).release, 'planted.js'),
      planted as NonNullable<typeof planted>,
      null
    )
    unknown = await seen('/nothing')
  })

  after(async () => {
    await running.stop()
    await removed.stop()
  })

  it('answers the kernel 404 to a path no route knows', () => {
    expect(unknown).toEqual(expect.objectContaining({ status: 404 }))
  })

  it.each([
    ['an unknown tenant', () => '/v1/nowhere/releases/clock', null],
    ['an unknown tenant by digest', () => `/v1/nowhere/artifacts/${shells['clock']?.release}/index.mjs`, null],
    ['an unknown name', () => '/v1/acme/releases/nothing', null],
    ['an unknown name to select from', () => '/v1/acme/select/nothing?range=1', null],
    ['an unknown version', () => '/v1/acme/releases/clock/9.9.9/manifest', null],
    ['an unknown digest', () => `/v1/acme/artifacts/${UNKNOWN_DIGEST}/index.mjs`, null],
    ['an unknown path in a known release', () => `/v1/acme/artifacts/${shells['clock']?.release}/nothing.js`, null],
    ['a path that is a member of every object', () => `/v1/acme/artifacts/${shells['clock']?.release}/constructor`, null],
    ['a path that names the prototype', () => `/v1/acme/artifacts/${shells['clock']?.release}/__proto__`, null],
    ['a path that names a method of every object', () => `/v1/acme/artifacts/${shells['clock']?.release}/hasOwnProperty`, null],
    ['a path whose document holds another path', () => `/v1/acme/artifacts/${shells['clock']?.release}/planted.js`, null],
    ['a digest whose pointer names a release of another digest', () => `/v1/acme/artifacts/${'f'.repeat(64)}/index.mjs`, null],
    ['a digest whose pointer names a release never committed', () => `/v1/acme/artifacts/${'d'.repeat(64)}/index.mjs`, null],
    ['a release of another tenant by its digest', () => `/v1/acme/artifacts/${shells['other']?.release}/index.mjs`, null],
    ['a withdrawn release by version', () => '/v1/acme/releases/clock/0.9.0/tarball', null],
    ['a withdrawn release by digest', () => `/v1/acme/artifacts/${shells['withdrawn']?.release}/index.mjs`, null],
    ['a withdrawn release to select', () => '/v1/acme/select/clock?range=%5E0.9.0', null],
    ['a private release to nobody', () => '/v1/acme/releases/secret/1.0.0/manifest', null],
    ['a private release by digest to nobody', () => `/v1/acme/artifacts/${shells['secret']?.release}/index.mjs`, null],
    ['a name of private releases listed to nobody', () => '/v1/acme/releases/secret', null],
    ['a name of private releases to select from for nobody', () => '/v1/acme/select/secret?range=1', null],
    ['a private release to a caller of another tenant', () => '/v1/acme/releases/secret/1.0.0/manifest', { key: 'elsewhere' } as const],
    ['a private release to a reader of another name', () => '/v1/acme/releases/secret/1.0.0/manifest', { key: 'gauge' } as const],
    [
      'a private release by digest to a reader of another name',
      () => `/v1/acme/artifacts/${shells['secret']?.release}/index.mjs`,
      { key: 'gauge' } as const,
    ],
  ])('answers %s with the same bytes', async (_name, path, credential) => {
    expect(await seen(path(), credential)).toEqual(unknown)
  })

  it.each([
    ['by name', () => '/v1/acme/releases/clock/1.0.0/manifest', null],
    ['by digest', () => `/v1/acme/artifacts/${shells['clock']?.release}/index.mjs`, null],
    ['to its reader', () => '/v1/acme/releases/gauge/1.0.0/manifest', { key: 'gauge' } as const],
    ['to its reader by digest', () => `/v1/acme/artifacts/${shells['gauge']?.release}/index.mjs`, { key: 'gauge' } as const],
    ['listed', () => '/v1/acme/releases/clock', null],
  ])('answers a release whose name was removed from the settings %s with the same bytes', async (_name, path, credential) => {
    expect(faceOf(await removed.send(path(), { credential }))).toEqual(unknown)
  })

  it('serves the releases of a name that is still in the settings after another was removed', async () => {
    expect((await removed.send('/v1/acme/releases/secret/1.0.0/manifest', { credential: { key: 'reader' } })).status).toBe(200)
  })

  it('answers a private release a caller holds the tag of with the 404 when the caller may not read it', async () => {
    expect(await seen('/v1/acme/releases/secret/1.0.0/manifest', null, { 'If-None-Match': `"${shells['secret']?.release}"` })).toEqual(
      unknown
    )
  })

  it('answers 304 to a reader of the private release who holds its tag', async () => {
    const answer = await running.send('/v1/acme/releases/secret/1.0.0/manifest', {
      credential: { key: 'reader' },
      headers: { 'If-None-Match': `"${shells['secret']?.release}"` },
    })
    expect(answer.status).toBe(304)
  })

  it('answers a malformed range on an unknown name with the bytes it answers on a readable one', async () => {
    expect(await seen('/v1/acme/select/nothing?range=1.2.3-alpha')).toEqual(await seen('/v1/acme/select/clock?range=1.2.3-alpha'))
  })

  it.each([
    ['a key no settings name', { 'X-Api-Key': 'a-key-no-setting-names-of-32-characters!' }],
    ['a token no issuer signed', { Authorization: 'Bearer not.a.token' }],
  ])('answers a read with %s with the kernel 401', async (_name, headers) => {
    expect((await running.send('/v1/acme/releases/clock', { headers })).status).toBe(401)
  })
})
