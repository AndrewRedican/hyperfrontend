import type { FakeNpm } from '../__test-utils__/fake-npm'
import type { RunningStatistics } from '../__test-utils__/run-statistics'
import { ANALYSER_FORMAT } from '@hyperfrontend/badges/size-report'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { createFakeNpm } from '../__test-utils__/fake-npm'
import { reportText, tarballIntegrity } from '../__test-utils__/report'
import { memoryStores, whileRunning } from '../__test-utils__/run-statistics'
import { TENANT } from '../state/documents'
import { SIZES } from './model'

const NEXUS = '/v1/sizes/@hyperfrontend/nexus'

/** What a request answered. */
interface Answered {
  /** The status. */
  readonly status: number
  /** The headers. */
  readonly headers: Headers
  /** The body as text. */
  readonly text: string
}

/** What a request carries beside its method and path. */
interface SendOptions {
  /** The bearer token, where one is sent. */
  readonly token?: string
  /** The JSON body, where one is sent. */
  readonly body?: string
  /** Further headers. */
  readonly headers?: Record<string, string>
}

/**
 * Sends a request to a running service.
 *
 * @param running - The service.
 * @param method - The request's method.
 * @param path - The request's path and query.
 * @param options - The token, the body and the headers, each where given.
 * @returns What it answered.
 */
async function send(running: RunningStatistics, method: string, path: string, options: SendOptions = {}): Promise<Answered> {
  const response = await fetch(new URL(path, running.origin), {
    method,
    headers: {
      ...(options.token === undefined ? {} : { Authorization: `Bearer ${options.token}` }),
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
    ...(options.body === undefined ? {} : { body: options.body }),
  })
  return { status: response.status, headers: response.headers, text: await response.text() }
}

/**
 * A fake npm that knows nexus 1.0.0, its tarball of the integrity given.
 *
 * @param integrity - The tarball's integrity; that of seed 1 when omitted.
 * @returns The fake.
 */
function npmKnowing(integrity = tarballIntegrity(1)): FakeNpm {
  const npm = createFakeNpm('2026-09-11')
  npm.versions.set('@hyperfrontend/nexus@1.0.0', { dist: { integrity, unpackedSize: 971080, fileCount: 56 } })
  return npm
}

describe('the size writes, refused', () => {
  it.each([
    ['no token', undefined],
    ['a token of another ref', { ref: 'refs/heads/other' }],
  ])('answers 401 to a write with %s, before a byte of its body is read', async (_case, claims) => {
    const status = await whileRunning(npmKnowing(), {}, async (running) => {
      const token = claims === undefined ? undefined : running.token(claims)
      return (await send(running, 'PUT', `${NEXUS}/1.0.0`, { token, body: 'x'.repeat(9 * 1024 * 1024) })).status
    })
    expect(status).toBe(401)
  })

  it.each([
    ['a package the settings do not track', '/v1/sizes/@acme/app/1.0.0', 404],
    ['a version of another shape', `${NEXUS}/latest`, 400],
    ['a failure of a version of another shape', `${NEXUS}/latest/failure`, 400],
  ])('refuses %s', async (_case, path, expected) => {
    const status = await whileRunning(
      npmKnowing(),
      {},
      async (running) => (await send(running, 'PUT', path, { token: running.token(), body: reportText() })).status
    )
    expect(status).toBe(expected)
  })

  it('answers 413 to a report over 8 MiB', async () => {
    const status = await whileRunning(npmKnowing(), {}, async (running) => {
      return (await send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body: 'x'.repeat(8 * 1024 * 1024 + 1) })).status
    })
    expect(status).toBe(413)
  })

  it('answers 422 format-unknown to a report above the analyser', async () => {
    const answered = await whileRunning(npmKnowing(), {}, (running) =>
      send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body: reportText({ format: ANALYSER_FORMAT + 1 }) })
    )
    expect({ status: answered.status, body: JSON.parse(answered.text) as unknown }).toEqual({
      status: 422,
      body: { error: 'format-unknown', member: null },
    })
  })
})

describe('a report written, then read', () => {
  it('answers 201 and the state npm confirmed', async () => {
    const answered = await whileRunning(npmKnowing(), {}, (running) =>
      send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body: reportText() })
    )
    expect({ status: answered.status, body: answered.text, cache: answered.headers.get('cache-control') }).toEqual({
      status: 201,
      body: stringify({ schema: 1, state: 'verified' }),
      cache: 'no-store',
    })
  })

  it('serves the verified report as it was received, kept a day under its digest', async () => {
    const body = reportText()
    const answered = await whileRunning(npmKnowing(), {}, async (running) => {
      await send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body })
      return send(running, 'GET', `${NEXUS}/1.0.0`)
    })
    expect({ text: answered.text, cache: answered.headers.get('cache-control'), tag: answered.headers.get('etag') }).toEqual({
      text: body,
      cache: 'public, max-age=86400',
      tag: expect.stringMatching(/^"[0-9a-f]{64}"$/),
    })
  })

  it('answers 304 to a read that holds the digest', async () => {
    const status = await whileRunning(npmKnowing(), {}, async (running) => {
      await send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body: reportText() })
      const tag = (await send(running, 'GET', `${NEXUS}/1.0.0`)).headers.get('etag') as string
      return (await send(running, 'GET', `${NEXUS}/1.0.0`, { headers: { 'If-None-Match': tag } })).status
    })
    expect(status).toBe(304)
  })

  it('lists the version with its figures and the time npm published it', async () => {
    const listed = await whileRunning(npmKnowing(), {}, async (running) => {
      await waitUntil(() => running.turns.some((line) => line.startsWith('turn schedule=facts outcome=completed')), {
        timeout: 10000,
        interval: 5,
      })
      await send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body: reportText() })
      return JSON.parse((await send(running, 'GET', NEXUS)).text) as unknown
    })
    expect(listed).toEqual({
      schema: 1,
      versions: [
        {
          version: '1.0.0',
          format: ANALYSER_FORMAT,
          state: 'verified',
          reason: null,
          publishedAt: '2026-09-11T09:00:00.000Z',
          headline: { kind: 'min', entry: '.', bytes: 52418, smallest: null },
          packed: 216683,
          unpacked: 971080,
          files: 2,
          npm: { unpackedSize: 971080, fileCount: 56 },
        },
      ],
    })
  })

  it('lists no version of a package nothing was written for', async () => {
    const text = await whileRunning(npmKnowing(), {}, async (running) => (await send(running, 'GET', NEXUS)).text)
    expect(text).toBe(stringify({ schema: 1, versions: [] }))
  })

  it('answers 404 to the list of a package the settings do not track', async () => {
    expect(await whileRunning(npmKnowing(), {}, async (running) => (await send(running, 'GET', '/v1/sizes/@acme/app')).status)).toBe(404)
  })

  it('draws the size badge from the newest verified report', async () => {
    const image = await whileRunning(npmKnowing(), {}, async (running) => {
      await send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body: reportText() })
      return (await send(running, 'GET', '/v1/badges/@hyperfrontend/nexus/size.svg')).text
    })
    expect(image).toContain('<title>size: 52.4 kB</title>')
  })

  it('draws the size badge of a package of several entries from the smallest to the largest', async () => {
    const image = await whileRunning(npmKnowing(), {}, async (running) => {
      await send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body: reportText({ smallest: 715 }) })
      return (await send(running, 'GET', '/v1/badges/@hyperfrontend/nexus/size.svg')).text
    })
    expect(image).toContain('<title>size: 715 B–52.4 kB</title>')
  })

  it('draws the unpacked size badge from the newest verified report', async () => {
    const image = await whileRunning(npmKnowing(), {}, async (running) => {
      await send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body: reportText() })
      return (await send(running, 'GET', '/v1/badges/@hyperfrontend/nexus/unpacked.svg')).text
    })
    expect(image).toContain('<title>unpacked: 971 kB</title>')
  })

  it('lists the newest verified report among the packages', async () => {
    const size = await whileRunning(npmKnowing(), {}, async (running) => {
      await send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body: reportText() })
      const answer = JSON.parse((await send(running, 'GET', '/v1/packages')).text) as { packages: { package: string; size: unknown }[] }
      return answer.packages.find((entry) => entry.package === '@hyperfrontend/nexus')?.size
    })
    expect(size).toEqual({ version: '1.0.0', format: ANALYSER_FORMAT, headline: { kind: 'min', entry: '.', bytes: 52418, smallest: null } })
  })

  it('answers 404 to a read of a report npm has not confirmed', async () => {
    const npm = createFakeNpm('2026-09-11')
    const status = await whileRunning(npm, {}, async (running) => {
      await send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body: reportText() })
      return (await send(running, 'GET', `${NEXUS}/1.0.0`)).status
    })
    expect(status).toBe(404)
  })

  it('answers 404 to a read of a verified report whose bytes the volume lost', async () => {
    const stores = memoryStores()
    const status = await whileRunning(npmKnowing(), { stores }, async (running) => {
      await send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body: reportText() })
      for (const digest of stores.blobs.digests()) await stores.blobs.remove(digest)
      return (await send(running, 'GET', `${NEXUS}/1.0.0`)).status
    })
    expect(status).toBe(404)
  })

  it('counts reads of a report apart, at their own rate', async () => {
    const statuses = await whileRunning(npmKnowing(), { env: { STATISTICS_REPORT_READS_PER_MINUTE: '1' } }, async (running) => {
      await send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body: reportText() })
      return [
        (await send(running, 'GET', `${NEXUS}/1.0.0`)).status,
        (await send(running, 'GET', `${NEXUS}/1.0.0`)).status,
        (await send(running, 'GET', NEXUS)).status,
      ]
    })
    expect(statuses).toEqual([200, 429, 200])
  })
})

describe('a report npm confirms later', () => {
  it('is verified by the hourly facts turn once npm knows its tarball', async () => {
    const npm = createFakeNpm('2026-09-11')
    const line = await whileRunning(npm, {}, async (running) => {
      await send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body: reportText() })
      npm.versions.set('@hyperfrontend/nexus@1.0.0', { dist: { integrity: tarballIntegrity(1) } })
      return waitUntil(() => running.turns.find((entry) => entry.includes('schedule=facts') && entry.includes('verified=1')), {
        timeout: 10000,
        interval: 5,
      })
    })
    expect(line).toMatch(/ verified=1 blobs=\d+\n$/)
  })
})

describe('a failure written', () => {
  it('answers 201 and lists the version as failed with its reason', async () => {
    const seen = await whileRunning(npmKnowing(), {}, async (running) => {
      const body = stringify({ schema: 1, format: ANALYSER_FORMAT, reason: 'analyser-error', detail: 'rollup threw' })
      const written = await send(running, 'PUT', `${NEXUS}/1.0.0/failure`, { token: running.token(), body })
      const listed = JSON.parse((await send(running, 'GET', NEXUS)).text) as { versions: { state: string; reason: string }[] }
      return { status: written.status, state: listed.versions[0]?.state, reason: listed.versions[0]?.reason }
    })
    expect(seen).toEqual({ status: 201, state: 'failed', reason: 'analyser-error' })
  })

  it('answers 409 version-unknown for a version npm does not know', async () => {
    const status = await whileRunning(createFakeNpm('2026-09-11'), {}, async (running) => {
      const body = stringify({ schema: 1, format: ANALYSER_FORMAT, reason: 'analyser-error', detail: 'rollup threw' })
      return (await send(running, 'PUT', `${NEXUS}/1.0.0/failure`, { token: running.token(), body })).status
    })
    expect(status).toBe(409)
  })
})

describe('the size entries on a volume', () => {
  it('draws the size badge from what it read at boot', async () => {
    const stores = memoryStores()
    await whileRunning(npmKnowing(), { stores }, (running) =>
      send(running, 'PUT', `${NEXUS}/1.0.0`, { token: running.token(), body: reportText() })
    )
    const npm = npmKnowing()
    npm.mode = 'silent'
    const image = await whileRunning(
      npm,
      { stores },
      async (running) => (await send(running, 'GET', '/v1/badges/@hyperfrontend/nexus/size.svg')).text
    )
    expect(image).toContain('<title>size: 52.4 kB</title>')
  })

  it('draws one figure from a verified entry of format 1, whose headline names no smallest entry', async () => {
    const stores = memoryStores()
    const entry = {
      format: 1,
      state: 'verified',
      blob: 'c'.repeat(64),
      integrity: tarballIntegrity(1),
      headline: { kind: 'min', entry: '.', bytes: 715 },
      packed: 838676,
      unpacked: 3241187,
      files: 114,
      npm: null,
      reason: null,
      detail: null,
      receivedAt: 'then',
    }
    await stores.metadata.put(TENANT, SIZES, '@hyperfrontend/nexus/0.9.0', entry, null)
    const npm = npmKnowing()
    npm.mode = 'silent'
    const image = await whileRunning(
      npm,
      { stores },
      async (running) => (await send(running, 'GET', '/v1/badges/@hyperfrontend/nexus/size.svg')).text
    )
    expect(image).toContain('<title>size: 715 B</title>')
  })

  it('lists a version npm has given no time for with none', async () => {
    const stores = memoryStores()
    const entry = {
      format: 1,
      state: 'failed',
      blob: null,
      integrity: null,
      headline: null,
      packed: null,
      unpacked: null,
      files: null,
      npm: null,
      reason: 'analyser-error',
      detail: 'x',
      receivedAt: 'then',
    }
    await stores.metadata.put(TENANT, SIZES, '@hyperfrontend/nexus/0.9.0', entry, null)
    const npm = createFakeNpm('2026-09-11')
    npm.mode = 'silent'
    const listed = await whileRunning(
      npm,
      { stores },
      async (running) => JSON.parse((await send(running, 'GET', NEXUS)).text) as { versions: { publishedAt: unknown }[] }
    )
    expect(listed.versions.map((version) => version.publishedAt)).toEqual([null])
  })

  it('leaves out at boot an entry of a package the settings no longer track', async () => {
    const stores = memoryStores()
    await stores.metadata.put(TENANT, SIZES, '@hyperfrontend/retired/1.0.0', { state: 'verified' }, null)
    const npm = createFakeNpm('2026-09-11')
    npm.mode = 'silent'
    const status = await whileRunning(
      npm,
      { stores },
      async (running) => (await send(running, 'GET', '/v1/sizes/@hyperfrontend/retired')).status
    )
    expect(status).toBe(404)
  })
})
