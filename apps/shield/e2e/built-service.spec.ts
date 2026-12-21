/**
 * The built shield, end to end: built from its own sources by the service executor, with the deployed callers and neither GitHub's ranges
 * nor the edge, started as the platform starts it under plain Node.js on a SQLite file in a directory of its own, reported to and read under
 * two consumers' keys, ordered by the operator's command of the same build, stopped with SIGTERM, and started again on the same directory,
 * on every interface as it is deployed.
 *
 * @module service-shield/e2e
 */

import type { ChildExit } from '@hyperfrontend/testing/process'
import type { ShieldSettings } from '../src/settings'
import type { BuiltService } from './__test-utils__/build'
import type { Operated, ServiceProcess, Started } from './__test-utils__/process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { cleanSignalExit, sendSignal } from '@hyperfrontend/testing/process'
import config from '../service.config'
import { buildWithSettings } from './__test-utils__/build'
import { discard, ended, lines, operate, started, startService } from './__test-utils__/process'

/** The workspace root: the build reads the service's sources and the toolchain from it, and its copy is written below it. */
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

/** The keys the suite sets: two consumers' and the operator's; the others stay unset, as before their services are connected. */
const KEYS = {
  SHIELD_KEY_STATISTICS: 'a-key-of-statistics-of-32-characters-0',
  SHIELD_KEY_RUN_STATE: 'a-key-of-run-state-of-32-characters-0',
  SHIELD_KEY_OPERATOR: 'a-key-of-the-operator-of-32-characters-0',
}

/** The range the suite's settings call kin, in place of GitHub's published ranges. */
const KIN = '198.51.100.0/24'

/**
 * The deployed settings with a listed kin range and neither GitHub's ranges nor the edge: the shield's settings take only `https` origins
 * for both, so neither can stand in on the loopback interface, and the shield under test never reaches GitHub or the platform.
 */
const SETTINGS: ShieldSettings = {
  ...config.immutable,
  kin: { ranges: [{ range: KIN, why: 'the runners, as GitHub publishes them' }], github: null },
  edge: null,
}

/** What a consumer saw, as the list serves it, as much of it as the suite reads. */
interface ServedEvidence {
  /** The consumer that reported it. */
  readonly service: string
}

/** A cause of an exclusion as the list serves it, as much of it as the suite reads. */
interface ServedCause {
  /** The reason code. */
  readonly code: string
  /** What the consumer saw, `null` for an order of the operator. */
  readonly evidence: ServedEvidence | null
}

/** An exclusion as the list serves it, as much of it as the suite reads. */
interface ServedExclusion {
  /** The range. */
  readonly range: string
  /** When it ends, `null` for never. */
  readonly until: number | null
  /** Its causes. */
  readonly reasons: readonly ServedCause[]
}

/** The list of exclusions, as the shield serves it. */
interface ServedList {
  /** The exclusions in force. */
  readonly exclusions: readonly ServedExclusion[]
}

/** What a report of offences answers. */
interface Reported {
  /** How many offences were read. */
  readonly received: number
  /** What became of them, by outcome. */
  readonly outcomes: Readonly<Record<string, number>>
}

/** What a call to the shield sends. */
interface Ask {
  /** The method; `GET` when left out. */
  readonly method?: string
  /** The caller's key, sent as `X-Api-Key`; none when left out. */
  readonly key?: string
  /** The body, sent as JSON. */
  readonly body?: unknown
  /** Further headers. */
  readonly headers?: Readonly<Record<string, string>>
}

/**
 * Calls the running shield as a consumer or the operator does.
 *
 * @param service - The running shield.
 * @param path - The route's path.
 * @param asked - The method, the key, the body and further headers.
 * @returns The answer.
 */
function ask(service: Started, path: string, asked: Ask = {}): Promise<Response> {
  return fetch(createURL(path, service.origin), {
    method: asked.method ?? 'GET',
    headers: {
      ...(asked.key === undefined ? {} : { 'X-Api-Key': asked.key }),
      ...(asked.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...asked.headers,
    },
    ...(asked.body === undefined ? {} : { body: stringify(asked.body) }),
  })
}

/**
 * Reports one scanner's probe as a consumer's tripwire does.
 *
 * @param service - The running shield.
 * @param address - The client's address.
 * @returns What became of the offence.
 */
async function reportProbe(service: Started, address: string): Promise<Reported> {
  const body = { offences: [{ address, code: 'scan.wordpress', evidence: { method: 'GET', path: '/wp-login.php' } }] }
  return (await (await ask(service, '/v1/offences', { method: 'POST', key: KEYS.SHIELD_KEY_STATISTICS, body })).json()) as Reported
}

/**
 * Reads the list as another consumer does.
 *
 * @param service - The running shield.
 * @returns The exclusions in force.
 */
async function listed(service: Started): Promise<readonly ServedExclusion[]> {
  return ((await (await ask(service, '/v1/exclusions', { key: KEYS.SHIELD_KEY_RUN_STATE })).json()) as ServedList).exclusions
}

/**
 * The variables of the operator's command: the service's keys and its port.
 *
 * @param service - The running service.
 * @returns The command's environment.
 */
const besides = (service: Started): Record<string, string> => ({ ...KEYS, PORT: createURL(service.origin).port })

/**
 * Leaves out of a decision the minute it begins with and the detail it ends with.
 *
 * @param line - A line of the `decisions` command.
 * @returns What was decided, on which range and by whom.
 */
const decided = (line: string): string => line.replace(/^\S+ \S+ UTC /, '').replace(/: \{.*$/, '')

describe('the built shield', () => {
  let work: ReturnType<typeof createTempDir> | undefined
  let built: BuiltService
  let data: string
  let service: ServiceProcess | undefined
  let again: ServiceProcess | undefined
  let first: Started
  let reported: Reported
  let excluded: Operated
  let both: Operated
  let lifted: Operated
  let decisions: Operated

  before(async () => {
    mkdirSync(join(ROOT, 'tmp'), { recursive: true })
    work = createTempDir({ parent: join(ROOT, 'tmp'), prefix: 'shield-e2e-' })
    built = await buildWithSettings(ROOT, work.path, SETTINGS)
    data = work.mkdir('data')
    service = startService(built.directory, { ...KEYS, SHIELD_DATA_DIR: data })
    first = await started(service)
    reported = await reportProbe(first, '203.0.113.7')
    excluded = await operate(built.directory, besides(first), [
      'exclude',
      '203.0.113.8',
      'manual.review',
      '--for',
      '2h',
      '--note',
      'a pattern',
    ])
    both = await operate(built.directory, besides(first), ['list'])
    lifted = await operate(built.directory, besides(first), ['lift', '203.0.113.8', 'lift.mistake'])
    decisions = await operate(built.directory, besides(first), ['decisions'])
  })

  after(async () => {
    await discard(service)
    await discard(again)
    work?.remove()
  })

  describe('while it runs', () => {
    it('boots on the release its build wrote', () => {
      expect(first.release).toBe(built.release)
    })

    it("answers the platform's probes with some of its keys unset", async () => {
      expect({ healthz: (await ask(first, '/healthz')).status, readyz: (await ask(first, '/readyz')).status }).toEqual({
        healthz: 200,
        readyz: 200,
      })
    })

    it('refuses a call without a key', async () => {
      expect((await ask(first, '/v1/exclusions')).status).toBe(401)
    })

    it("refuses a consumer's key on the operator's routes", async () => {
      expect((await ask(first, '/v1/decisions', { key: KEYS.SHIELD_KEY_STATISTICS })).status).toBe(403)
    })

    it("excludes the address of a consumer's report of a scanner's probe", () => {
      expect(reported).toEqual({ received: 1, outcomes: { excluded: 1 } })
    })

    it('serves the exclusion to another consumer, under the name of the consumer that reported it', async () => {
      expect(await listed(first)).toEqual([
        expect.objectContaining({
          range: '203.0.113.7/32',
          until: null,
          reasons: [expect.objectContaining({ code: 'scan.wordpress', evidence: expect.objectContaining({ service: 'statistics' }) })],
        }),
      ])
    })

    it('answers 304 to a consumer that holds the list already', async () => {
      const etag = (await ask(first, '/v1/exclusions', { key: KEYS.SHIELD_KEY_RUN_STATE })).headers.get('etag') ?? ''
      expect((await ask(first, '/v1/exclusions', { key: KEYS.SHIELD_KEY_RUN_STATE, headers: { 'If-None-Match': etag } })).status).toBe(304)
    })

    it("excludes a range by the operator's command, for as long as it is told", () => {
      expect(excluded).toEqual({
        code: 0,
        lines: [expect.stringMatching(/^203\.0\.113\.8\/32 is excluded until .+\(manual\.review\)/)],
      })
    })

    it('lists every exclusion in force for the operator', () => {
      expect({ code: both.code, heads: both.lines.map((line) => line.split(' is ')[0]) }).toEqual({
        code: 0,
        heads: ['203.0.113.7/32', '203.0.113.8/32', '2 exclusions in force'],
      })
    })

    it("lifts an exclusion by the operator's command", () => {
      expect(lifted).toEqual({ code: 0, lines: ['203.0.113.8/32 is no longer excluded'] })
    })

    it('tells the operator every decision and who made it, newest first', () => {
      expect({ code: decisions.code, decided: decisions.lines.map(decided) }).toEqual({
        code: 0,
        decided: [
          'exclusion.lifted 203.0.113.8/32 by operator',
          'exclusion.ordered 203.0.113.8/32 by operator',
          'exclusion.added 203.0.113.7/32 by the shield',
        ],
      })
    })

    it('ends a refused command with code 1', async () => {
      const env = { ...besides(first), SHIELD_KEY_OPERATOR: 'a-key-the-service-does-not-know-of-32-chars' }
      expect((await operate(built.directory, env, ['list'])).code).toBe(1)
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

    it('says it stops for the signal, then that it stopped, and writes nothing after', () => {
      expect(lines(service?.stdout() ?? '').slice(-2)).toEqual(['stopping cause=signal signal=SIGTERM', 'stopped'])
    })
  })

  describe('started again on the same data directory, on every interface', () => {
    let kept: readonly ServedExclusion[]
    let softened: Reported
    let windowed: ServedExclusion | undefined

    before(async () => {
      again = startService(built.directory, { ...KEYS, SHIELD_DATA_DIR: data, HOST: '::' })
      const second = await started(again)
      kept = await listed(second)
      softened = await reportProbe(second, '198.51.100.7')
      windowed = (await listed(second)).find((exclusion) => exclusion.range === '198.51.100.7/32')
      await sendSignal(again.child, 'SIGTERM')
      await ended(again)
    })

    it('keeps its exclusions across the restart', () => {
      expect(kept.map((exclusion) => exclusion.range)).toEqual(['203.0.113.7/32'])
    })

    it("gives a scanner's probe from a kin range a window, never an indefinite exclusion", () => {
      expect({ softened, windowed: typeof windowed?.until }).toEqual({
        softened: { received: 1, outcomes: { excluded: 1 } },
        windowed: 'number',
      })
    })
  })
})
