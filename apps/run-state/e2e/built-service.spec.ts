/**
 * The built service, end to end: built from its own sources by the service executor, sealed with settings whose one issuer is a stand-in
 * that serves its key set on the loopback interface, started as the platform starts it under plain Node.js on a SQLite store in a
 * directory of its own, written a whole main run by the published client with workload tokens of that issuer, read back through the client
 * and the badge, told of a queued run by a signed delivery of the host's webhook, asked round the gateway, stopped with SIGTERM, and
 * started again on the same directory. Every other request carries the gateway's key, as one the gateway forwards does.
 *
 * @module service-run-state/e2e
 */

import type { AttemptRef, AttemptState, QueuedRun } from '@hyperfrontend/forge/runs'
import type { RunStateClient, RunStateFetch, UndeliveredWrite } from '@hyperfrontend/forge/runs/client'
import type { ChildExit } from '@hyperfrontend/testing/process'
import type { StandInIssuer } from '../src/__test-utils__/issuer'
import type { IssuerSettings, RunStateSettings } from '../src/settings'
import type { BuiltService } from './__test-utils__/build'
import type { ServedIssuer } from './__test-utils__/issuer'
import type { ServiceProcess, Started } from './__test-utils__/process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { badgeAddress, runStatePaths } from '@hyperfrontend/forge/runs'
import { runStateClient } from '@hyperfrontend/forge/runs/client'
import { createDate, dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { cleanSignalExit, sendSignal } from '@hyperfrontend/testing/process'
import { ciHostFor } from '../src/__test-utils__/client'
import {
  COMMIT,
  END,
  ended as endedLeg,
  endedPhase,
  endedTask,
  GRAPH,
  MAIN_HEADER,
  MAIN_PLAN,
  NOW,
  OTHER_COMMIT,
  running,
  runningPhase,
  runningTask,
} from '../src/__test-utils__/documents'
import { standInIssuers } from '../src/__test-utils__/issuer'
import { ciClaims, GATEWAY_SECRET, SETTINGS, SITE, TENANT, WEBHOOK_SECRET } from '../src/__test-utils__/run'
import { delivery, deliveryHeaders, workflowRun } from '../src/host/github/__test-utils__/deliveries'
import { buildWithSettings } from './__test-utils__/build'
import { serveIssuer } from './__test-utils__/issuer'
import { discard, ended, lines, started, startService } from './__test-utils__/process'

/** The workspace root: the build reads the service's sources and the toolchain from it, and its copy is written below it. */
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

/** The attempt the suite writes: the first try of main run 1 of the CI host. */
const REF: AttemptRef = { host: 'ci', run: '1', attempt: 1 }

/** The project of the plan whose every task the run passes. */
const PROJECT = '@acme/forge'

/** What the project's test task measured on Linux. */
const COVERAGE = { lines: { covered: 983, total: 1000 }, branches: { covered: 40, total: 50 }, functions: { covered: 12, total: 12 } }

/** The members of a sample document that hold a time. */
const TIMES = ['startedAt', 'endedAt', 'generatedAt']

// why: the service holds each time to a window around its own clock, the real one here, so the samples written at the unit specs' clock are moved to five minutes before the suite started
const SHIFT = dateNow() - NOW - 300000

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
 * Moves the times of a sample document from the unit specs' clock to the real one.
 *
 * @param document - A header, a report or the graph, whose times are members of its own.
 * @returns The document with each time moved by the same amount.
 */
function moved<Document extends object>(document: Document): Document {
  return fromEntries(
    entries(document).map(([key, value]) => [key, TIMES.includes(key) && typeof value === 'number' ? value + SHIFT : value])
  ) as Document
}

/** The graph the run writes. */
const WRITTEN_GRAPH = moved(GRAPH)

/**
 * The settings the suite seals: those of the unit specs, with one issuer, the stand-in the suite serves, and no service key.
 *
 * @param issuer - The stand-in issuer.
 * @returns The immutable section.
 */
function settingsFor(issuer: StandInIssuer): RunStateSettings {
  const ci = SETTINGS.issuers[0] as IssuerSettings
  return {
    ...SETTINGS,
    issuers: [{ ...ci, issuer: issuer.issuer, jwksUri: issuer.jwksUri, repositories: ci.repositories.slice(0, 1) }],
    keys: [],
  }
}

/**
 * Builds the published client of the suite's tenant on the real clock, its requests sent as the gateway forwards them.
 *
 * @param origin - The service's address.
 * @param issuer - The issuer that signs the job's workload tokens, or null for a client that only reads.
 * @returns A client that reads, and writes main run 1 where an issuer signs for it.
 */
function clientOf(origin: string, issuer: StandInIssuer | null): RunStateClient {
  let signed = 0
  const sent: RunStateFetch = (address, init) => throughGateway(address, init)
  const ciHost =
    issuer === null
      ? null
      : ciHostFor(REF.run, REF.attempt, (audience) =>
          promiseResolve(issuer.sign(ciClaims({ kind: 'main', run: REF.run, claims: { aud: audience } }, `e2e-${(signed += 1)}`)))
        )
  return runStateClient(
    { service: origin, tenant: TENANT, host: REF.host, audience: 'run-state', ciHost, serviceKey: null },
    { now: dateNow, fetch: sent }
  )
}

/**
 * Delivers the host's word that it queued run 3 of the change workflow, signed with the webhook's secret, at the real clock.
 *
 * @param origin - The service's address.
 * @returns The status the service answered.
 */
async function deliverQueued(origin: string): Promise<number> {
  const body = stringify(delivery('requested', workflowRun(3, { run_started_at: createDate(dateNow()).toISOString() })))
  const response = await throughGateway(`${origin}/v1/${TENANT}/hosts/github/events`, {
    method: 'POST',
    headers: deliveryHeaders(body),
    body,
  })
  return response.status
}

/**
 * Writes the whole main run through the client, each write after the one before it has been delivered, as the pipeline's legs write theirs.
 *
 * @param client - A client that may write.
 * @returns The writes it could not deliver.
 */
async function writeMainRun(client: RunStateClient): Promise<readonly UndeliveredWrite[]> {
  const { write, putGraph } = client
  if (write === null || putGraph === null) throw createError('the client holds no writer')
  const ids = MAIN_PLAN.chains.filter((chain) => chain.leg === 'linux').flatMap((chain) => chain.tasks.map((task) => task.id))
  await write.open(REF, moved(MAIN_HEADER))
  await write.plan(REF, MAIN_PLAN)
  await write.phase(REF, moved(runningPhase('plan')))
  await write.phase(REF, moved(endedPhase('plan')))
  await write.leg(REF, moved(running('linux')))
  await write.leg(REF, moved(running('windows')))
  await write.tasks(
    REF,
    'linux',
    ids.map((id) => moved(runningTask(id)))
  )
  await write.tasks(
    REF,
    'linux',
    ids.map((id) => moved(id === 'forge:test' ? { ...endedTask(id), coverage: COVERAGE } : endedTask(id)))
  )
  await write.tasks(REF, 'windows', [moved(endedTask('forge:test'))])
  await write.leg(REF, moved(endedLeg('linux')))
  await write.leg(REF, moved(endedLeg('windows')))
  await write.phase(REF, moved(runningPhase('release')))
  await write.phase(REF, moved(endedPhase('release')))
  await write.close(REF, END)
  await putGraph(REF, WRITTEN_GRAPH)
  return write.settle()
}

describe('the built run-state service, sealed with a stand-in issuer', () => {
  let work: ReturnType<typeof createTempDir> | undefined
  let served: ServedIssuer | undefined
  let built: BuiltService
  let data: string
  let service: ServiceProcess | undefined
  let again: ServiceProcess | undefined
  let first: Started
  let reader: RunStateClient
  let undelivered: readonly UndeliveredWrite[]
  let held: AttemptState | null
  let delivered: number
  let queued: readonly QueuedRun[]

  before(async () => {
    mkdirSync(join(ROOT, 'tmp'), { recursive: true })
    work = createTempDir({ parent: join(ROOT, 'tmp'), prefix: 'run-state-e2e-' })
    served = await serveIssuer()
    built = await buildWithSettings(ROOT, work.path, settingsFor(served.issuer))
    data = work.mkdir('data')
    service = startService(built.directory, {
      RUN_STATE_DATA_DIR: data,
      RUN_STATE_ALLOWED_ORIGINS: SITE,
      RUN_STATE_GATEWAY_KEY: GATEWAY_SECRET,
      RUN_STATE_WEBHOOK_ACME: WEBHOOK_SECRET,
    })
    first = await started(service)
    reader = clientOf(first.origin, null)
    undelivered = await writeMainRun(clientOf(first.origin, served.issuer))
    held = await reader.attempt(REF)
    delivered = await deliverQueued(first.origin)
    queued = await reader.queued()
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

    it('verifies the workload tokens against the key set the issuer serves', () => {
      expect(served?.asked()).toBeGreaterThan(0)
    })

    it('delivers every write of a whole main run', () => {
      expect(undelivered).toEqual([])
    })

    it('reads the attempt as ended in success, with its tasks and its phases', async () => {
      const attempt = await reader.attempt(REF)
      expect({
        status: attempt?.status,
        outcome: attempt?.outcome,
        linux: attempt?.tasks['linux']?.length,
        windows: attempt?.tasks['windows']?.length,
        phases: attempt?.phases.map((report) => [report.phase, report.state === 'ended' ? report.outcome : report.state]),
      }).toEqual({
        status: 'ended',
        outcome: 'success',
        linux: 3,
        windows: 1,
        phases: [
          ['plan', 'success'],
          ['release', 'success'],
        ],
      })
    })

    it('reads the plan as it was written', async () => {
      expect(await reader.plan(REF)).toEqual(MAIN_PLAN)
    })

    it('reads the legs and what each ended as', async () => {
      expect((await reader.legs(REF)).map(({ leg, outcome }) => [leg, outcome])).toEqual([
        ['linux', 'success'],
        ['windows', 'success'],
      ])
    })

    it('reads the results of a leg', async () => {
      const results = await reader.results(REF, 'linux')
      expect({ outcome: results?.leg.outcome, tasks: results?.tasks.map((task) => task.id) }).toEqual({
        outcome: 'success',
        tasks: ['forge:test', 'forge:lint', 'server:test'],
      })
    })

    it('reads the graph as it was written', async () => {
      expect(await reader.graph()).toEqual(WRITTEN_GRAPH)
    })

    it('reads the commit as planned, and another as not', async () => {
      expect(await reader.planned([OTHER_COMMIT, COMMIT])).toEqual([COMMIT])
    })

    it('reads the run in the list of main runs', async () => {
      expect((await reader.runs({ kind: 'main' })).runs.map((run) => run.ref)).toEqual([REF])
    })

    it('reads the project as passing', async () => {
      expect((await reader.project(PROJECT)).status).toBe('passing')
    })

    it("draws the project badge as passing, on shields' bright green", async () => {
      const response = await throughGateway(badgeAddress(first.origin, TENANT, PROJECT))
      const image = await response.text()
      expect({
        status: response.status,
        type: response.headers.get('content-type'),
        passing: image.includes('build: passing'),
        ground: image.includes('fill="#4b0"'),
      }).toEqual({
        status: 200,
        type: expect.stringContaining('image/svg+xml'),
        passing: true,
        ground: true,
      })
    })

    it("reads the project's coverage from its test task on the coverage leg", async () => {
      expect((await reader.project(PROJECT)).coverage).toEqual(expect.objectContaining({ leg: 'linux', totals: COVERAGE, ref: REF }))
    })

    it("draws the project's coverage badge", async () => {
      expect(await (await throughGateway(badgeAddress(first.origin, TENANT, PROJECT, { kind: 'coverage' }))).text()).toEqual(
        expect.stringContaining('<title>coverage: 98.3%</title>')
      )
    })

    it('takes a signed delivery of a run the host queued', () => {
      expect(delivered).toBe(202)
    })

    it('reads the queued run through the client', () => {
      expect(queued.map(({ ref }) => ref)).toEqual([{ host: 'ci', run: '3', attempt: 1 }])
    })

    it('refuses a write whose token a key outside the served set signed', async () => {
      const impostor = standInIssuers(dateNow).create(served?.issuer.issuer ?? '')
      const token = impostor.sign(ciClaims({ kind: 'main', run: '2' }, 'e2e-impostor'))
      const response = await throughGateway(`${first.origin}${runStatePaths(TENANT).attempt({ ...REF, run: '2' })}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: stringify(moved(MAIN_HEADER)),
      })
      expect(response.status).toBe(401)
    })

    it('refuses a read that came round the gateway, and still answers the platform its probe', async () => {
      const [read, probe] = [await fetch(badgeAddress(first.origin, TENANT, PROJECT)), await fetch(`${first.origin}/healthz`)]
      expect({ read: read.status, probe: probe.status }).toEqual({ read: 403, probe: 200 })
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

    it('drains: says it stops for the signal, then that it stopped, and writes nothing after', () => {
      expect(lines(service?.stdout() ?? '').slice(-2)).toEqual(['stopping cause=signal signal=SIGTERM', 'stopped'])
    })
  })

  describe('started again on the same data directory', () => {
    let reread: AttemptState | null
    let coverage: string

    before(async () => {
      again = startService(built.directory, {
        RUN_STATE_DATA_DIR: data,
        RUN_STATE_ALLOWED_ORIGINS: SITE,
        RUN_STATE_GATEWAY_KEY: GATEWAY_SECRET,
      })
      const origin = (await started(again)).origin
      reread = await clientOf(origin, null).attempt(REF)
      coverage = await (await throughGateway(badgeAddress(origin, TENANT, PROJECT, { kind: 'coverage', theme: 'dark' }))).text()
      await sendSignal(again.child, 'SIGTERM')
      await ended(again)
    })

    it('reads the attempt as it held it before it stopped', () => {
      expect(reread).toEqual(held)
    })

    it('draws the coverage it held, the project named again at boot', () => {
      expect(coverage).toEqual(expect.stringContaining('<title>coverage: 98.3%</title>'))
    })
  })
})
