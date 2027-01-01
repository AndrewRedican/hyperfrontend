/**
 * The built log service, end to end: built from its own sources by the service executor, started as the platform starts it under plain
 * Node.js on a SQLite file in a directory of its own, sent lines by the kernel's shipper under two writers' keys, read by the operator's
 * command of the same build, stopped with SIGTERM, and started again on the same directory, on every interface as it is deployed.
 *
 * @module service-logs/e2e
 */

import type { ChildExit } from '@hyperfrontend/testing/process'
import type { BuiltService } from './__test-utils__/build'
import type { Operated, ServiceProcess, Started } from './__test-utils__/process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { shipLines } from '@hyperfrontend/server/lines'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { cleanSignalExit, sendSignal } from '@hyperfrontend/testing/process'
import { buildService } from './__test-utils__/build'
import { discard, ended, lines, operate, started, startService } from './__test-utils__/process'

/** The workspace root: the build reads the service's sources and the toolchain from it, and its copy is written below it. */
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

/** The keys the suite sets: two writers' and the operator's; the other writers' stay unset, as before their services are connected. */
const KEYS = {
  LOGS_KEY_STATISTICS: 'a-key-of-statistics-of-32-characters-0',
  LOGS_KEY_FORGE: 'a-key-of-forge-of-32-characters-0',
  LOGS_KEY_OPERATOR: 'a-key-of-the-operator-of-32-characters-0',
}

/**
 * Sends lines as a service of the kernel does, and waits until they are delivered.
 *
 * @param origin - The log service.
 * @param key - The writer's key.
 * @param written - The lines.
 */
async function ship(origin: string, key: string, written: readonly string[]): Promise<void> {
  const sink = shipLines({ origin, key })
  written.forEach((line) => sink.write(line))
  await sink.flush()
}

/**
 * Reads the port of an origin, which the operator's command takes from its environment.
 *
 * @param service - The running service.
 * @returns The variables of the command: the service's keys and its port.
 */
const besides = (service: Started): Record<string, string> => ({ ...KEYS, PORT: createURL(service.origin).port })

/**
 * Leaves out the time a printed line begins with, which is the moment the suite ran.
 *
 * @param operated - What the operator's command did.
 * @returns Its lines without their times.
 */
const untimed = (operated: Operated): string[] => operated.lines.map((line) => line.replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z /, ''))

describe('the built log service', () => {
  let work: ReturnType<typeof createTempDir> | undefined
  let built: BuiltService
  let data: string
  let service: ServiceProcess | undefined
  let again: ServiceProcess | undefined
  let first: Started

  before(async () => {
    mkdirSync(join(ROOT, 'tmp'), { recursive: true })
    work = createTempDir({ parent: join(ROOT, 'tmp'), prefix: 'logs-e2e-' })
    built = await buildService(ROOT, join(work.path, 'build'))
    data = work.mkdir('data')
    service = startService(built.directory, { ...KEYS, LOGS_DATA_DIR: data })
    first = await started(service)
    await ship(first.origin, KEYS.LOGS_KEY_STATISTICS, [
      'started port=8080',
      'request method=GET route=downloads status=500 outcome=sent ms=3',
    ])
    await ship(first.origin, KEYS.LOGS_KEY_FORGE, ['request method=GET path=\u001b[2J status=404 outcome=sent ms=1'])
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

    it('is ready with some of its keys unset', async () => {
      expect((await fetch(createURL('/readyz', first.origin))).status).toBe(200)
    })

    it('answers the operator with what each service wrote, by the name of its key', async () => {
      expect(untimed(await operate(built.directory, besides(first), ['query', '--since', '1h', '--service', 'statistics']))).toEqual([
        'statistics started port=8080',
        'statistics request method=GET route=downloads status=500 outcome=sent ms=3',
        '2 shown',
      ])
    })

    it('finds lines by the text they hold', async () => {
      expect(untimed(await operate(built.directory, besides(first), ['query', '--contains', 'status=5', '--limit', '20']))).toEqual([
        'statistics request method=GET route=downloads status=500 outcome=sent ms=3',
        '1 shown',
      ])
    })

    it('prints a stored escape sequence instead of sending it to the terminal', async () => {
      expect(untimed(await operate(built.directory, besides(first), ['query', '--service', 'forge']))).toEqual([
        'forge request method=GET path=\\u{1b}[2J status=404 outcome=sent ms=1',
        '1 shown',
      ])
    })

    it('tells the operator what is held of each service, and of which nothing is', async () => {
      const { lines: printed } = await operate(built.directory, besides(first), ['sources'])
      expect(printed.map((line) => line.split(',')[0])).toEqual([
        'forge: 1 lines',
        'statistics: 2 lines',
        'run-state: nothing held',
        'artifact-host: nothing held',
        'shield: nothing held',
        'gateway: nothing held',
        'feedback: nothing held',
      ])
    })

    it('ends a refused command with code 1', async () => {
      const env = { ...besides(first), LOGS_KEY_OPERATOR: 'a-key-the-service-does-not-know-of-32-chars' }
      expect((await operate(built.directory, env, ['sources'])).code).toBe(1)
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
    let reread: Operated

    before(async () => {
      again = startService(built.directory, { ...KEYS, LOGS_DATA_DIR: data, HOST: '::' })
      reread = await operate(built.directory, besides(await started(again)), ['query', '--contains', 'started'])
      await sendSignal(again.child, 'SIGTERM')
      await ended(again)
    })

    it('answers the operator on the machine with the lines it held before it stopped', () => {
      expect({ code: reread.code, lines: untimed(reread) }).toEqual({ code: 0, lines: ['statistics started port=8080', '1 shown'] })
    })
  })
})
