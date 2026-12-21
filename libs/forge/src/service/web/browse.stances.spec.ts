import type { PagesForge } from '../__test-utils__/pages'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { saidBy, startPages } from '../__test-utils__/pages'
import { STAND_IN_MODULE } from '../__test-utils__/readme-worker'

const STANCES = ['read', 'inspect', 'trace'] as const

const REPOSITORY = '/acme/public'
const DIRECTORY = '/acme/public/tree/main/docs'
const FILE = '/acme/public/blob/main/docs/guide.md'

/**
 * Reads the stance a document says it is written in.
 *
 * @param html - A page.
 * @returns The stance, or `null` for a page that has none.
 */
function stanceOf(html: string): string | null {
  return /<main id="main" data-stance="([^"]*)">/.exec(html)?.[1] ?? null
}

/**
 * Reads the scheme a document says it is shown in.
 *
 * @param html - A page.
 * @returns The scheme.
 */
function lookOf(html: string): string | null {
  return /<html lang="en" data-look="([^"]*)">/.exec(html)?.[1] ?? null
}

describe('the stance a page is written in', () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge

  /**
   * Asks for a page with the cookies a browser kept.
   *
   * @param path - The path and query.
   * @param cookie - The `Cookie` header, or none.
   * @returns The whole document.
   */
  const page = async (path: string, cookie?: string): Promise<string> =>
    (await pages.forge.send('GET', path, cookie === undefined ? {} : { Cookie: cookie })).body

  /**
   * Reads where the rows of a page lead, in the order the page shows them.
   *
   * @param path - The path and query.
   * @returns The address of each row that has one.
   */
  const rows = async (path: string): Promise<readonly string[]> =>
    [...saidBy(await page(path)).matchAll(/<li class="row [a-z]+"[^>]*><a class="name" href="([^"]*)"/g)].map((row) => row[1] as string)

  before(async () => {
    pages = await startPages(temp.path, {}, { options: { readmeWorker: STAND_IN_MODULE } })
  })

  after(async () => {
    await pages.forge.stop()
  })

  it.each([REPOSITORY, DIRECTORY, FILE])('is Read for %s asked for with no choice', async (path) => {
    expect(stanceOf(await page(path))).toBe('read')
  })

  it.each(STANCES)('is the one the address of the repository page asks for with ?as=%s', async (stance) => {
    expect(stanceOf(await page(`${REPOSITORY}?as=${stance}`))).toBe(stance)
  })

  it.each(STANCES)('is the one the address of a directory asks for with ?as=%s', async (stance) => {
    expect(stanceOf(await page(`${DIRECTORY}?as=${stance}`))).toBe(stance)
  })

  it.each(STANCES)('is the one the address of a file asks for with ?as=%s', async (stance) => {
    expect(stanceOf(await page(`${FILE}?as=${stance}`))).toBe(stance)
  })

  it.each(STANCES)('is the one the cookie of the browser keeps: %s', async (stance) => {
    expect(stanceOf(await page(REPOSITORY, `forge-stance=${stance}`))).toBe(stance)
  })

  it.each([
    ['trace', 'inspect'],
    ['inspect', 'read'],
    ['read', 'trace'],
  ])('is %s when the address asks for it over a cookie that keeps %s', async (asked, kept) => {
    expect(stanceOf(await page(`${DIRECTORY}?as=${asked}`, `forge-stance=${kept}`))).toBe(asked)
  })

  it.each(['sideways', '', 'READ', 'trace ', '<b>'])(
    'is Read when the address asks for "%s", which is no stance, whatever the cookie keeps',
    async (asked) => {
      expect(stanceOf(await page(`${REPOSITORY}?as=${encodeURIComponent(asked)}`, 'forge-stance=trace'))).toBe('read')
    }
  )

  it.each(['sideways', '', 'TRACE', '"><b>'])('is Read when the cookie keeps "%s", which is no stance', async (kept) => {
    expect(stanceOf(await page(FILE, `forge-stance=${kept}`))).toBe('read')
  })

  it('is read from the cookie of a signed-in person as from anyone', async () => {
    expect(stanceOf(await page(REPOSITORY, `${pages.owner}; forge-stance=inspect`))).toBe('inspect')
  })

  it.each([
    ['the changes', '/acme/public/changes/main'],
    ['the commits', '/acme/public/commits/main'],
    ['the branches', '/acme/public/branches'],
    ['the page of a repository without a commit', '/acme/empty'],
    ['the home page', '/'],
  ])('is none on %s, whatever is asked for', async (_name, path) => {
    expect(stanceOf(await page(`${path}?as=trace`, 'forge-stance=inspect'))).toBeNull()
  })

  it.each(STANCES)('is marked as the current one in the switch of a page read in the %s stance', async (stance) => {
    expect(
      /<a rel="nofollow" href="\/-\/prefer\?stance=([a-z]+)&amp;back=%2Facme%2Fpublic"[^>]*aria-current="true">/.exec(
        await page(`${REPOSITORY}?as=${stance}`)
      )?.[1]
    ).toBe(stance)
  })

  it('is kept by the switch in a cookie the next page is read with', async () => {
    const kept = (await pages.forge.send('GET', '/-/prefer?stance=inspect&back=%2Facme%2Fpublic')).headers.get('set-cookie') ?? ''
    expect(stanceOf(await page(REPOSITORY, kept.slice(0, kept.indexOf(';'))))).toBe('inspect')
  })

  it.each(STANCES)('is carried by the rows a directory unfolds in the %s stance', async (stance) => {
    expect(saidBy(await page(`${REPOSITORY}?as=${stance}`))).toContain(
      `data-fold="/acme/public/fold/${pages.history.main}/docs?at=main&amp;as=${stance}"`
    )
  })

  it.each([
    ['dark', 'dark'],
    ['light', 'light'],
    ['auto', 'auto'],
    ['neon', 'auto'],
    ['', 'auto'],
    ['"><b>', 'auto'],
  ])('leaves the scheme to the cookie, which keeps "%s" and shows %s', async (kept, look) => {
    expect(lookOf(await page(`${REPOSITORY}?as=trace`, `forge-look=${kept}`))).toBe(look)
  })

  it('shows the automatic scheme to a browser that kept no choice', async () => {
    expect(lookOf(await page(REPOSITORY))).toBe('auto')
  })

  it('reads the scheme and the stance from one header of cookies', async () => {
    const html = await page(FILE, 'other=1; forge-look=dark; forge-stance=trace')
    expect([lookOf(html), stanceOf(html)]).toEqual(['dark', 'trace'])
  })

  it('gives the repository page a body of its own in each stance', async () => {
    const said = await Promise.all(
      STANCES.map(async (stance) => saidBy(await page(`${REPOSITORY}?as=${stance}`)).replace(/<div class="strip">.*?<\/nav>/, ''))
    )
    expect(new Set(said).size).toBe(3)
  })

  it.each([
    ['read', { start: true, description: false, readme: true, path: false, sizes: false, changes: false, last: false }],
    ['inspect', { start: false, description: false, readme: true, path: true, sizes: true, changes: false, last: false }],
    ['trace', { start: false, description: false, readme: false, path: false, sizes: false, changes: true, last: true }],
  ] as const)('writes the repository page for a reader in the %s stance', async (stance, facts) => {
    const said = saidBy(await page(`${REPOSITORY}?as=${stance}`))
    expect({
      start: said.includes('<h2 class="label">Start here</h2>'),
      description: said.includes('<p class="lede">'),
      readme: said.includes('<section class="panel readme">'),
      path: said.includes('<nav class="path" aria-label="Path">'),
      sizes: said.includes('<span class="meta">8 B</span>'),
      changes: said.includes('<h2 class="label">Latest changes on main</h2>'),
      last: said.includes('<span class="say">change the guide</span>'),
    }).toEqual(facts)
  })

  it('leads a reader who follows the repository to all of its changes and every commit', async () => {
    expect(saidBy(await page(`${REPOSITORY}?as=trace`))).toContain(
      '<nav class="pages"><a class="btn" href="/acme/public/changes/main">All changes</a><a class="btn" href="/acme/public/commits/main">Every commit</a></nav><h2 class="label">Files, by what changed last</h2>'
    )
  })

  it('lists every changeset of a short history to a reader who follows the repository', async () => {
    expect(saidBy(await page(`${REPOSITORY}?as=trace`)).split('<details class="change">')).toHaveLength(4)
  })

  it('gives a directory a body of its own in each stance', async () => {
    const said = await Promise.all(
      STANCES.map(async (stance) => saidBy(await page(`${DIRECTORY}?as=${stance}`)).replace(/<div class="strip">.*?<\/nav>/, ''))
    )
    expect(new Set(said).size).toBe(3)
  })

  it.each([
    ['read', { readme: true, beside: false, path: true, sizes: false, changes: false, last: false }],
    ['inspect', { readme: true, beside: true, path: true, sizes: true, changes: false, last: false }],
    ['trace', { readme: false, beside: false, path: true, sizes: false, changes: false, last: true }],
  ] as const)('writes a directory for a reader in the %s stance', async (stance, facts) => {
    const said = saidBy(await page(`${DIRECTORY}?as=${stance}`))
    expect({
      readme: said.includes('<section class="panel readme">'),
      beside: said.includes('<div class="split"><div class="side">'),
      path: said.includes('<nav class="path" aria-label="Path">'),
      sizes: said.includes('<span class="meta">41 B</span>'),
      changes: said.includes('Latest changes on'),
      last: said.includes('<span class="say">change the guide</span>'),
    }).toEqual(facts)
  })

  it('lists a directory to a reader who follows it by what changed last', async () => {
    expect((await rows(`${DIRECTORY}?as=trace`))[0]).toBe('/acme/public/blob/main/docs/guide.md')
  })

  it.each(STANCES)('lists every entry of a directory in the %s stance', async (stance) => {
    expect([...(await rows(`${DIRECTORY}?as=${stance}`))].sort()).toEqual([
      '/acme/public/blob/main/docs/README.md',
      '/acme/public/blob/main/docs/drawing.svg',
      '/acme/public/blob/main/docs/first%20steps%20%231%3F.md',
      '/acme/public/blob/main/docs/guide.md',
      '/acme/public/blob/main/docs/logo.png',
      '/acme/public/blob/main/docs/photo.JPG',
    ])
  })

  it.each(STANCES)('shows a directory without a README as its files alone in the %s stance', async (stance) => {
    expect(saidBy(await page(`/acme/public/tree/main/src?as=${stance}`))).not.toContain('class="split')
  })

  it('gives a file a body of its own in each stance', async () => {
    const said = await Promise.all(
      STANCES.map(async (stance) => saidBy(await page(`${FILE}?as=${stance}`)).replace(/<div class="strip">.*?<\/nav>/, ''))
    )
    expect(new Set(said).size).toBe(3)
  })

  it.each([
    ['read', { rendered: true, source: false, beside: false, current: false }],
    ['inspect', { rendered: false, source: true, beside: true, current: true }],
    ['trace', { rendered: false, source: true, beside: false, current: false }],
  ] as const)('writes a file of Markdown for a reader in the %s stance', async (stance, facts) => {
    const said = saidBy(await page(`${FILE}?as=${stance}`))
    expect({
      rendered: said.includes('<div class="body prose"><p># Guide'),
      source: said.includes('<span class="l" id="L3">second line\n</span>'),
      beside: said.includes('<div class="split"><div class="side">'),
      current: said.includes('<a class="name" href="/acme/public/blob/main/docs/guide.md" aria-current="page">'),
    }).toEqual(facts)
  })

  it('lists the root beside a file of the root read for its code', async () => {
    expect(await rows('/acme/public/blob/main/README.md?as=inspect')).toContain('/acme/public/tree/main/docs')
  })

  it("links the entries beside a file by the revision of the file's page", async () => {
    expect(await rows('/acme/public/blob/feature/pages/docs/guide.md?as=inspect')).toContain(
      '/acme/public/blob/feature/pages/docs/logo.png'
    )
  })

  it.each(STANCES)('marks a file the latest changeset changed in the %s stance', async (stance) => {
    expect(saidBy(await page(`${FILE}?as=${stance}`))).toMatch(
      /<div class="head"><span>[^<]*<\/span><span class="heat heat-1" role="img" aria-label="Changed in the latest changeset"/
    )
  })

  it.each(STANCES)('marks no file the latest changeset left alone in the %s stance', async (stance) => {
    expect(saidBy(await page(`/acme/public/blob/main/src/main.ts?as=${stance}`))).toMatch(
      /<div class="head"><span>[^<]*<\/span><span class="end">/
    )
  })
})

describe('the repository page of a long history, read to follow it', () => {
  const temp = useTempDir()

  it('lists the twelve latest changesets of the trunk', async () => {
    const pages = await startPages(temp.path, { long: true })
    await pages.api('PATCH', '/repositories/acme/public', pages.owner, { defaultBranch: 'long' })
    const said = saidBy((await pages.forge.send('GET', '/acme/public?as=trace')).body)
    await pages.forge.stop()
    expect(
      [...said.matchAll(/<span class="subject">[^<]*commit ([0-9]+) of a long branch<\/span>/g)].map((change) => Number(change[1]))
    ).toEqual([251, 250, 249, 248, 247, 246, 245, 244, 243, 242, 241, 240])
  })
})
