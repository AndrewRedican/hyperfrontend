import type { RunningStatistics } from '../__test-utils__/run-statistics'
import { after, before } from 'node:test'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { createFakeGithub } from '../__test-utils__/fake-github'
import { createFakeNpm } from '../__test-utils__/fake-npm'
import { memoryStores, runStatistics, whileRunning } from '../__test-utils__/run-statistics'

/**
 * Waits until every schedule of a service has completed a turn.
 *
 * @param running - The service.
 * @returns Once each has.
 */
async function settled(running: RunningStatistics): Promise<void> {
  await waitUntil(
    () =>
      ['collect', 'facts', 'repository'].every((name) =>
        running.turns.some((line) => line.startsWith(`turn schedule=${name} outcome=completed`))
      ),
    { timeout: 10000, interval: 5 }
  )
}

/**
 * Asks for a badge.
 *
 * @param running - The service.
 * @param path - The badge's path and query.
 * @param headers - Headers of the request.
 * @returns The status, the headers and the image.
 */
async function badge(
  running: RunningStatistics,
  path: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: Headers; image: string }> {
  const response = await running.ask(path, { headers })
  return { status: response.status, headers: response.headers, image: await response.text() }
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

describe('the badges of a service that has read npm and GitHub', () => {
  const npm = createFakeNpm('2026-09-11')
  let running: RunningStatistics

  before(async () => {
    npm.version = '3.0.6'
    running = await runStatistics(npm)
    await settled(running)
  })

  after(async () => {
    await running.stop()
  })

  it.each([
    ['version', 'npm: v3.0.6'],
    ['downloads', 'downloads: 30/month'],
    ['license', 'license: MIT'],
    ['node', 'node: &gt;=18.0.0'],
    ['tree-shaking', 'tree shakeable: ✓'],
    ['isomorphic', 'isomorphic: no'],
    ['size', 'size: pending'],
  ])('draws the package badge %s', async (name, title) => {
    expect(titleOf((await badge(running, `/v1/badges/@hyperfrontend/nexus/${name}.svg`)).image)).toBe(title)
  })

  it.each([
    ['stars', 'stars: 12'],
    ['contributors', 'all contributors: 4'],
    ['license', 'license: MIT'],
  ])("draws the repository's badge %s", async (name, title) => {
    expect(titleOf((await badge(running, `/v1/repository/badges/${name}.svg`)).image)).toBe(title)
  })

  it('draws the isomorphic badge of a package the settings mark', async () => {
    expect(titleOf((await badge(running, '/v1/badges/@hyperfrontend/string-utils/isomorphic.svg')).image)).toBe('isomorphic: ✓')
  })

  it('draws the version in the dark look with the package named beside npm', async () => {
    expect(titleOf((await badge(running, '/v1/badges/@hyperfrontend/nexus/version.svg?theme=dark')).image)).toBe(
      '@hyperfrontend/nexus: v3.0.6'
    )
  })

  it('answers an image with the headers of a badge', async () => {
    const { headers } = await badge(running, '/v1/badges/@hyperfrontend/nexus/version.svg')
    expect({
      type: headers.get('content-type'),
      cache: headers.get('cache-control'),
      sniff: headers.get('x-content-type-options'),
      policy: headers.get('content-security-policy'),
      tag: headers.get('etag'),
    }).toEqual({
      type: 'image/svg+xml; charset=utf-8',
      cache: 'public, max-age=300, stale-while-revalidate=600, stale-if-error=604800',
      sniff: 'nosniff',
      policy: "default-src 'none'; style-src 'unsafe-inline'",
      tag: expect.stringMatching(/^W\/"[0-9a-f]{32}"$/),
    })
  })

  it('lets a pending badge be kept a minute', async () => {
    expect((await badge(running, '/v1/badges/@hyperfrontend/nexus/size.svg')).headers.get('cache-control')).toBe('public, max-age=60')
  })

  it('answers 304 to a request that holds the tag', async () => {
    const first = await badge(running, '/v1/repository/badges/stars.svg')
    const again = await badge(running, '/v1/repository/badges/stars.svg', { 'If-None-Match': first.headers.get('etag') as string })
    expect({ status: again.status, image: again.image }).toEqual({ status: 304, image: '' })
  })

  it.each([
    ['a package the settings do not track', '/v1/badges/@acme/app/version.svg'],
    ['a badge of no such name', '/v1/badges/@hyperfrontend/nexus/stars.svg'],
    ['a name of the table of badges itself', '/v1/badges/@hyperfrontend/nexus/toString'],
    ['a repository badge of no such name', '/v1/repository/badges/version.svg'],
    ['a name of the table of repository badges itself', '/v1/repository/badges/constructor'],
  ])('answers 404 with no image for %s', async (_case, path) => {
    const answer = await badge(running, path)
    expect({ status: answer.status, image: answer.image.includes('<svg') }).toEqual({ status: 404, image: false })
  })

  it.each([
    ['another look', '?theme=light'],
    ['a look given twice', '?theme=dark&theme=dark'],
    ['another name', '?project=lib-nexus'],
    ['an empty query', '?'],
  ])('answers 400 for %s', async (_case, query) => {
    expect((await badge(running, `/v1/badges/@hyperfrontend/nexus/version.svg${query}`)).status).toBe(400)
  })
})

describe('the badges of a service that has read nothing yet', () => {
  it.each([
    ['/v1/badges/@hyperfrontend/nexus/version.svg', 'npm: pending'],
    ['/v1/badges/@hyperfrontend/nexus/downloads.svg', 'downloads: pending'],
    ['/v1/badges/@hyperfrontend/nexus/license.svg', 'license: pending'],
    ['/v1/badges/@hyperfrontend/nexus/node.svg', 'node: pending'],
    ['/v1/badges/@hyperfrontend/nexus/tree-shaking.svg', 'tree shakeable: pending'],
    ['/v1/badges/@hyperfrontend/nexus/unpacked.svg', 'unpacked: pending'],
    ['/v1/repository/badges/stars.svg', 'stars: pending'],
    ['/v1/repository/badges/contributors.svg', 'all contributors: pending'],
    ['/v1/repository/badges/license.svg', 'license: pending'],
  ])('draws %s as pending', async (path, title) => {
    const npm = createFakeNpm('2026-09-11')
    npm.mode = 'silent'
    const github = createFakeGithub()
    github.mode = 'silent'
    const image = await whileRunning(npm, { github }, async (running) => (await badge(running, path)).image)
    expect(titleOf(image)).toBe(title)
  })
})

describe('the badges of a service started again on the volume an earlier run filled', () => {
  it.each([
    ['/v1/badges/@hyperfrontend/nexus/version.svg', 'npm: v1.0.0'],
    ['/v1/repository/badges/stars.svg', 'stars: 12'],
  ])('draws %s from what it read at boot, asking nothing outside', async (path, title) => {
    const stores = memoryStores()
    await whileRunning(createFakeNpm('2026-09-11'), { stores }, settled)
    const npm = createFakeNpm('2026-09-11')
    npm.mode = 'silent'
    const github = createFakeGithub()
    github.mode = 'silent'
    const image = await whileRunning(npm, { stores, github }, async (running) => (await badge(running, path)).image)
    expect(titleOf(image)).toBe(title)
  })
})

describe('the badges of a service that reads a new version', () => {
  it('draws the new version once its facts are read again', async () => {
    const npm = createFakeNpm('2026-09-11')
    const title = await whileRunning(npm, {}, async (running) => {
      await settled(running)
      const first = await badge(running, '/v1/badges/@hyperfrontend/nexus/version.svg')
      npm.version = '1.1.0'
      return waitUntil(
        async () => {
          const next = titleOf((await badge(running, '/v1/badges/@hyperfrontend/nexus/version.svg')).image)
          return next !== titleOf(first.image) ? next : undefined
        },
        { timeout: 10000, interval: 10 }
      )
    })
    expect(title).toBe('npm: v1.1.0')
  })
})
