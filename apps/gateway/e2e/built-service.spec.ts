/**
 * The built gateway, end to end: the gateway and the run-state service each built from their own sources by the service executor and
 * started as the platform starts them under plain Node.js, the gateway in front of run-state and of a stand-in for the statistics service,
 * read through the gateway and with the gateway's key in hand to compare the answers byte for byte, sent an upload the service refuses,
 * read through by two clients that run-state counts apart, read round the gateway, which run-state refuses, read past the statistics
 * budget while a keyed write still lands, asked for a host it does not know, and stopped with SIGTERM.
 *
 * @module service-gateway/e2e
 */

import type { ServiceHandle } from '@hyperfrontend/server'
import type { ChildExit } from '@hyperfrontend/testing/process'
import type { BuiltService } from './__test-utils__/build'
import type { Answer } from './__test-utils__/http'
import type { ServiceProcess, Started } from './__test-utils__/process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { jsonResponse, startService as startStandIn } from '@hyperfrontend/server'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { cleanSignalExit, sendSignal } from '@hyperfrontend/testing/process'
import { buildService } from './__test-utils__/build'
import { send } from './__test-utils__/http'
import { discard, ended, lines, started, startService } from './__test-utils__/process'

/** The workspace root: the builds read the services' sources and the toolchain from it, and their copies are written below it. */
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

/** The host a request for run-state names. */
const RUNS_HOST = 'runs.example'

/** The host a request for statistics names. */
const STATS_HOST = 'stats.example'

/** The tenant the built run-state lets anyone read, as it is deployed. */
const TENANT = 'hyperfrontend'

/** The key the gateway sends run-state, and run-state knows it by. */
const RUNS_KEY = 'a-gateway-key-of-run-state-of-32-characters'

/** How many reads run-state allows one address a minute: more than the other tests make from the suite's own address. */
const READS_PER_MINUTE = 5

/** The bytes of answers the gateway lets the statistics stand-in send an hour, and the size of the one large answer it gives. */
const STATS_BUDGET = 65536

/**
 * Picks what a client reads of an answer: the status, the headers that describe the body and how long it may be kept, and the body.
 *
 * @param answer - What came back.
 * @returns The parts two answers to one request must share.
 */
const comparable = (answer: Answer): Record<string, unknown> => ({
  status: answer.status,
  type: answer.headers['content-type'],
  cache: answer.headers['cache-control'],
  tag: answer.headers['etag'],
  cors: answer.headers['access-control-allow-origin'],
  body: answer.body.toString('base64'),
})

describe('the built gateway in front of the built run-state service', () => {
  let work: ReturnType<typeof createTempDir> | undefined
  let built: BuiltService
  let runState: ServiceProcess | undefined
  let gateway: ServiceProcess | undefined
  let statistics: ServiceHandle | undefined
  let runs: Started
  let front: Started

  before(async () => {
    mkdirSync(join(ROOT, 'tmp'), { recursive: true })
    work = createTempDir({ parent: join(ROOT, 'tmp'), prefix: 'gateway-e2e-' })
    built = await buildService(ROOT, { name: 'service-gateway', root: join('apps', 'gateway') }, join(work.path, 'gateway'))
    const runStateBuild = await buildService(
      ROOT,
      { name: 'service-run-state', root: join('apps', 'run-state') },
      join(work.path, 'run-state')
    )
    // why: run-state allows each address five reads, so a read counted against the gateway's address instead of the client's is refused sooner
    runState = startService(runStateBuild.directory, {
      RUN_STATE_DATA_DIR: work.mkdir('data'),
      RUN_STATE_ALLOWED_ORIGINS: 'https://site.example',
      RUN_STATE_READS_PER_MINUTE: `${READS_PER_MINUTE}`,
      RUN_STATE_GATEWAY_KEY: RUNS_KEY,
    })
    runs = await started(runState)
    statistics = await startStandIn({
      port: 0,
      host: '127.0.0.1',
      steps: [
        (request) =>
          request.path === '/large'
            ? { status: 200, headers: { 'Content-Type': 'application/octet-stream' }, body: Buffer.alloc(STATS_BUDGET, 7) }
            : jsonResponse(200, { upstream: 'statistics', method: request.method, target: request.url }),
      ],
    })
    // why: the gateway believes one forwarded entry, so the suite names each client as the edge would
    gateway = startService(built.directory, {
      GATEWAY_TRUSTED_PROXY_HOPS: '1',
      GATEWAY_ORIGIN_RUN_STATE: runs.origin,
      GATEWAY_HOST_RUN_STATE: RUNS_HOST,
      GATEWAY_KEY_RUN_STATE: RUNS_KEY,
      GATEWAY_ORIGIN_STATISTICS: `http://127.0.0.1:${statistics.port}`,
      GATEWAY_HOST_STATISTICS: STATS_HOST,
      GATEWAY_BYTES_PER_HOUR_STATISTICS: `${STATS_BUDGET}`,
      // why: the gateway dials an upstream only for a request that names its host, and the suite sends none for feedback, so its origin is a port nothing listens on
      GATEWAY_ORIGIN_FEEDBACK: 'http://127.0.0.1:9',
      GATEWAY_HOST_FEEDBACK: 'feedback.example',
    })
    front = await started(gateway)
  })

  after(async () => {
    await discard(gateway)
    await discard(runState)
    await statistics?.close()
    work?.remove()
  })

  describe('while it runs', () => {
    it('boots on the release its build wrote', () => {
      expect(front.release).toBe(built.release)
    })

    it('answers a read of the runs as the service answers one that holds the key itself, byte for byte', async () => {
      const target = `/v1/${TENANT}/runs`
      const [through, keyed] = [
        await send(front.origin, target, { host: RUNS_HOST }),
        await send(runs.origin, target, { gatewayKey: RUNS_KEY }),
      ]
      expect(comparable(through)).toEqual(comparable(keyed))
    })

    it('answers a badge as the service answers one that holds the key itself, byte for byte', async () => {
      const target = `/v1/${TENANT}/badge.svg`
      const [through, keyed] = [
        await send(front.origin, target, { host: RUNS_HOST }),
        await send(runs.origin, target, { gatewayKey: RUNS_KEY }),
      ]
      expect(comparable(through)).toEqual(comparable(keyed))
    })

    it('is the one way to the service, which refuses a read that came round it', async () => {
      expect((await send(runs.origin, `/v1/${TENANT}/runs`)).status).toBe(403)
    })

    it('passes on the service refusing an upload without a token', async () => {
      const body = Buffer.alloc(1048576, 7)
      const target = `/v1/${TENANT}/graph`
      const [through, keyed] = [
        await send(front.origin, target, { method: 'PUT', host: RUNS_HOST, body }),
        await send(runs.origin, target, { method: 'PUT', body, gatewayKey: RUNS_KEY }),
      ]
      expect({ through: through.status, keyed: keyed.status }).toEqual({ through: 401, keyed: 401 })
    })

    it('forwards a request for the other host to the other service', async () => {
      const answer = await send(front.origin, '/v1/downloads?days=7', { host: STATS_HOST })
      expect(parse(answer.body.toString('utf8'))).toEqual({ upstream: 'statistics', method: 'GET', target: '/v1/downloads?days=7' })
    })

    it('refuses reads past the budget with 503 and Retry-After while a keyed write lands', async () => {
      const large = await send(front.origin, '/large', { host: STATS_HOST })
      const refused = await send(front.origin, '/v1/downloads', { host: STATS_HOST })
      const write = await send(front.origin, '/v1/sizes/acme/lib/1.0.0', { method: 'PUT', host: STATS_HOST, apiKey: 'a-key' })
      expect({
        large: large.body.length,
        refused: [refused.status, refused.headers['retry-after'] !== undefined],
        write: write.status,
      }).toEqual({ large: STATS_BUDGET, refused: [503, true], write: 200 })
    })

    it('writes one line when the budget is spent', async () => {
      const line = await waitUntil(
        () => lines(gateway?.stdout() ?? '').find((written) => written.startsWith('failure code=egress-budget-statistics ')),
        { timeout: 10000 }
      )
      expect(line).toMatch(/ cause=egress-budget/)
    })

    it("has run-state count a read through it against the client's address, not the gateway's", async () => {
      const target = `/v1/${TENANT}/runs?kind=main`
      const statuses: number[] = []
      for (const client of ['203.0.113.7', '203.0.113.7', '203.0.113.7', '203.0.113.7', '203.0.113.7', '203.0.113.7', '203.0.113.8'])
        statuses.push((await send(front.origin, target, { host: RUNS_HOST, forwardedFor: client })).status)
      expect(statuses).toEqual([200, 200, 200, 200, 200, 429, 200])
    })

    it('answers 404 for a host it does not know', async () => {
      expect((await send(front.origin, `/v1/${TENANT}/runs`, { host: 'elsewhere.example' })).status).toBe(404)
    })

    it('writes the client, the host and the service of a forwarded request in its line', async () => {
      await send(front.origin, `/v1/${TENANT}/status`, { host: RUNS_HOST })
      const line = await waitUntil(
        () => lines(gateway?.stdout() ?? '').find((written) => written.includes(` path=/v1/${TENANT}/status `)),
        {
          timeout: 10000,
        }
      )
      expect(line).toMatch(/ client=127\.0\.0\.1 host=runs\.example upstream=run-state upstream-status=\d+ /)
    })
  })

  describe('stopped by SIGTERM', () => {
    let signalled: ChildExit

    before(async () => {
      signalled = await sendSignal((gateway as ServiceProcess).child, 'SIGTERM')
      await ended(gateway as ServiceProcess)
    })

    it('exits cleanly', () => {
      expect(signalled).toEqual(cleanSignalExit('SIGTERM'))
    })

    it('says it stops for the signal, then that it stopped, and writes nothing after', () => {
      expect(lines(gateway?.stdout() ?? '').slice(-2)).toEqual(['stopping cause=signal signal=SIGTERM', 'stopped'])
    })
  })
})
