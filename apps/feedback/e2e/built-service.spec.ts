/**
 * The built feedback service, end to end: built from its own sources by the service executor, started as the platform starts it under plain
 * Node.js on a SQLite file in a directory of its own, sent a rating and a report as the gateway forwards them, read by the operator's command
 * of the same build, a report deleted with its visitor's code, stopped with SIGTERM, and started again on the same directory, where it still holds what it took.
 *
 * @module service-feedback/e2e
 */

import type { ChildExit } from '@hyperfrontend/testing/process'
import type { BuiltService } from './__test-utils__/build'
import type { Operated, ServiceProcess, Started } from './__test-utils__/process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { cleanSignalExit, sendSignal } from '@hyperfrontend/testing/process'
import { buildService } from './__test-utils__/build'
import { discard, ended, lines, operate, started, startService } from './__test-utils__/process'

/** The workspace root: the build reads the service's sources and the toolchain from it, and its copy is written below it. */
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

/** The keys the suite sets: the gateway's and the operator's. */
const KEYS = {
  FEEDBACK_GATEWAY_KEY: 'a-key-of-the-gateway-of-32-characters-0',
  FEEDBACK_OPERATOR_KEY: 'a-key-of-the-operator-of-32-characters-0',
}

/** What the service answered a browser's request. */
interface Posted {
  /** The status. */
  readonly status: number
  /** The body as text, empty when there is none. */
  readonly text: string
}

/**
 * Posts as a browser does through the gateway: with the gateway's key and the client it forwards.
 *
 * @param service - The running service.
 * @param path - `/v1/ratings`, `/v1/reports` or `/v1/deletions`.
 * @param body - What is posted, written as JSON.
 * @param gateway - Whether the gateway's key goes with it.
 * @returns The status and the body the service answered.
 */
async function post(service: Started, path: string, body: unknown, gateway = true): Promise<Posted> {
  const response = await fetch(createURL(path, service.origin), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(gateway ? { 'X-Gateway-Key': KEYS.FEEDBACK_GATEWAY_KEY, 'X-Forwarded-For': '203.0.113.7' } : {}),
    },
    body: stringify(body),
  })
  return { status: response.status, text: await response.text() }
}

/**
 * Submits as a browser does through the gateway.
 *
 * @param service - The running service.
 * @param path - `/v1/ratings` or `/v1/reports`.
 * @param body - The submission.
 * @param gateway - Whether the gateway's key goes with it.
 * @returns The status the service answered.
 */
async function submit(service: Started, path: string, body: unknown, gateway = true): Promise<number> {
  return (await post(service, path, body, gateway)).status
}

/**
 * Reads the variables the operator's command takes from the service's environment.
 *
 * @param service - The running service.
 * @returns The operator's key and the service's port.
 */
const besides = (service: Started): Record<string, string> => ({
  FEEDBACK_OPERATOR_KEY: KEYS.FEEDBACK_OPERATOR_KEY,
  PORT: createURL(service.origin).port,
})

describe('the built feedback service', () => {
  let work: ReturnType<typeof createTempDir> | undefined
  let built: BuiltService
  let data: string
  let service: ServiceProcess | undefined
  let again: ServiceProcess | undefined
  let first: Started
  let statuses: number[]

  before(async () => {
    mkdirSync(join(ROOT, 'tmp'), { recursive: true })
    work = createTempDir({ parent: join(ROOT, 'tmp'), prefix: 'feedback-e2e-' })
    built = await buildService(ROOT, join(work.path, 'build'))
    data = work.mkdir('data')
    const env = { ...KEYS, FEEDBACK_DATA_DIR: data, FEEDBACK_ALLOWED_ORIGINS: 'https://www.hyperfrontend.dev' }
    service = startService(built.directory, env)
    first = await started(service)
    statuses = [
      await submit(first, '/v1/ratings', { schema: 1, question: 'satisfaction', stars: 5 }),
      await submit(first, '/v1/ratings', { schema: 1, question: 'usefulness', surface: '/docs/libraries/server', stars: 2 }),
      await submit(first, '/v1/reports', { schema: 1, kind: 'problem', surface: '/docs/libraries/server', text: 'Broken\u202e link' }),
    ]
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

    it('takes what the gateway forwards', () => {
      expect(statuses).toEqual([201, 201, 201])
    })

    it('refuses a submission that came round the gateway', async () => {
      expect(await submit(first, '/v1/ratings', { schema: 1, question: 'satisfaction', stars: 1 }, false)).toBe(403)
    })

    it('answers the operator with what a window comes to', async () => {
      const { code, lines: printed } = await operate(built.directory, besides(first), ['summary', '--since', '1h'])
      expect({ code, lines: printed.filter((line) => /from \d+ rating|^Reports/.test(line)) }).toEqual({
        code: 0,
        lines: [
          'Website satisfaction   5.0 / 5 from 1 rating',
          'Page usefulness        2.0 / 5 from 1 rating of 1 page',
          'Reports                1: 1 problems, 0 suggestions',
        ],
      })
    })

    it('prints a visitor text with its acting characters escaped', async () => {
      expect((await operate(built.directory, besides(first), ['reports'])).lines[1]).toBe('  Broken\\u{202e} link')
    })

    it('deletes a report for the visitor who holds its deletion code, once', async () => {
      const sent = await post(first, '/v1/reports', { schema: 1, kind: 'suggestion', text: 'Withdrawn later.' })
      const { deletionCode } = parse(sent.text) as { readonly deletionCode: string }
      const deleted = await post(first, '/v1/deletions', { schema: 1, code: deletionCode })
      const twice = await post(first, '/v1/deletions', { schema: 1, code: deletionCode })
      expect([sent.status, deleted.status, twice.status]).toEqual([201, 204, 404])
    })

    it('ends a refused command with code 1', async () => {
      const env = { ...besides(first), FEEDBACK_OPERATOR_KEY: 'a-key-the-service-does-not-know-of-32-chars' }
      expect((await operate(built.directory, env, ['summary'])).code).toBe(1)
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

    it('says it stops for the signal, then that it stopped', () => {
      expect(lines(service?.stdout() ?? '').slice(-2)).toEqual(['stopping cause=signal signal=SIGTERM', 'stopped'])
    })
  })

  describe('started again on the same data directory', () => {
    let reread: Operated

    before(async () => {
      again = startService(built.directory, { ...KEYS, FEEDBACK_DATA_DIR: data, FEEDBACK_ALLOWED_ORIGINS: 'https://www.hyperfrontend.dev' })
      reread = await operate(built.directory, besides(await started(again)), ['export', '--kind', 'ratings'])
      await sendSignal(again.child, 'SIGTERM')
      await ended(again)
    })

    it('still holds what it took before it stopped', () => {
      expect({ code: reread.code, count: reread.lines.length }).toEqual({ code: 0, count: 2 })
    })
  })
})
