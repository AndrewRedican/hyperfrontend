import type { CoverageTotals, EndedTaskReport, RunPlan } from '@hyperfrontend/forge/runs'
import type { MetadataStore } from '@hyperfrontend/server/store'
import type { Answer, Running, Session } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ended, endedTask, MAIN_PLAN, NOW, running } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'

/**
 * Totals whose lines are as given and whose branches and functions are complete.
 *
 * @param covered - The lines covered.
 * @param total - How many lines the run found.
 * @returns The three counts a test task reports.
 */
function totals(covered: number, total: number): CoverageTotals {
  return { lines: { covered, total }, branches: { covered: 1, total: 1 }, functions: { covered: 1, total: 1 } }
}

/**
 * The report of a test task that succeeded with coverage.
 *
 * @param id - The task.
 * @param coverage - What it measured.
 * @returns The report.
 */
function tested(id: string, coverage: CoverageTotals): EndedTaskReport {
  return { ...endedTask(id), coverage }
}

/**
 * The title an image carries.
 *
 * @param answer - The service's answer.
 * @returns The text of its title.
 */
function titleOf(answer: Answer): string {
  return /<title>(.*)<\/title>/.exec(answer.body as string)?.[1] ?? ''
}

/**
 * A memory store that counts every read of a document and every listing.
 *
 * @returns The store and its count.
 */
function countingStore(): { readonly metadata: MetadataStore; readonly reads: { count: number } } {
  const inner = memoryMetadataStore({ maxDocumentBytes: 8388608 }, { now: () => NOW })
  const reads = { count: 0 }
  return {
    reads,
    metadata: {
      get: (tenant, collection, id) => {
        reads.count += 1
        return inner.get(tenant, collection, id)
      },
      put: (tenant, collection, id, value, version) => inner.put(tenant, collection, id, value, version),
      delete: (tenant, collection, id, version) => inner.delete(tenant, collection, id, version),
      list: (tenant, collection, query) => {
        reads.count += 1
        return inner.list(tenant, collection, query)
      },
    },
  }
}

describe('the badges of a project', () => {
  let service: Running
  let runs = 100

  /**
   * Opens and plans a main run heard of a second after the one before.
   *
   * @param plan - The plan; the sample main plan when omitted.
   * @returns The session.
   */
  async function planned(plan: RunPlan = MAIN_PLAN): Promise<Session> {
    service.clock.now += 1000
    const session = service.session({ kind: 'main', run: `${(runs += 1)}` })
    await session.open()
    await session.plan(plan)
    return session
  }

  /**
   * Asks for an image.
   *
   * @param path - The path and query after the tenant.
   * @returns The answer.
   */
  function ask(path: string): Promise<Answer> {
    return service.send('GET', `/v1/${TENANT}/${path}`)
  }

  before(async () => {
    service = await runRunState()
    const session = await planned()
    await session.leg(running('linux'))
    await session.tasks('linux', [tested('forge:test', totals(983, 1000)), endedTask('forge:lint'), tested('server:test', totals(0, 0))])
    await session.leg(ended('linux'))
    await session.leg(running('windows'))
    await session.tasks('windows', [tested('forge:test', totals(10, 10))])
    await session.leg(ended('windows'))
    await session.end()
  })

  after(async () => {
    await service.stop()
  })

  it('draws a held project in both looks, with the label ground of each', async () => {
    const [plain, dark] = [await ask('badge.svg?project=%40acme%2Fforge'), await ask('badge.svg?project=%40acme%2Fforge&theme=dark')]
    expect({
      plain: [titleOf(plain), (plain.body as string).includes('fill="#555"')],
      dark: [titleOf(dark), (dark.body as string).includes('fill="#161b26"')],
    }).toEqual({ plain: ['build: passing', true], dark: ['build: passing', true] })
  })

  it("draws the passing ground in shields' bright green", async () => {
    expect((await ask('badge.svg?project=lib-server')).body).toEqual(expect.stringContaining('fill="#4b0"'))
  })

  it("draws a project's lines on the coverage leg, floored to one decimal", async () => {
    expect(titleOf(await ask('coverage.svg?project=%40acme%2Fforge'))).toBe('coverage: 98.3%')
  })

  it('draws no data for a project whose test found no line', async () => {
    expect(titleOf(await ask('coverage.svg?project=lib-server&theme=dark'))).toBe('coverage: no data')
  })

  it('draws no status and no data for a name no write gave a document, in both looks', async () => {
    expect(
      await Promise.all(
        [
          'badge.svg?project=lib-none',
          'badge.svg?project=lib-none&theme=dark',
          'coverage.svg?project=lib-none',
          'coverage.svg?project=lib-none&theme=dark',
        ].map(async (path) => titleOf(await ask(path)))
      )
    ).toEqual(['build: no status', 'build: no status', 'coverage: no data', 'coverage: no data'])
  })

  it.each([
    ['a theme given twice', 'badge.svg?project=lib-server&theme=dark&theme=dark'],
    ['another theme', 'badge.svg?project=lib-server&theme=light'],
    ['an empty theme', 'coverage.svg?theme='],
    ['a theme with no value', 'coverage.svg?theme'],
    ['another parameter', 'badge.svg?project=lib-server&style=flat'],
    ['a project given twice', 'coverage.svg?project=lib-server&project=lib-server'],
    ['a project out of shape', 'badge.svg?project=a%20b'],
    ['a project badly encoded', 'badge.svg?project=%E0%A4%A'],
  ])('answers 400 with no image to %s', async (_, path) => {
    const answer = await ask(path)
    expect({ status: answer.status, image: (answer.headers.get('content-type') ?? '').startsWith('image/') }).toEqual({
      status: 400,
      image: false,
    })
  })

  it('answers 404 with no image for a tenant nobody may read', async () => {
    const answer = await service.send('GET', '/v1/acme-private/coverage.svg?project=lib-server')
    expect({ status: answer.status, image: (answer.headers.get('content-type') ?? '').startsWith('image/') }).toEqual({
      status: 404,
      image: false,
    })
  })

  it('answers 400 for a tenant out of shape', async () => {
    expect((await service.send('GET', '/v1/Acme/badge.svg')).status).toBe(400)
  })

  it('says a badge is never sniffed, runs no script, and may stand stale', async () => {
    const answer = await ask('coverage.svg?project=%40acme%2Fforge')
    expect({
      sniff: answer.headers.get('x-content-type-options'),
      policy: answer.headers.get('content-security-policy'),
      cache: answer.headers.get('cache-control'),
    }).toEqual({
      sniff: 'nosniff',
      policy: "default-src 'none'; style-src 'unsafe-inline'",
      cache: 'public, max-age=300, stale-while-revalidate=600, stale-if-error=604800',
    })
  })

  it('answers 304 to a reader that holds a drawn image', async () => {
    const first = await ask('coverage.svg?project=%40acme%2Fforge')
    const again = await service.send('GET', `/v1/${TENANT}/coverage.svg?project=%40acme%2Fforge`, null, undefined, {
      'If-None-Match': first.headers.get('etag') ?? '',
    })
    expect(again.status).toBe(304)
  })

  it('keeps a held image for 30 seconds before it draws it again from the store', async () => {
    await ask('badge.svg?project=lib-server&theme=dark')
    const session = await planned()
    await session.leg(running('linux'))
    await session.tasks('linux', [endedTask('server:test', 'failure')])
    const kept = titleOf(await ask('badge.svg?project=lib-server&theme=dark'))
    service.clock.now += 30_000
    expect([kept, titleOf(await ask('badge.svg?project=lib-server&theme=dark'))]).toEqual(['build: passing', 'build: failing'])
  })
})

describe('the badges of a name nothing wrote', () => {
  let service: Running
  const store = countingStore()

  before(async () => {
    service = await runRunState({ stores: { metadata: store.metadata } })
  })

  after(async () => {
    await service.stop()
  })

  // why: 10,000 names outnumber the badge cache, and as many round trips over a socket take seconds on a quiet host and far more on a loaded runner, so the bound is the work's own, not the default
  it('answers 10,000 distinct names from the images made at boot, reading nothing from the store', async () => {
    const before = store.reads.count
    const titles = new Set<string>()
    for (let batch = 0; batch < 100; batch += 1) {
      const answers = await Promise.all(
        Array.from({ length: 100 }, (_, index) =>
          service.send('GET', `/v1/${TENANT}/${index % 2 === 0 ? 'badge' : 'coverage'}.svg?project=lib-${batch}-${index}`)
        )
      )
      for (const answer of answers) titles.add(titleOf(answer))
    }
    expect({ titles: [...titles].sort(), reads: store.reads.count - before }).toEqual({
      titles: ['build: no status', 'coverage: no data'],
      reads: 0,
    })
  }, 120_000)
})

describe('the limits of the badge reads', () => {
  let service: Running

  before(async () => {
    service = await runRunState({ env: { RUN_STATE_READS_PER_MINUTE: '2' } })
  })

  after(async () => {
    await service.stop()
  })

  it('counts no badge read, while the JSON reads are counted', async () => {
    const badges = []
    for (let read = 0; read < 5; read += 1) badges.push((await service.send('GET', `/v1/${TENANT}/badge.svg?project=lib-server`)).status)
    const json = []
    for (let read = 0; read < 3; read += 1) json.push((await service.send('GET', `/v1/${TENANT}/status?project=lib-server`)).status)
    expect({ badges, json }).toEqual({ badges: [200, 200, 200, 200, 200], json: [200, 200, 429] })
  })
})
