import type { PagesForge } from '../__test-utils__/pages'
import type { SpecForge } from '../__test-utils__/service'
import type { RecordingShield } from '../__test-utils__/shield'
import type { Entered, PageDeps } from './visit'
import { after, before } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { promiseReject, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { startPages } from '../__test-utils__/pages'
import { startForge } from '../__test-utils__/service'
import { recordingShield } from '../__test-utils__/shield'
import { WAIT_MS } from '../__test-utils__/wait'
import { createPool } from '../git/slots'
import { inPageSlot } from './visit'

const BIG = '/acme/public/raw/big/big/big.bin'
const NOBODY = { anonymous: true } as unknown as Entered
const CLOCK = { now: () => 0, setTimeout: () => undefined, clearTimeout: () => undefined }

/**
 * Reads the anonymous bytes an instance has counted this hour, as its owner's API tells them.
 *
 * @param pages - The instance.
 * @returns The bytes.
 */
async function counted(pages: PagesForge): Promise<number> {
  return JSON.parse((await pages.api('GET', '/status', pages.owner)).body).budgets.instance.bytes
}

/**
 * Starts an instance under budgets and spends them: nobody reads one file of 1,500,000 bytes, and the instance has counted it.
 *
 * @param root - A directory of the spec's own.
 * @param env - The budgets that differ from the defaults.
 * @returns The instance, with more than 1,048,576 anonymous bytes counted.
 */
async function spent(root: string, env: Readonly<Record<string, string>>): Promise<PagesForge> {
  const pages = await startPages(root, { big: true }, { env })
  await pages.bytes('GET', BIG)
  await waitUntil(async () => (await counted(pages)) >= 1500000, { timeout: WAIT_MS })
  return pages
}

/**
 * Keeps what a refusal of a budget says.
 *
 * @param pages - The instance.
 * @param path - The path asked for.
 * @param cookie - A session's cookie, or none for nobody.
 * @param method - The HTTP method; `GET` when omitted.
 * @returns The status and the seconds to wait.
 */
async function refusal(pages: PagesForge, path: string, cookie?: string, method = 'GET'): Promise<readonly (number | string | null)[]> {
  const answer = await pages.forge.send(method, path, cookie === undefined ? {} : { Cookie: cookie })
  return [answer.status, answer.headers.get('retry-after')]
}

describe('a page of a namespace the settings do not list', () => {
  const temp = useTempDir({ scope: 'all' })
  const shield: RecordingShield = recordingShield()
  let forge: SpecForge

  /**
   * Asks for a path and reads what the shield was told about it.
   *
   * @param path - What is asked for.
   * @param headers - The request's headers.
   * @returns The status and the codes reported for the path.
   */
  const judged = async (path: string, headers: Readonly<Record<string, string>> = {}): Promise<readonly (number | string)[]> => {
    const answer = await forge.send('GET', path, headers)
    return [answer.status, ...shield.offences.filter((offence) => offence.path === path).map((offence) => offence.code)]
  }

  before(async () => {
    forge = await startForge({ dataDir: temp.path, options: { shield: () => shield } })
  })

  after(async () => {
    await forge.stop()
  })

  it.each([
    ['the namespace', '/wp-admin'],
    ['a repository', '/wp-admin/a'],
    ['a directory', '/wp-admin/b/tree/main'],
    ['a file', '/wp-admin/c/blob/main/x'],
    ["a file's bytes", '/wp-admin/d/raw/main/x'],
    ['the commits', '/wp-admin/e/commits/main'],
    ['the changes', '/wp-admin/j/changes/main'],
    ['a directory unfolded', `/wp-admin/k/fold/${'a'.repeat(40)}/x`],
    ['the first lines of a file', `/wp-admin/l/peek/${'a'.repeat(40)}/x`],
    ['a commit', `/wp-admin/f/commit/${'a'.repeat(40)}`],
    ['a comparison', '/wp-admin/g/compare/main...other'],
    ['the branches', '/wp-admin/h/branches'],
    ['the tags', '/wp-admin/i/tags'],
  ])('hands the page of %s to the judge of scanner paths and answers an unknown path', async (_name, path) => {
    expect(await judged(path)).toEqual([404, 'scan.wordpress'])
  })

  it('reports a dot file at the root', async () => {
    expect(await judged('/.env')).toEqual([404, 'scan.dotfile'])
  })

  it('reports a path into a Git directory', async () => {
    expect(await judged('/.git/config')).toEqual([404, 'scan.vcs'])
  })

  it('reports nothing for an ordinary name', async () => {
    expect(await judged('/unknown/widgets')).toEqual([404])
  })

  it('reports nothing for a scanner-shaped name in a namespace the settings list', async () => {
    expect(await judged('/acme/wp-admin')).toEqual([404])
  })

  it.each(['cross-site', 'same-site', 'same-origin'])('reports nothing a browser marks %s', async (site) => {
    expect(await judged(`/wp-admin/${site}`, { 'Sec-Fetch-Site': site })).toEqual([404])
  })

  it('says in its log that a path a browser was sent to was not reported', async () => {
    await forge.send('GET', '/wp-admin/logged', { 'Sec-Fetch-Site': 'cross-site' })
    expect(forge.written.some((line) => line.includes('tripwire=scan.wordpress') && line.includes('tripwire-reported=no'))).toBe(true)
  })

  it.each([
    ['a dot file at the root', '/.env', '/unknown'],
    ['a path into a Git directory', '/.git/config', '/unknown/config'],
  ])('answers %s as it answers any unknown path', async (_name, path, ordinary) => {
    const [scanner, other] = [await forge.send('GET', path), await forge.send('GET', ordinary)]
    expect([scanner.status, scanner.body, scanner.headers.get('content-type')]).toEqual([
      other.status,
      other.body,
      other.headers.get('content-type'),
    ])
  })
})

describe('the anonymous bytes an instance counts', () => {
  const temp = useTempDir()

  it('counts a page answered to nobody', async () => {
    const pages = await startPages(temp.path)
    const answer = await pages.forge.send('GET', '/acme/public')
    const bytes = await waitUntil(async () => (await counted(pages)) || undefined, { timeout: WAIT_MS })
    await pages.forge.stop()
    expect(bytes).toBe(Buffer.byteLength(answer.body))
  })

  it('counts a page of repositories answered to nobody', async () => {
    const pages = await startPages(temp.path)
    const answer = await pages.forge.send('GET', '/')
    const bytes = await waitUntil(async () => (await counted(pages)) || undefined, { timeout: WAIT_MS })
    await pages.forge.stop()
    expect(bytes).toBe(Buffer.byteLength(answer.body))
  })

  it('counts the bytes of a file answered to nobody', async () => {
    const pages = await startPages(temp.path)
    await pages.bytes('GET', '/acme/public/raw/main/docs/guide.md')
    const bytes = await waitUntil(async () => (await counted(pages)) || undefined, { timeout: WAIT_MS })
    await pages.forge.stop()
    expect(bytes).toBe(41)
  })

  it.each([
    ['a page', '/acme/public'],
    ['a page of repositories', '/acme'],
  ])('counts the head of %s as the page it was built for', async (_name, path) => {
    const pages = await startPages(temp.path)
    await pages.forge.send('HEAD', path)
    const bytes = await waitUntil(async () => (await counted(pages)) || undefined, { timeout: WAIT_MS })
    // how: the page is read only once its head was counted, so what was counted is the head's alone
    const page = await pages.forge.send('GET', path)
    await pages.forge.stop()
    expect(bytes).toBe(Buffer.byteLength(page.body))
  })

  it.each([
    ['the rows of a directory unfolded', 'fold', 'docs'],
    ['the first lines of a file', 'peek', 'docs/guide.md'],
  ])('counts %s answered to nobody', async (_name, word, path) => {
    const pages = await startPages(temp.path)
    const answer = await pages.forge.send('GET', `/acme/public/${word}/${pages.history.main}/${path}`)
    const bytes = await waitUntil(async () => (await counted(pages)) || undefined, { timeout: WAIT_MS })
    await pages.forge.stop()
    expect(bytes).toBe(Buffer.byteLength(answer.body))
  })

  it("counts nothing for the head of a file's bytes, which sends none, nor for a person", async () => {
    const pages = await startPages(temp.path)
    await pages.forge.send('HEAD', '/acme/public/raw/main/docs/guide.md')
    await pages.forge.send('GET', '/acme/public', { Cookie: pages.owner })
    await pages.forge.send('HEAD', '/acme/public', { Cookie: pages.owner })
    await pages.forge.send('GET', `/acme/public/fold/${pages.history.main}/docs`, { Cookie: pages.owner })
    await pages.forge.send('GET', `/acme/public/peek/${pages.history.main}/docs/guide.md`, { Cookie: pages.owner })
    await pages.forge.send('GET', '/acme/public/raw/main/docs/guide.md', { Cookie: pages.owner })
    const bytes = await counted(pages)
    await pages.forge.stop()
    expect(bytes).toBe(0)
  })

  it('counts nothing for a person who collaborates on nothing', async () => {
    const pages = await startPages(temp.path)
    const stranger = await pages.person('stranger')
    await pages.forge.send('GET', '/acme/public', { Cookie: stranger })
    await pages.forge.send('GET', '/acme/public/raw/main/docs/guide.md', { Cookie: stranger })
    // how: nobody's read after the stranger's, so the count waited on holds the stranger's bytes if any were counted
    await pages.bytes('GET', '/acme/public/raw/main/docs/guide.md')
    const bytes = await waitUntil(async () => (await counted(pages)) || undefined, { timeout: WAIT_MS })
    await pages.forge.stop()
    expect(bytes).toBe(41)
  })
})

describe("an address past its day's anonymous bytes", () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge

  before(async () => {
    pages = await spent(temp.path, { FORGE_ANONYMOUS_BYTES_PER_DAY: '1048576' })
  })

  after(async () => {
    await pages.forge.stop()
  })

  it.each([
    ['a page', '/acme/public'],
    ['the head of a page', '/acme/public'],
    ['a page of repositories', '/'],
    ['the About page', '/-/about'],
    ['the changes of a branch', '/acme/public/changes/main'],
    ["a file's bytes", '/acme/public/raw/main/docs/guide.md'],
  ])('is refused %s until the day ends', async (name, path) => {
    expect(await refusal(pages, path, undefined, name.startsWith('the head') ? 'HEAD' : 'GET')).toEqual([429, '86400'])
  })

  it.each([
    ['the rows of a directory unfolded', 'fold', 'docs'],
    ['the first lines of a file', 'peek', 'docs/guide.md'],
  ])('is refused %s until the day ends', async (_name, word, path) => {
    expect(await refusal(pages, `/acme/public/${word}/${pages.history.main}/${path}`)).toEqual([429, '86400'])
  })

  it('is refused nothing once a person signed in from it', async () => {
    expect(await refusal(pages, '/acme/public', pages.owner)).toEqual([200, null])
  })
})

describe("a repository past its hour's anonymous bytes", () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge

  before(async () => {
    pages = await spent(temp.path, { FORGE_REPOSITORY_ANONYMOUS_BYTES_PER_HOUR: '1048576' })
  })

  after(async () => {
    await pages.forge.stop()
  })

  it.each([
    ['its pages', '/acme/public/tree/main/docs'],
    ['its changes', '/acme/public/changes/main'],
    ['the bytes of its files', '/acme/public/raw/main/docs/guide.md'],
  ])('refuses nobody %s until the hour ends', async (_name, path) => {
    expect(await refusal(pages, path)).toEqual([503, '3600'])
  })

  it.each([
    ['the rows of a directory unfolded', 'fold', 'docs'],
    ['the first lines of a file', 'peek', 'docs/guide.md'],
  ])('refuses nobody %s until the hour ends', async (_name, word, path) => {
    expect(await refusal(pages, `/acme/public/${word}/${pages.history.main}/${path}`)).toEqual([503, '3600'])
  })

  it.each([
    ['the pages of another repository', '/acme/empty'],
    ['the pages of repositories', '/acme'],
    ['the About page', '/-/about'],
  ])('still answers nobody %s', async (_name, path) => {
    expect(await refusal(pages, path)).toEqual([200, null])
  })

  it('still answers a person its pages', async () => {
    expect(await refusal(pages, '/acme/public/tree/main/docs', pages.owner)).toEqual([200, null])
  })
})

describe("an instance past its hour's anonymous bytes", () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge

  before(async () => {
    pages = await spent(temp.path, { FORGE_ANONYMOUS_BYTES_PER_HOUR: '1048576' })
  })

  after(async () => {
    await pages.forge.stop()
  })

  it.each([
    ['a page', '/acme/empty'],
    ['a page of repositories', '/'],
    ['the About page', '/-/about'],
    ["a file's bytes", '/acme/public/raw/main/docs/guide.md'],
  ])('refuses nobody %s until the hour ends', async (_name, path) => {
    expect(await refusal(pages, path)).toEqual([503, '3600'])
  })

  it('still answers a person', async () => {
    expect(await refusal(pages, '/acme/public/raw/main/docs/guide.md', pages.owner)).toEqual([200, null])
  })
})

describe("a page's slot", () => {
  it('is 503 busy when none came', async () => {
    const deps = { runtime: { pools: { pages: { acquire: () => promiseResolve(null) } } } } as unknown as PageDeps
    await expect(inPageSlot(deps, NOBODY, new AbortController().signal, () => promiseResolve(1))).rejects.toThrow('busy')
  })

  it('answers what the calls made under it answered', async () => {
    const deps = { runtime: { pools: { pages: createPool(2, CLOCK) } } } as unknown as PageDeps
    expect(await inPageSlot(deps, NOBODY, new AbortController().signal, () => promiseResolve('listing'))).toBe('listing')
  })

  it('is given back when the calls made under it fail', async () => {
    const pool = createPool(2, CLOCK)
    const deps = { runtime: { pools: { pages: pool } } } as unknown as PageDeps
    await inPageSlot(deps, NOBODY, new AbortController().signal, () => promiseReject(createError('git failed'))).catch(() => undefined)
    expect(pool.inUse()).toBe(0)
  })
})
