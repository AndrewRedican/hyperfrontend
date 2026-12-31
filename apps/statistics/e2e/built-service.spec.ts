/**
 * The built service, end to end: built from its own sources by the service executor, sealed with settings whose one issuer is a stand-in
 * that serves its key set on the loopback interface and whose npm and GitHub are fakes served there too, started as the platform starts it
 * under plain Node.js on a SQLite store and a blob directory of its own, sent a size report with a workload token of that issuer, read back
 * through every route and badge, asked round the gateway, stopped with SIGTERM, and started again on the same directory. Every other
 * request carries the gateway's key, as one the gateway forwards does.
 *
 * @module service-statistics/e2e
 */

import type { ChildExit } from '@hyperfrontend/testing/process'
import type { IssuerSettings, StatisticsSettings } from '../src/settings'
import type { BuiltService } from './__test-utils__/build'
import type { ServedIssuer } from './__test-utils__/issuer'
import type { ServiceProcess, Started } from './__test-utils__/process'
import type { ServedUpstream } from './__test-utils__/upstream'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ANALYSER_FORMAT } from '@hyperfrontend/badges/size-report'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { cleanSignalExit, sendSignal } from '@hyperfrontend/testing/process'
import { reportText, tarballIntegrity } from '../src/__test-utils__/report'
import { GATEWAY_SECRET, mainClaims, SETTINGS, SITE } from '../src/__test-utils__/run-statistics'
import { buildWithSettings } from './__test-utils__/build'
import { serveIssuer } from './__test-utils__/issuer'
import { discard, ended, lines, started, startService } from './__test-utils__/process'
import { serveUpstream } from './__test-utils__/upstream'

/** The workspace root: the build reads the service's sources and the toolchain from it, and its copy is written below it. */
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

/** The report the suite uploads: nexus 1.0.0, whose tarball the fake npm holds. */
const REPORT = reportText()

/** The address of nexus's size entries. */
const SIZES = '/v1/sizes/@hyperfrontend/nexus'

/**
 * The settings the suite seals: those of the unit specs, reading npm and GitHub from the fakes and trusting the stand-in issuer.
 *
 * @param upstream - The fakes' addresses.
 * @param issuer - The stand-in issuer.
 * @returns The immutable section.
 */
function settingsFor(upstream: ServedUpstream, issuer: ServedIssuer): StatisticsSettings {
  const ci = SETTINGS.issuers[0] as IssuerSettings
  return {
    ...SETTINGS,
    upstream: { npmRegistry: upstream.npmRegistry, npmDownloads: upstream.npmDownloads, repositoryApi: upstream.repositoryApi },
    issuers: [{ ...ci, issuer: issuer.issuer.issuer, jwksUri: issuer.issuer.jwksUri }],
  }
}

/**
 * Starts the build on a data directory, its schedules turning every half second.
 *
 * @param built - The build.
 * @param data - The data directory.
 * @returns The process.
 */
function startOn(built: BuiltService, data: string): ServiceProcess {
  return startService(built.directory, {
    STATISTICS_DATA_DIR: data,
    STATISTICS_ALLOWED_ORIGINS: SITE,
    STATISTICS_GATEWAY_KEY: GATEWAY_SECRET,
    STATISTICS_COLLECT_EVERY: '500ms',
    STATISTICS_REQUEST_GAP: '0ms',
    STATISTICS_LOG_LEVEL: 'info',
  })
}

/**
 * Waits until a process has written a completed turn of every schedule.
 *
 * @param service - The process.
 * @returns Once it has.
 */
async function settled(service: ServiceProcess): Promise<void> {
  await waitUntil(
    () =>
      ['collect', 'facts', 'repository'].every((name) =>
        lines(service.stdout()).some((line) => line.startsWith(`turn schedule=${name} outcome=completed`))
      ),
    { timeout: 30000, interval: 20 }
  )
}

/**
 * Sends a request as the gateway forwards one: with the gateway's key beside its own headers.
 *
 * @param address - Where the request goes.
 * @param init - Its method, headers and body.
 * @returns What the service answered.
 */
const throughGateway = (
  address: string,
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> } = {}
): Promise<Response> => fetch(address, { ...init, headers: { ...init.headers, 'X-Gateway-Key': GATEWAY_SECRET } })

/**
 * Reads a route as text, as the gateway forwards a read.
 *
 * @param origin - The service's address.
 * @param path - The route's path.
 * @returns The status and the body.
 */
async function read(origin: string, path: string): Promise<{ status: number; text: string }> {
  const response = await throughGateway(`${origin}${path}`)
  return { status: response.status, text: await response.text() }
}

/**
 * The title of an image: what it says, as `label: value`.
 *
 * @param image - The SVG text.
 * @returns What its `<title>` says.
 */
function titleOf(image: string): string | undefined {
  return /<title>([^<]*)<\/title>/.exec(image)?.[1]
}

describe('the built statistics service, sealed with a stand-in issuer and fakes of npm and GitHub', () => {
  let work: ReturnType<typeof createTempDir> | undefined
  let served: ServedIssuer | undefined
  let upstream: ServedUpstream | undefined
  let built: BuiltService
  let data: string
  let service: ServiceProcess | undefined
  let again: ServiceProcess | undefined
  let first: Started
  let written: { status: number; text: string }

  before(async () => {
    mkdirSync(join(ROOT, 'tmp'), { recursive: true })
    work = createTempDir({ parent: join(ROOT, 'tmp'), prefix: 'statistics-e2e-' })
    served = await serveIssuer()
    upstream = await serveUpstream('2026-09-11')
    upstream.npm.versions.set('@hyperfrontend/nexus@1.0.0', {
      dist: { integrity: tarballIntegrity(1), unpackedSize: 971080, fileCount: 56 },
    })
    built = await buildWithSettings(ROOT, work.path, settingsFor(upstream, served))
    data = work.mkdir('data')
    service = startOn(built, data)
    first = await started(service)
    await settled(service)
    const response = await throughGateway(`${first.origin}${SIZES}/1.0.0`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${served.issuer.sign(mainClaims({ jti: 'e2e-1' }))}`, 'Content-Type': 'application/json' },
      body: REPORT,
    })
    written = { status: response.status, text: await response.text() }
  })

  after(async () => {
    await discard(service)
    await discard(again)
    await served?.close()
    await upstream?.close()
    work?.remove()
  })

  describe('while it runs', () => {
    it('boots on the release its build wrote', () => {
      expect(first.release).toBe(built.release)
    })

    it('verifies the workload token against the key set the issuer serves', () => {
      expect(served?.asked()).toBeGreaterThan(0)
    })

    it('stores the report and verifies it against the tarball npm holds', () => {
      expect({ status: written.status, body: parse(written.text) as unknown }).toEqual({
        status: 201,
        body: { schema: 1, state: 'verified' },
      })
    })

    it('serves the report as it was received', async () => {
      expect(await read(first.origin, `${SIZES}/1.0.0`)).toEqual({ status: 200, text: REPORT })
    })

    it('lists the version as verified', async () => {
      const listed = parse((await read(first.origin, SIZES)).text) as { versions: { version: string; state: string; format: number }[] }
      expect(listed.versions.map(({ version, state, format }) => ({ version, state, format }))).toEqual([
        { version: '1.0.0', state: 'verified', format: ANALYSER_FORMAT },
      ])
    })

    it.each([
      ['/v1/badges/@hyperfrontend/nexus/version.svg', 'npm: v1.0.0'],
      ['/v1/badges/@hyperfrontend/nexus/downloads.svg', 'downloads: 30/month'],
      ['/v1/badges/@hyperfrontend/nexus/license.svg', 'license: MIT'],
      ['/v1/badges/@hyperfrontend/nexus/node.svg', 'node: &gt;=18.0.0'],
      ['/v1/badges/@hyperfrontend/nexus/tree-shaking.svg', 'tree shakeable: ✓'],
      ['/v1/badges/@hyperfrontend/nexus/size.svg', 'size: 52.4 kB'],
      ['/v1/badges/@hyperfrontend/nexus/unpacked.svg', 'unpacked: 971 kB'],
      ['/v1/badges/@hyperfrontend/nexus/isomorphic.svg', 'isomorphic: no'],
      ['/v1/repository/badges/stars.svg', 'stars: 12'],
      ['/v1/repository/badges/contributors.svg', 'all contributors: 4'],
      ['/v1/repository/badges/license.svg', 'license: MIT'],
    ])('draws %s', async (path, title) => {
      expect(titleOf((await read(first.origin, path)).text)).toBe(title)
    })

    it('lists the package with its newest verified size', async () => {
      const answer = parse((await read(first.origin, '/v1/packages')).text) as { packages: { package: string; size: unknown }[] }
      expect(answer.packages.find((entry) => entry.package === '@hyperfrontend/nexus')?.size).toEqual({
        version: '1.0.0',
        format: ANALYSER_FORMAT,
        headline: { kind: 'min', entry: '.', bytes: 52418, smallest: null },
      })
    })

    it('lists the version npm published with its time', async () => {
      const answer = parse((await read(first.origin, '/v1/releases')).text) as { packages: { package: string; versions: unknown }[] }
      expect(answer.packages.find((entry) => entry.package === '@hyperfrontend/nexus')?.versions).toEqual([
        { version: '1.0.0', publishedAt: '2026-09-11T09:00:00.000Z' },
      ])
    })

    it('refuses a write whose token a key outside the served set signed', async () => {
      const response = await throughGateway(`${first.origin}${SIZES}/1.0.0`, {
        method: 'PUT',
        headers: { Authorization: 'Bearer not.a.token', 'Content-Type': 'application/json' },
        body: REPORT,
      })
      expect(response.status).toBe(401)
    })

    it('refuses a read that came round the gateway, and still answers the platform its probe', async () => {
      const [asked, probe] = [await fetch(`${first.origin}/v1/downloads`), await fetch(`${first.origin}/healthz`)]
      expect({ read: asked.status, probe: probe.status }).toEqual({ read: 403, probe: 200 })
    })
  })

  describe('stopped by SIGTERM', () => {
    let signalled: ChildExit

    before(async () => {
      signalled = await sendSignal((service as ServiceProcess).child, 'SIGTERM')
      await ended(service as ServiceProcess)
    })

    it('exits cleanly', () => {
      expect(signalled).toEqual(cleanSignalExit('SIGTERM'))
    })

    it('drains: says it stops for the signal, and that it stopped last', () => {
      const written = lines(service?.stdout() ?? '')
      expect({ stopping: written.includes('stopping cause=signal signal=SIGTERM'), last: written.at(-1) }).toEqual({
        stopping: true,
        last: 'stopped',
      })
    })
  })

  describe('started again on the same data directory', () => {
    let size: string
    let report: { status: number; text: string }
    let downloads: number

    before(async () => {
      ;(upstream as ServedUpstream).npm.mode = 'silent'
      again = startOn(built, data)
      const origin = (await started(again)).origin
      size = (await read(origin, '/v1/badges/@hyperfrontend/nexus/size.svg')).text
      report = await read(origin, `${SIZES}/1.0.0`)
      downloads = (await read(origin, '/v1/downloads')).status
      await sendSignal(again.child, 'SIGTERM')
      await ended(again)
    })

    it('draws the size it held', () => {
      expect(titleOf(size)).toBe('size: 52.4 kB')
    })

    it('serves the report it held', () => {
      expect(report).toEqual({ status: 200, text: REPORT })
    })

    it('answers the history it held before collecting anything', () => {
      expect(downloads).toBe(200)
    })
  })
})
