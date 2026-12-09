import type { RunningStatistics } from './__test-utils__/run-statistics'
import type { DownloadsAnswer } from './downloads'
import { after, before } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { promiseReject, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import config from '../service.config'
import { createFakeNpm } from './__test-utils__/fake-npm'
import { memoryStores, refuseStatistics, runStatistics, SITE, whileRunning } from './__test-utils__/run-statistics'

/** How many packages the service is built to track. */
const TRACKED = config.immutable.packages.length

/** How the line of a collection that brought something new begins, once its times are taken out. */
const COLLECTED = 'turn schedule=collect outcome=completed ms=N failures=0 result=collected'

/** How the line of a collection that found nothing new begins, once its times are taken out. */
const UNCHANGED = 'turn schedule=collect outcome=completed ms=N failures=0 result=unchanged'

/** How the line of a collection that failed begins. */
const FAILED = 'turn schedule=collect outcome=failed'

/**
 * Take the real time out of a collection's line, so that it can be compared whole.
 *
 * @param line - The line as the service wrote it
 * @returns The line with its duration written as `ms=N` and without the time since the last completion
 */
function timeless(line: string): string {
  return line.replace(/ ms=\d+/, ' ms=N').replace(/ since=\d+/, '')
}

/**
 * Wait for the service to write the line of a collection.
 *
 * @param running - The service whose lines are read
 * @param start - What the line begins with, once its times are taken out
 * @param from - The index of the first line considered, so a spec can wait for the next line of a kind
 * @returns The first such line, without its times, once the service has written it
 */
function lineOf(running: RunningStatistics, start: string, from = 0): Promise<string> {
  return waitUntil(
    () =>
      running.lines
        .slice(from)
        .map(timeless)
        .find((line) => line.startsWith(start)),
    { timeout: 10000, interval: 5 }
  )
}

describe('service-statistics, once it has collected', () => {
  const npm = createFakeNpm('2026-09-11')
  let running: RunningStatistics

  before(async () => {
    running = await runStatistics(npm)
    await lineOf(running, COLLECTED)
  })

  after(async () => {
    await running.stop()
  })

  it('writes one line for the first collection, counting a probe and two requests for each package', () => {
    expect(timeless(running.lines[0])).toBe(`${COLLECTED} frontier=2026-09-11 packages=${TRACKED} pending=0 requests=${1 + 2 * TRACKED}\n`)
  })

  it('answers the history of every tracked package', async () => {
    const answer = (await (await fetch(new URL('/v1/downloads', running.origin))).json()) as DownloadsAnswer
    expect({ frontier: answer.frontier, packages: answer.packages.map((entry) => entry.package) }).toEqual({
      frontier: '2026-09-11',
      packages: config.immutable.packages,
    })
  })

  it('answers the days on and after the day asked for', async () => {
    const answer = (await (await fetch(new URL('/v1/downloads?since=2026-09-10', running.origin))).json()) as DownloadsAnswer
    expect(answer.packages[0].days).toEqual([
      { day: '2026-09-10', downloads: 10 },
      { day: '2026-09-11', downloads: 11 },
    ])
  })

  it('refuses a since that is no calendar day', async () => {
    expect((await fetch(new URL('/v1/downloads?since=today', running.origin))).status).toBe(400)
  })

  it('lets the site read an answer from a browser', async () => {
    const response = await fetch(new URL('/v1/downloads', running.origin), { headers: { Origin: SITE } })
    expect(response.headers.get('access-control-allow-origin')).toBe(SITE)
  })

  it('grants no other origin', async () => {
    const response = await fetch(new URL('/v1/downloads', running.origin), { headers: { Origin: 'https://elsewhere.example' } })
    expect(response.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('answers the health probe', async () => {
    expect(await (await fetch(new URL('/healthz', running.origin))).text()).toBe('ok')
  })

  it('answers the readiness probe as ready', async () => {
    expect((await fetch(new URL('/readyz', running.origin))).status).toBe(200)
  })

  it('finds on its next turn that npm has counted no new day, with one request', async () => {
    expect(await lineOf(running, UNCHANGED)).toBe(`${UNCHANGED} frontier=2026-09-11 packages=${TRACKED} pending=0 requests=1\n`)
  })
})

describe('service-statistics, over time', () => {
  it('collects the new day once npm has counted it, with a probe and one request for each package', async () => {
    const npm = createFakeNpm('2026-09-11')
    const line = await whileRunning(npm, {}, async (running) => {
      await lineOf(running, COLLECTED)
      npm.frontier = '2026-09-12'
      return lineOf(running, COLLECTED, 1)
    })
    expect(line).toBe(`${COLLECTED} frontier=2026-09-12 packages=${TRACKED} pending=0 requests=${1 + TRACKED}\n`)
  })

  it('writes a collection npm failed as a failed turn and says what kind of failure it was', async () => {
    const npm = createFakeNpm('2026-09-11')
    npm.mode = 'failing'
    const line = await whileRunning(npm, {}, (running) => lineOf(running, FAILED))
    expect(line).toBe('turn schedule=collect outcome=failed ms=N failures=1 kind=unavailable requests=4 failure=NpmStatsError\n')
  })

  it("writes a failed collection as a turn's line and nothing on standard error", async () => {
    const npm = createFakeNpm('2026-09-11')
    npm.mode = 'failing'
    const seen = await whileRunning(npm, {}, async (running) => {
      const line = await lineOf(running, FAILED)
      return { line: line.slice(0, FAILED.length), standardError: [...running.standardError] }
    })
    expect(seen).toEqual({ line: FAILED, standardError: [] })
  })

  it('keeps the turns that found nothing new out of its output unless it is asked for them', async () => {
    const npm = createFakeNpm('2026-09-11')
    const lines = await whileRunning(npm, { env: { STATISTICS_LOG_LEVEL: undefined } }, async (running) => {
      await lineOf(running, COLLECTED)
      const probes = npm.urls.length
      // why: three further requests are three further turns, each of which found nothing new
      await waitUntil(() => npm.urls.length >= probes + 3, { timeout: 10000, interval: 5 })
      return running.lines.map(timeless)
    })
    expect(lines).toEqual([expect.stringContaining(COLLECTED)])
  })

  it('collects on a later turn after a collection that failed', async () => {
    const npm = createFakeNpm('2026-09-11')
    npm.mode = 'failing'
    const line = await whileRunning(npm, {}, async (running) => {
      await lineOf(running, FAILED)
      npm.mode = 'answering'
      return lineOf(running, COLLECTED)
    })
    expect(line).toContain('frontier=2026-09-11')
  })

  it('writes a failure the collector did not classify as a fault', async () => {
    const now = (): number => {
      throw createError('the clock stopped')
    }
    const line = await whileRunning(createFakeNpm('2026-09-11'), { now }, (running) => lineOf(running, FAILED))
    expect(line).toBe('turn schedule=collect outcome=failed ms=N failures=1 kind=fault requests=0 failure=Error\n')
  })
})

describe('service-statistics, before its first collection has finished', () => {
  const npm = createFakeNpm('2026-09-11')
  let running: RunningStatistics

  before(async () => {
    npm.mode = 'silent'
    running = await runStatistics(npm)
    await waitUntil(() => npm.urls.length > 0, { timeout: 10000, interval: 5 })
  })

  after(async () => {
    // why: the last test of the group stops the service, and this stops it when that test was never reached
    await running.stop()
  })

  it('answers the history route with 503 and a time to ask again', async () => {
    const response = await fetch(new URL('/v1/downloads', running.origin))
    expect({ status: response.status, retryAfter: response.headers.get('retry-after') }).toEqual({ status: 503, retryAfter: '30' })
  })

  it('answers the readiness probe as ready, since its store is open and read', async () => {
    expect((await fetch(new URL('/readyz', running.origin))).status).toBe(200)
  })

  it('answers the health probe all the same', async () => {
    expect((await fetch(new URL('/healthz', running.origin))).status).toBe(200)
  })

  it('exits with code 0 when it is asked to stop with a collection in flight', async () => {
    expect(await running.stop()).toBe(0)
  })

  it('writes one line for the collection the stop cut short, as a stopped turn with the requests it had made', () => {
    expect(running.lines.map(timeless)).toEqual([
      expect.stringMatching(/^turn schedule=collect outcome=stopped ms=N failures=0 requests=\d+\n$/),
    ])
  })
})

describe('service-statistics, on a volume that holds what an earlier run collected', () => {
  it('answers the history it read at boot before it has collected anything', async () => {
    const stores = memoryStores()
    const npm = createFakeNpm('2026-09-11')
    await whileRunning(npm, { stores }, (running) => lineOf(running, COLLECTED))
    npm.mode = 'silent'
    const answer = await whileRunning(npm, { stores }, async (running) => {
      const response = await fetch(new URL('/v1/downloads', running.origin))
      return ((await response.json()) as DownloadsAnswer).frontier
    })
    expect(answer).toBe('2026-09-11')
  })

  it('finds on its first turn that npm has counted no new day, with one request', async () => {
    const stores = memoryStores()
    const npm = createFakeNpm('2026-09-11')
    await whileRunning(npm, { stores }, (running) => lineOf(running, COLLECTED))
    expect(await whileRunning(npm, { stores }, (running) => lineOf(running, UNCHANGED))).toBe(
      `${UNCHANGED} frontier=2026-09-11 packages=${TRACKED} pending=0 requests=1\n`
    )
  })
})

describe('service-statistics, on a store that fails', () => {
  it('exits with code 1 when the store cannot be read at boot', async () => {
    const stores = memoryStores()
    const failing = {
      ...stores,
      metadata: { ...stores.metadata, list: () => promiseReject(createError('the volume is gone')) as Promise<never> },
    }
    const refused = await refuseStatistics(createFakeNpm('2026-09-11'), { stores: failing })
    expect(refused.exitCode).toBe(1)
  })

  it('exits with code 1 when it cannot listen, having closed its store', async () => {
    let closed = 0
    const stores = { ...memoryStores(), close: () => promiseResolve(void (closed += 1)) }
    const npm = createFakeNpm('2026-09-11')
    const exitCode = await whileRunning(npm, {}, async (running) => {
      const refused = await refuseStatistics(npm, { stores, env: { PORT: new URL(running.origin).port } })
      return refused.exitCode
    })
    expect({ exitCode, closed }).toEqual({ exitCode: 1, closed: 1 })
  })

  it('writes a collection whose documents it could not write as a failed turn of kind fault', async () => {
    const stores = memoryStores()
    const losing = { ...stores, metadata: { ...stores.metadata, put: () => promiseResolve(null) } }
    const line = await whileRunning(createFakeNpm('2026-09-11'), { stores: losing }, (running) => lineOf(running, FAILED))
    expect(line).toContain('outcome=failed ms=N failures=1 kind=fault')
  })
})

describe('service-statistics, allowed to more than one site', () => {
  it('starts with a list written with a space after its comma, and lets the second site read it', async () => {
    const granted = await whileRunning(
      createFakeNpm('2026-09-11'),
      { env: { STATISTICS_ALLOWED_ORIGINS: `${SITE}, https://other.example` } },
      async (running) => {
        const response = await fetch(new URL('/v1/downloads', running.origin), { headers: { Origin: 'https://other.example' } })
        return response.headers.get('access-control-allow-origin')
      }
    )
    expect(granted).toBe('https://other.example')
  })

  it('lets a site a pattern matches read it', async () => {
    const preview = 'https://docs-4f2a9c1de-team.host.example'
    const granted = await whileRunning(
      createFakeNpm('2026-09-11'),
      { env: { STATISTICS_ALLOWED_ORIGINS: `${SITE},https://docs-*-team.host.example` } },
      async (running) => {
        const response = await fetch(new URL('/v1/downloads', running.origin), { headers: { Origin: preview } })
        return response.headers.get('access-control-allow-origin')
      }
    )
    expect(granted).toBe(preview)
  })

  it('grants no site that differs from a pattern only after its suffix', async () => {
    const granted = await whileRunning(
      createFakeNpm('2026-09-11'),
      { env: { STATISTICS_ALLOWED_ORIGINS: `${SITE},https://docs-*-team.host.example` } },
      async (running) => {
        const headers = { Origin: 'https://docs-4f2a9c1de-team.host.example.attacker.example' }
        const response = await fetch(new URL('/v1/downloads', running.origin), { headers })
        return response.headers.get('access-control-allow-origin')
      }
    )
    expect(granted).toBeNull()
  })
})

describe('service-statistics, started with an environment it cannot run in', () => {
  it('names the data directory it is missing', async () => {
    const refused = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_DATA_DIR: undefined } })
    expect(refused.output).toContain('STATISTICS_DATA_DIR (data) is missing; expected the absolute path of a directory')
  })

  it('refuses a data directory that is no absolute path', async () => {
    const refused = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_DATA_DIR: 'data' } })
    expect(refused.exitCode).toBe(78)
  })

  it('exits with code 78 when no site is allowed to read it', async () => {
    const refused = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_ALLOWED_ORIGINS: undefined } })
    expect(refused.exitCode).toBe(78)
  })

  it('names the variable it is missing', async () => {
    const refused = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_ALLOWED_ORIGINS: undefined } })
    expect(refused.output).toContain(
      'STATISTICS_ALLOWED_ORIGINS (site) is missing; expected a comma-separated list, each entry an https origin (scheme, host and optional port), or one whose host holds one "*" in its first label'
    )
  })

  it('refuses a log level the logging package does not have', async () => {
    const refused = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_LOG_LEVEL: 'verbose' } })
    expect(refused.output).toContain('STATISTICS_LOG_LEVEL (log) is malformed; expected one of none, error, warn, log, info and debug')
  })

  it('refuses a collection interval written without a unit', async () => {
    const refused = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_COLLECT_EVERY: '60' } })
    expect(refused.exitCode).toBe(78)
  })

  it('exits with code 78 for a collection interval of no time at all', async () => {
    const refused = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_COLLECT_EVERY: '0ms' } })
    expect(refused.exitCode).toBe(78)
  })

  it('names the interval and the range it must be in', async () => {
    const refused = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_COLLECT_EVERY: '0ms' } })
    expect(refused.output).toContain(
      'STATISTICS_COLLECT_EVERY (collector) is malformed; expected a duration from 1ms to 8784h such as 250ms, 30s, 5m or 1h'
    )
  })

  it('refuses a collection interval longer than the schedule runs on, without starting its listener', async () => {
    const refused = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_COLLECT_EVERY: '8785h' } })
    expect({ exitCode: refused.exitCode, started: refused.output.includes('started port=') }).toEqual({ exitCode: 78, started: false })
  })

  it('refuses a gap between requests longer than an hour, without starting its listener', async () => {
    const refused = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_REQUEST_GAP: '61m' } })
    expect({ exitCode: refused.exitCode, started: refused.output.includes('started port=') }).toEqual({ exitCode: 78, started: false })
  })

  it('refuses a gap written in hours where milliseconds were meant', async () => {
    const refused = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_REQUEST_GAP: '1000h' } })
    expect(refused.exitCode).toBe(78)
  })

  it('names the gap and the longest it may be', async () => {
    const refused = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_REQUEST_GAP: '61m' } })
    expect(refused.output).toContain(
      'STATISTICS_REQUEST_GAP (collector) is malformed; expected a duration of at most 1h such as 250ms, 30s, 5m or 1h'
    )
  })
})

describe('service-statistics, started with the longest gap between requests it accepts', () => {
  it('starts and answers its health probe', async () => {
    const status = await whileRunning(createFakeNpm('2026-09-11'), { env: { STATISTICS_REQUEST_GAP: '1h' } }, async (running) => {
      const response = await fetch(new URL('/healthz', running.origin))
      return response.status
    })
    expect(status).toBe(200)
  })
})
