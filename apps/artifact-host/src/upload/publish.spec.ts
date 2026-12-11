import type { RawUpload } from '../__test-utils__/raw'
import type { Running } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { promiseAll, promiseRace } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { rawUpload } from '../__test-utils__/raw'
import { faceOf } from '../__test-utils__/reads'
import { runArtifactHost, SETTINGS, TENANT } from '../__test-utils__/run'
import { shellTarball } from '../__test-utils__/shell'

/**
 * Writes a shell of the clock name.
 *
 * @param version - Its version.
 * @param files - Files laid over the shell's own.
 * @returns The shell.
 */
function clock(version: string, files: Readonly<Record<string, string>> = {}): ReturnType<typeof shellTarball> {
  return shellTarball({ package: '@acme/clock-shell', version, files })
}

// why: the wait only ends a hang: the service learns of a cut body on a later turn of its loop, however long a loaded machine takes to reach it
const FREED_WAIT_MS = 10000

/**
 * Begins an upload of the clock name and leaves its body open after the first 10 bytes, so it holds the publish slot if it is given it.
 *
 * @param origin - The service's address.
 * @param version - The version it publishes.
 * @param body - The whole body, whose length the upload declares.
 * @returns The upload.
 */
function begin(origin: string, version: string, body: Uint8Array): RawUpload {
  const upload = rawUpload(origin, `/v1/${TENANT}/releases/clock/${version}`, {
    'Content-Type': 'application/gzip',
    'Content-Length': `${body.length}`,
    'X-Api-Key': 'a-publishing-key-of-at-least-32-characters',
  })
  upload.request.write(body.subarray(0, 10))
  return upload
}

describe('a publish, in the order of its checks', () => {
  let running: Running

  before(async () => {
    // why: this suite sends more publishes with one key than a minute of the deployed count allows
    running = await runArtifactHost({
      settings: { ...SETTINGS, publishLimits: { perCredential: { limit: 1000, perMs: 60000 }, perName: { limit: 1000, perMs: 3600000 } } },
    })
  })

  after(async () => {
    await running.stop()
  })

  it('answers 401 with the bearer challenge to a request without a credential', async () => {
    const answer = await running.publish('clock', '1.0.0', clock('1.0.0').bytes, null)
    expect({ status: answer.status, challenge: answer.headers.get('www-authenticate') }).toEqual({ status: 401, challenge: 'Bearer' })
  })

  it('answers 401 to a token of another audience', async () => {
    const answer = await running.publish('clock', '1.0.0', clock('1.0.0').bytes, { token: running.token({ aud: 'run-state' }) })
    expect(answer.status).toBe(401)
  })

  it('answers 403 to a caller whose role does not publish', async () => {
    expect((await running.publish('secret', '1.0.0', clock('1.0.0').bytes, { key: 'reader' })).status).toBe(403)
  })

  it.each([
    ['a tenant', 'Acme', 'clock', '1.0.0', 'tenant'],
    ['a name', 'acme', '-clock', '1.0.0', 'name'],
    ['a version with build metadata', 'acme', 'clock', '1.0.0+b', 'version'],
    ['a version with a number of 16 digits', 'acme', 'clock', '1000000000000000.0.0', 'version'],
    ['a version with a leading zero', 'acme', 'clock', '01.0.0', 'version'],
  ])('answers 400 invalid to %s that fails its shape', async (_name, tenant, name, version, member) => {
    const answer = await running.publish(name, version, clock('1.0.0').bytes, { key: 'local' }, tenant)
    expect({ status: answer.status, body: answer.body }).toEqual({ status: 400, body: { schema: 1, code: 'invalid', member } })
  })

  it('answers one 403 for a name that does not exist and a name the caller is not listed for', async () => {
    const missing = await running.publish('nothing', '1.0.0', clock('1.0.0').bytes)
    const unlisted = await running.publish('secret', '1.0.0', clock('1.0.0').bytes, { token: running.token() })
    expect(faceOf(unlisted)).toEqual({ ...faceOf(missing), status: 403 })
  })

  it('answers 403 to a caller of another tenant listed by name only in that tenant', async () => {
    const answer = await running.publish('clock', '1.0.0', clock('1.0.0').bytes, { token: running.token({ repository_id: '43' }) })
    expect(answer.body).toEqual({ schema: 1, code: 'forbidden', member: null })
  })

  it('answers 403 to a tenant the settings do not hold', async () => {
    expect((await running.publish('clock', '1.0.0', clock('1.0.0').bytes, { key: 'local' }, 'nowhere')).status).toBe(403)
  })

  it('answers 409 release-withdrawn to a version the name withdrew', async () => {
    expect((await running.publish('clock', '0.9.0', clock('0.9.0').bytes)).body).toEqual({
      schema: 1,
      code: 'release-withdrawn',
      member: null,
    })
  })

  it.each([['application/octet-stream'], ['application/gzip; charset=binary'], ['application/x-gzip']])(
    'answers 415 media-type to a body sent as %s',
    async (type) => {
      const answer = await running.send(`/v1/${TENANT}/releases/clock/1.0.0`, {
        method: 'PUT',
        credential: { key: 'local' },
        body: clock('1.0.0').bytes,
        headers: { 'Content-Type': type },
      })
      expect(answer.body).toEqual({ schema: 1, code: 'media-type', member: null })
    }
  )

  it('answers 411 length-required to a body without a declared length', async () => {
    const upload = rawUpload(running.origin, `/v1/${TENANT}/releases/clock/1.0.0`, {
      'Content-Type': 'application/gzip',
      'Transfer-Encoding': 'chunked',
      'X-Api-Key': 'a-publishing-key-of-at-least-32-characters',
    })
    upload.request.end()
    expect((await upload.answer).status).toBe(411)
  })

  it('answers 413 tarball-too-large to a declared length past 16 MiB, before it reads the body', async () => {
    const upload = rawUpload(running.origin, `/v1/${TENANT}/releases/clock/1.0.0`, {
      'Content-Type': 'application/gzip',
      'Content-Length': '16777217',
      'X-Api-Key': 'a-publishing-key-of-at-least-32-characters',
    })
    const answer = await upload.answer
    upload.request.destroy()
    expect({ status: answer.status, body: answer.body }).toEqual({
      status: 413,
      body: '{"schema":1,"code":"tarball-too-large","member":"tarball"}',
    })
  })

  it('answers 422 with the code of the verification that refused the upload', async () => {
    const answer = await running.publish('clock', '1.0.0', shellTarball({ package: '@acme/other-shell', version: '1.0.0' }).bytes)
    expect(answer.body).toEqual({ schema: 1, code: 'manifest-name', member: 'name' })
  })

  it('answers 201 to a first publish with the release, its tarball and its count of files and bytes', async () => {
    const shell = clock('1.0.0')
    const answer = await running.publish('clock', '1.0.0', shell.bytes)
    expect({ status: answer.status, body: answer.body, cache: answer.headers.get('cache-control') }).toEqual({
      status: 201,
      body: {
        schema: 1,
        applied: true,
        name: 'clock',
        package: '@acme/clock-shell',
        version: '1.0.0',
        release: shell.release,
        tarball: shell.tarball,
        files: 3,
        bytes: 141,
      },
      cache: 'no-store',
    })
  })

  it('answers 200 with applied false to the same upload again', async () => {
    const answer = await running.publish('clock', '1.0.0', clock('1.0.0').bytes)
    expect({ status: answer.status, applied: (answer.body as { applied: boolean }).applied }).toEqual({ status: 200, applied: false })
  })

  it('answers 409 release-differs to another manifest at a held version', async () => {
    const answer = await running.publish('clock', '1.0.0', clock('1.0.0', { 'README.md': '# changed\n' }).bytes)
    expect(answer.body).toEqual({ schema: 1, code: 'release-differs', member: null })
  })

  it('answers the held tarball to the same manifest packed into other bytes, and keeps the first', async () => {
    const shell = clock('1.0.0')
    const repacked = Buffer.from(shell.bytes)
    // how: the gzip header's operating system byte is not read, so another platform's pack can differ there alone
    repacked[9] = 3
    const answer = await running.publish('clock', '1.0.0', repacked)
    const served = await running.send(`/v1/${TENANT}/releases/clock/1.0.0/tarball`)
    expect({ tarball: (answer.body as { tarball: string }).tarball, served: served.bytes.equals(Buffer.from(shell.bytes)) }).toEqual({
      tarball: shell.tarball,
      served: true,
    })
  })

  it('answers 409 name-full to a name that holds 1,000 releases', async () => {
    const full = await runArtifactHost()
    for (let index = 0; index < 1000; index++) {
      const summary = { schema: 1, version: `0.0.${index}`, package: '@acme/clock-shell', release: '0'.repeat(64), tarball: '0'.repeat(64) }
      await full.stores.metadata.put(
        TENANT,
        'releases',
        `clock/0.0.${index}`,
        { ...summary, visibility: 'public', files: 1, bytes: 1, manifestSize: 1, tarballSize: 1, receivedAt: 0 },
        null
      )
    }
    const answer = await full.publish('clock', '1.0.0', clock('1.0.0').bytes)
    await full.stop()
    expect(answer.body).toEqual({ schema: 1, code: 'name-full', member: null })
  })
})

describe('a publish, held to the volume and the slot', () => {
  it('answers 507 volume-full when the volume has less than 256 MiB free', async () => {
    const running = await runArtifactHost({ freeBytes: () => 268435455 })
    const answer = await running.publish('clock', '1.0.0', clock('1.0.0').bytes)
    await running.stop()
    expect(answer.body).toEqual({ schema: 1, code: 'volume-full', member: null })
  })

  it('reads the free bytes of the data directory from the file system by default', async () => {
    const running = await runArtifactHost({ freeBytes: null, env: { ARTIFACT_HOST_DATA_DIR: process.cwd() } })
    const answer = await running.publish('clock', '1.0.0', clock('1.0.0').bytes)
    await running.stop()
    expect(answer.status).toBe(201)
  })

  it('answers 503 busy with Retry-After to a publish while another holds the slot', async () => {
    const running = await runArtifactHost()
    const bodies = ['1.0.0', '1.1.0'].map((version) => ({ version, bytes: clock(version).bytes }))
    // why: whichever of two open uploads arrives first holds the slot until its body ends, so the other is refused for it whatever their order
    const uploads = bodies.map(({ version, bytes }) => begin(running.origin, version, bytes))
    const busy = await promiseRace(uploads.map((upload) => upload.answer))
    uploads.forEach((upload, index) => upload.request.end(bodies[index]?.bytes.subarray(10)))
    const statuses = (await promiseAll(uploads.map((upload) => upload.answer))).map((answer) => answer.status)
    await running.stop()
    expect({ busy: busy.status, retry: busy.headers['retry-after'], holder: statuses.filter((status) => status !== 503) }).toEqual({
      busy: 503,
      retry: '5',
      holder: [201],
    })
  })

  it('frees the slot when a body is cut short', async () => {
    const running = await runArtifactHost()
    // why: of two open uploads one holds the slot and the other is refused for it, so the refusal tells that the slot is held before its holder is cut
    const uploads = ['1.0.0', '1.1.0'].map((version) => begin(running.origin, version, Buffer.alloc(1000)))
    const refused = await promiseRace(uploads.map((upload) => upload.answer))
    uploads.forEach((upload) => upload.request.destroy())
    const answer = await waitUntil(
      async () => {
        const published = await running.publish('clock', '1.0.0', clock('1.0.0').bytes)
        return published.status === 503 ? undefined : published
      },
      { timeout: FREED_WAIT_MS }
    )
    await running.stop()
    expect({ held: refused.status, freed: answer.status }).toEqual({ held: 503, freed: 201 })
  })
})

describe('a publish, for a moved package', () => {
  // note: the settings after a reviewed change that gave the clock's package to the gauge name
  const MOVED = {
    ...SETTINGS,
    tenants: SETTINGS.tenants.map((tenant) =>
      tenant.tenant !== TENANT
        ? tenant
        : {
            ...tenant,
            names: tenant.names.map((name) =>
              name.name === 'clock'
                ? { ...name, package: '@acme/old-clock-shell' }
                : name.name === 'gauge'
                  ? { ...name, package: '@acme/clock-shell', visibility: 'public' as const }
                  : name
            ),
          }
    ),
  }

  it('answers 409 release-elsewhere to another name publishing a digest a release of the tenant holds', async () => {
    const first = await runArtifactHost()
    await first.publish('clock', '1.0.0', clock('1.0.0').bytes)
    await first.stop()
    const moved = await runArtifactHost({ settings: MOVED, stores: first.stores })
    const answer = await moved.publish('gauge', '1.0.0', clock('1.0.0').bytes)
    await moved.stop()
    expect(answer.body).toEqual({ schema: 1, code: 'release-elsewhere', member: null })
  })

  it('publishes a version the old name does not hold under the new name', async () => {
    const first = await runArtifactHost()
    await first.publish('clock', '1.0.0', clock('1.0.0').bytes)
    await first.stop()
    const moved = await runArtifactHost({ settings: MOVED, stores: first.stores })
    const answer = await moved.publish('gauge', '1.1.0', clock('1.1.0').bytes)
    await moved.stop()
    expect(answer.status).toBe(201)
  })

  it('replaces a pointer that names a release whose publish never committed, and serves the release by its digest', async () => {
    const moved = await runArtifactHost({ settings: MOVED })
    const shell = clock('1.0.0')
    await moved.stores.metadata.put(TENANT, 'digests', shell.release, { schema: 1, name: 'clock', version: '1.0.0' }, null)
    const answer = await moved.publish('gauge', '1.0.0', shell.bytes)
    const served = await moved.send(`/v1/${TENANT}/artifacts/${shell.release}/index.mjs`)
    await moved.stop()
    expect({ published: answer.status, served: served.status }).toEqual({ published: 201, served: 200 })
  })
})
