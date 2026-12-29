import type { FakeGithub } from './__test-utils__/fake-github'
import type { PackagesAnswer } from './packages'
import type { ReleasesAnswer } from './releases'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import config from '../service.config'
import { createFakeGithub } from './__test-utils__/fake-github'
import { createFakeNpm } from './__test-utils__/fake-npm'
import { runStatistics, whileRunning } from './__test-utils__/run-statistics'

/**
 * Waits for a line of a schedule's turn.
 *
 * @param turns - The turn lines written so far, read again at each try.
 * @param start - What the line begins with.
 * @returns The line, its duration written as `ms=N`.
 */
function turnLine(turns: () => string[], start: string): Promise<string> {
  return waitUntil(
    () =>
      turns()
        .find((line) => line.startsWith(start))
        ?.replace(/ ms=\d+/, ' ms=N'),
    { timeout: 10000, interval: 5 }
  )
}

describe('GET /v1/packages', () => {
  it('lists every tracked package with its facts, its month of downloads and no size yet, and the repository', async () => {
    const npm = createFakeNpm('2026-09-11')
    const answer = await whileRunning(npm, {}, async (running) => {
      await turnLine(() => running.turns, 'turn schedule=repository outcome=completed')
      await turnLine(() => running.turns, 'turn schedule=facts outcome=completed')
      await turnLine(() => running.turns, 'turn schedule=collect outcome=completed')
      return (await (await running.ask('/v1/packages')).json()) as PackagesAnswer
    })
    expect({
      count: answer.packages.length,
      nexus: answer.packages.find((entry) => entry.package === '@hyperfrontend/nexus'),
      repository: answer.repository,
    }).toEqual({
      count: config.immutable.packages.length,
      nexus: {
        package: '@hyperfrontend/nexus',
        version: '1.0.0',
        license: 'MIT',
        node: '>=18.0.0',
        sideEffects: false,
        publishedAt: '2026-09-11T09:00:00.000Z',
        downloads30: 30,
        size: null,
        checkedAt: '2026-09-12T12:00:00.000Z',
      },
      repository: { stars: 12, contributors: 4, license: 'MIT', checkedAt: '2026-09-12T12:00:00.000Z' },
    })
  })

  it('lists every member as null while nothing is known, reusable for five minutes', async () => {
    const npm = createFakeNpm('2026-09-11')
    npm.mode = 'silent'
    const github = createFakeGithub()
    github.mode = 'silent'
    const seen = await whileRunning(npm, { github }, async (running) => {
      const response = await running.ask('/v1/packages')
      const answer = (await response.json()) as PackagesAnswer
      return { cache: response.headers.get('cache-control'), first: answer.packages[0], repository: answer.repository }
    })
    expect(seen).toEqual({
      cache: 'public, max-age=300',
      first: {
        package: config.immutable.packages[0],
        version: null,
        license: null,
        node: null,
        sideEffects: null,
        publishedAt: null,
        downloads30: null,
        size: null,
        checkedAt: null,
      },
      repository: { stars: null, contributors: null, license: null, checkedAt: null },
    })
  })
})

describe('GET /v1/releases', () => {
  it('lists every tracked package with the versions npm published and the time of each', async () => {
    const npm = createFakeNpm('2026-09-11')
    const answer = await whileRunning(npm, {}, async (running) => {
      await turnLine(() => running.turns, 'turn schedule=facts outcome=completed')
      return (await (await running.ask('/v1/releases')).json()) as ReleasesAnswer
    })
    expect({
      schema: answer.schema,
      packages: answer.packages.map((entry) => entry.package),
      nexus: answer.packages.find((entry) => entry.package === '@hyperfrontend/nexus'),
    }).toEqual({
      schema: 1,
      packages: config.immutable.packages,
      nexus: { package: '@hyperfrontend/nexus', versions: [{ version: '1.0.0', publishedAt: '2026-09-11T09:00:00.000Z' }] },
    })
  })

  it('lists every package with no versions while nothing is known, reusable for five minutes', async () => {
    const npm = createFakeNpm('2026-09-11')
    npm.mode = 'silent'
    const seen = await whileRunning(npm, {}, async (running) => {
      const response = await running.ask('/v1/releases')
      const answer = (await response.json()) as ReleasesAnswer
      return { status: response.status, cache: response.headers.get('cache-control'), first: answer.packages[0] }
    })
    expect(seen).toEqual({
      status: 200,
      cache: 'public, max-age=300',
      first: { package: config.immutable.packages[0], versions: [] },
    })
  })
})

describe('the read limits', () => {
  it('answers 429 with a time to ask again to an address past its reads of a minute', async () => {
    const npm = createFakeNpm('2026-09-11')
    const statuses = await whileRunning(npm, { env: { STATISTICS_READS_PER_MINUTE: '2' } }, async (running) => {
      const read = async (): Promise<string> => {
        const response = await running.ask('/v1/packages')
        return `${response.status} ${response.headers.get('retry-after') ?? '-'}`
      }
      return [await read(), await read(), await read()]
    })
    expect(statuses).toEqual(['200 -', '200 -', expect.stringMatching(/^429 \d+$/)])
  })

  it('counts the history and the package list together', async () => {
    const npm = createFakeNpm('2026-09-11')
    const status = await whileRunning(npm, { env: { STATISTICS_READS_PER_MINUTE: '1' } }, async (running) => {
      await running.ask('/v1/downloads')
      return (await running.ask('/v1/packages')).status
    })
    expect(status).toBe(429)
  })

  it('counts the release list with them', async () => {
    const npm = createFakeNpm('2026-09-11')
    const status = await whileRunning(npm, { env: { STATISTICS_READS_PER_MINUTE: '1' } }, async (running) => {
      await running.ask('/v1/packages')
      return (await running.ask('/v1/releases')).status
    })
    expect(status).toBe(429)
  })

  it('counts a read of the head of an answer as a read', async () => {
    const npm = createFakeNpm('2026-09-11')
    const status = await whileRunning(npm, { env: { STATISTICS_READS_PER_MINUTE: '1' } }, async (running) => {
      await running.ask('/v1/packages', { method: 'HEAD' })
      return (await running.ask('/v1/packages')).status
    })
    expect(status).toBe(429)
  })

  it('counts no badge, health or readiness probe', async () => {
    const npm = createFakeNpm('2026-09-11')
    const statuses = await whileRunning(npm, { env: { STATISTICS_READS_PER_MINUTE: '1' } }, async (running) => {
      const paths = [
        '/v1/badges/@hyperfrontend/nexus/version.svg',
        '/v1/repository/badges/stars.svg',
        '/healthz',
        '/readyz',
        '/v1/packages',
      ]
      const answered: number[] = []
      for (const path of [...paths, ...paths.slice(0, 4)]) answered.push((await running.ask(path)).status)
      return answered
    })
    expect(statuses).toEqual([200, 200, 200, 200, 200, 200, 200, 200, 200])
  })

  it('counts each client by the address the gateway forwarded', async () => {
    const npm = createFakeNpm('2026-09-11')
    const env = { STATISTICS_READS_PER_MINUTE: '1' }
    const statuses = await whileRunning(npm, { env }, async (running) => {
      const from = async (address: string): Promise<number> =>
        (await running.ask('/v1/packages', { headers: { 'X-Forwarded-For': address } })).status
      return [await from('203.0.113.7'), await from('203.0.113.8'), await from('203.0.113.7')]
    })
    expect(statuses).toEqual([200, 200, 429])
  })
})

describe('the lines of the facts and repository turns', () => {
  it('writes a facts turn with what it found and the requests it made', async () => {
    const npm = createFakeNpm('2026-09-11')
    const line = await whileRunning(npm, {}, (running) => turnLine(() => running.turns, 'turn schedule=facts outcome=completed'))
    const tracked = config.immutable.packages.length
    expect(line).toBe(
      `turn schedule=facts outcome=completed ms=N failures=0 requests=${2 * tracked} result=changed packages=${tracked} unknown=0 verified=0 blobs=0\n`
    )
  })

  it('writes a facts turn in which npm failed as a failed turn of kind unavailable', async () => {
    const npm = createFakeNpm('2026-09-11')
    npm.mode = 'failing'
    const line = await whileRunning(npm, {}, (running) => turnLine(() => running.turns, 'turn schedule=facts outcome=failed'))
    expect(line).toContain('result=unchanged packages=0 unknown=0 verified=0 blobs=0 kind=unavailable')
  })

  it('writes a repository turn with what it found', async () => {
    const npm = createFakeNpm('2026-09-11')
    const line = await whileRunning(npm, {}, (running) => turnLine(() => running.turns, 'turn schedule=repository outcome=completed'))
    expect(line).toBe('turn schedule=repository outcome=completed ms=N failures=0 requests=2 result=changed\n')
  })

  it('writes a reading GitHub refused for its rate once a turn, as completed with its kind', async () => {
    const npm = createFakeNpm('2026-09-11')
    const github = createFakeGithub()
    github.mode = 'rate-limited'
    const line = await whileRunning(npm, { github }, (running) =>
      turnLine(() => running.turns, 'turn schedule=repository outcome=completed')
    )
    expect(line).toBe('turn schedule=repository outcome=completed ms=N failures=0 requests=1 result=rate-limited kind=rate-limited\n')
  })

  it('writes a repository turn a stop cut short with the failure the stop caused', async () => {
    const npm = createFakeNpm('2026-09-11')
    const github = createFakeGithub()
    github.mode = 'silent'
    const running = await runStatistics(npm, { github })
    await waitUntil(() => github.requests.length > 0, { timeout: 10000, interval: 5 })
    await running.stop()
    expect(await turnLine(() => running.turns, 'turn schedule=repository outcome=stopped')).toContain('kind=unavailable')
  })

  it('writes a repository turn GitHub refused as a failed turn of kind unavailable', async () => {
    const npm = createFakeNpm('2026-09-11')
    const github = createFakeGithub()
    const refusing: FakeGithub = { ...github, fetch: () => promiseResolve(new Response('', { status: 500 })) }
    const line = await whileRunning(npm, { github: refusing }, (running) =>
      turnLine(() => running.turns, 'turn schedule=repository outcome=failed')
    )
    expect(line).toContain('kind=unavailable')
  })

  it('asks GitHub with the token the environment sets', async () => {
    const npm = createFakeNpm('2026-09-11')
    const github = createFakeGithub()
    await whileRunning(npm, { github, env: { STATISTICS_REPOSITORY_TOKEN: 'a-token' } }, (running) =>
      turnLine(() => running.turns, 'turn schedule=repository outcome=completed')
    )
    expect(github.requests[0]?.headers['Authorization']).toBe('Bearer a-token')
  })
})
