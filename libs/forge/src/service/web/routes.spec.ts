import type { PagesForge } from '../__test-utils__/pages'
import type { SpecAnswer } from '../__test-utils__/service'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { startPages } from '../__test-utils__/pages'

const ORIGIN = 'http://127.0.0.1:8080'

// note: A path's `{main}` stands for the id of the tip of `main`, which no table knows before the history is pushed.
const SITE_PAGES = [
  ['the home page', '/'],
  ['the About page', '/-/about'],
  ['the page of a namespace', '/acme'],
] as const

const REPOSITORY_PAGES = [
  ["a repository's own page", '/acme/public'],
  ['a directory', '/acme/public/tree/main/docs'],
  ['a file', '/acme/public/blob/main/docs/guide.md'],
  ['the changes of a branch', '/acme/public/changes/main'],
  ['the commits of a branch', '/acme/public/commits/main'],
  ['a commit', '/acme/public/commit/{main}'],
  ['a comparison', '/acme/public/compare/v1.0.0...main'],
  ['the branches', '/acme/public/branches'],
  ['the tags', '/acme/public/tags'],
  ['the page of a repository without a commit', '/acme/empty'],
] as const

const FRAGMENTS = [
  ['the rows of a directory unfolded', '/acme/public/fold/{main}/docs'],
  ['the first lines of a file', '/acme/public/peek/{main}/docs/guide.md'],
] as const

// note: The pages a search engine may keep when nobody asked for them, each with the canonical address it then names.
const INDEXED = [
  ['the home page', '/', '/'],
  ['the About page', '/-/about', '/-/about'],
  ['the page of a namespace', '/acme', '/acme'],
  ["a repository's own page", '/acme/public', '/acme/public'],
  ["a repository's own page asked for by its clone address", '/acme/public.git', '/acme/public'],
  ['a directory at a branch', '/acme/public/tree/main/docs', '/acme/public/tree/main/docs'],
  ['a directory written with a slash at its end', '/acme/public/tree/main/docs/', '/acme/public/tree/main/docs'],
  ['a file at a branch', '/acme/public/blob/main/docs/guide.md', '/acme/public/blob/main/docs/guide.md'],
  ['a file at a tag', '/acme/public/blob/v1.0.0/docs/guide.md', '/acme/public/blob/v1.0.0/docs/guide.md'],
  ['the branches', '/acme/public/branches', '/acme/public/branches'],
  ['the tags', '/acme/public/tags', '/acme/public/tags'],
] as const

// note: The pages no search engine keeps whoever asked: what an address names there moves, or is one of very many.
const NEVER_INDEXED = [
  ['a later page of repositories', '/?after=acme/empty'],
  ['a directory at a commit', '/acme/public/tree/{main}/docs'],
  ['a file at a commit', '/acme/public/blob/{main}/docs/guide.md'],
  ['the changes of a branch', '/acme/public/changes/main'],
  ['the commits of a branch', '/acme/public/commits/main'],
  ['a commit', '/acme/public/commit/{main}'],
  ['a comparison', '/acme/public/compare/v1.0.0...main'],
  ['the page of a repository without a commit', '/acme/empty'],
] as const

/**
 * Finds the address a page links one of the instance's own files by.
 *
 * @param html - A page.
 * @param file - The file's name.
 * @returns The address, or one no instance answers when the page links no such file.
 */
function assetAddress(html: string, file: string): string {
  return html.match(`/-/assets/[0-9a-f]{16}/${file.replace('.', '\\.')}`)?.[0] ?? '/-/assets/none'
}

describe('the pages', () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge
  let alice = ''

  /**
   * Asks for a path of a table.
   *
   * @param path - The path and query, `{main}` for the id of the tip of `main`.
   * @param cookie - A session's cookie, or none for nobody.
   * @param method - The HTTP method; `GET` when omitted.
   * @returns The answer.
   */
  const ask = (path: string, cookie?: string, method = 'GET'): Promise<SpecAnswer> =>
    pages.forge.send(method, path.replace('{main}', pages.history.main), cookie === undefined ? {} : { Cookie: cookie })

  /**
   * Reads what an answer tells a search engine.
   *
   * @param answer - A page's answer.
   * @returns The canonical address it names, its `X-Robots-Tag`, and whether its head says `noindex`.
   */
  const indexing = (answer: SpecAnswer): Readonly<Record<string, string | boolean | null>> => ({
    canonical: /<link rel="canonical" href="([^"]*)">/.exec(answer.body)?.[1] ?? null,
    header: answer.headers.get('x-robots-tag'),
    head: answer.body.includes('<meta name="robots" content="noindex">'),
  })

  before(async () => {
    pages = await startPages(temp.path)
    alice = await pages.person('alice')
  })

  after(async () => {
    await pages.forge.stop()
  })

  it.each([...SITE_PAGES, ...REPOSITORY_PAGES, ...FRAGMENTS])('answers nobody %s with the headers of every page', async (_name, path) => {
    const answer = await ask(path)
    expect({
      status: answer.status,
      type: answer.headers.get('content-type'),
      policy: answer.headers.get('content-security-policy'),
      sniff: answer.headers.get('x-content-type-options'),
      referrer: answer.headers.get('referrer-policy'),
    }).toEqual({
      status: 200,
      type: 'text/html; charset=utf-8',
      policy:
        "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      sniff: 'nosniff',
      referrer: 'same-origin',
    })
  })

  it.each([...SITE_PAGES, ...REPOSITORY_PAGES, ...FRAGMENTS])('answers a person %s under the same policy', async (_name, path) => {
    const answer = await ask(path, alice)
    expect([answer.status, answer.headers.get('content-security-policy')]).toEqual([
      200,
      "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    ])
  })

  it.each([...REPOSITORY_PAGES, ...FRAGMENTS])(
    'lets any cache keep %s of a public repository answered to nobody, to check again',
    async (_name, path) => {
      expect((await ask(path)).headers.get('cache-control')).toBe('no-cache')
    }
  )

  it.each(SITE_PAGES)('keeps %s answered to nobody out of shared caches', async (_name, path) => {
    expect((await ask(path)).headers.get('cache-control')).toBe('private, no-cache')
  })

  it.each([...SITE_PAGES, ...REPOSITORY_PAGES, ...FRAGMENTS])('keeps %s answered to a person out of shared caches', async (_name, path) => {
    expect((await ask(path, alice)).headers.get('cache-control')).toBe('private, no-cache')
  })

  it("keeps a private repository's page answered to its owner out of shared caches", async () => {
    expect((await ask('/acme/private', pages.owner)).headers.get('cache-control')).toBe('private, no-cache')
  })

  it.each(INDEXED)('names the canonical address of %s to nobody, and keeps no search engine away', async (_name, path, canonical) => {
    expect(indexing(await ask(path))).toEqual({ canonical: `${ORIGIN}${canonical}`, header: null, head: false })
  })

  it.each(INDEXED)('keeps every search engine away from %s answered to a person', async (_name, path) => {
    expect(indexing(await ask(path, alice))).toEqual({ canonical: null, header: 'noindex', head: true })
  })

  it.each(NEVER_INDEXED)('keeps every search engine away from %s answered to nobody', async (_name, path) => {
    expect(indexing(await ask(path))).toEqual({ canonical: null, header: 'noindex', head: true })
  })

  it.each(NEVER_INDEXED)('keeps every search engine away from %s answered to a person', async (_name, path) => {
    expect(indexing(await ask(path, alice))).toEqual({ canonical: null, header: 'noindex', head: true })
  })

  it.each(FRAGMENTS)('keeps every search engine away from %s answered to nobody', async (_name, path) => {
    expect((await ask(path)).headers.get('x-robots-tag')).toBe('noindex')
  })

  it.each(FRAGMENTS)('keeps every search engine away from %s answered to a person', async (_name, path) => {
    expect((await ask(path, alice)).headers.get('x-robots-tag')).toBe('noindex')
  })

  it.each([
    ['a repository that does not exist', '/acme/gone'],
    ['a directory the revision does not hold', '/acme/public/tree/main/gone'],
    ['a fragment of a commit the repository does not hold', `/acme/public/fold/${'0'.repeat(39)}1`],
  ])('answers %s in plain text that no cache keeps', async (_name, path) => {
    const answer = await ask(path)
    expect([answer.status, answer.headers.get('content-type'), answer.headers.get('cache-control')]).toEqual([
      404,
      'text/plain; charset=utf-8',
      'no-store',
    ])
  })

  it.each([...SITE_PAGES, ...REPOSITORY_PAGES])('answers the head of %s with no body', async (_name, path) => {
    const answer = await ask(path, undefined, 'HEAD')
    expect({ status: answer.status, type: answer.headers.get('content-type'), body: answer.body }).toEqual({
      status: 200,
      type: 'text/html; charset=utf-8',
      body: '',
    })
  })

  it('tells the head of a page what its page tells a search engine', async () => {
    expect((await ask('/acme/public/commits/main', undefined, 'HEAD')).headers.get('x-robots-tag')).toBe('noindex')
  })

  it.each([...SITE_PAGES, ...REPOSITORY_PAGES])('answers no other method than a read on %s', async (_name, path) => {
    expect((await ask(path, undefined, 'POST')).status).toBe(405)
  })

  it('offers nobody the sign-in, which returns to the page', async () => {
    expect((await ask('/acme/public/tree/main/docs')).body).toContain(
      '<a class="tool" href="/-/auth/sign-in?return_to=%2Facme%2Fpublic%2Ftree%2Fmain%2Fdocs">Sign in</a>'
    )
  })

  it('returns from the sign-in to the page and its query, without the stance the address carried', async () => {
    expect((await ask('/acme/public/commits/main?as=trace&page=1')).body).toContain(
      '<a class="tool" href="/-/auth/sign-in?return_to=%2Facme%2Fpublic%2Fcommits%2Fmain%3Fpage%3D1">Sign in</a>'
    )
  })

  it('returns from the sign-in to a page whose address carried a stance and nothing else', async () => {
    expect((await ask('/acme/public?as=trace')).body).toContain(
      '<a class="tool" href="/-/auth/sign-in?return_to=%2Facme%2Fpublic">Sign in</a>'
    )
  })

  it('offers a person their profile, and no sign-in', async () => {
    const { body } = await ask('/acme/public', alice)
    expect([body.includes('<a class="tool account" href="/-/profile" aria-label="Your profile"'), body.includes('Sign in')]).toEqual([
      true,
      false,
    ])
  })

  it('draws two people different marks', async () => {
    const marks = await Promise.all(
      [alice, pages.owner].map(
        async (cookie) => /<a class="tool account"[^>]*>(.*?)<\/a>/.exec((await ask('/acme/public', cookie)).body)?.[1]
      )
    )
    expect(marks[0]).not.toBe(marks[1])
  })

  it.each(REPOSITORY_PAGES.filter(([, address]) => address.startsWith('/acme/public')))(
    "leads from %s back to the repository's namespace and its own page",
    async (_name, path) => {
      expect((await ask(path)).body).toContain(
        '<h1 class="trail"><a href="/acme">acme</a><span class="sep">/</span><a href="/acme/public" aria-current="page">public</a></h1>'
      )
    }
  )

  it.each(SITE_PAGES)("writes the instance's name where %s has no trail", async (_name, path) => {
    expect((await ask(path)).body).toContain('<div class="trail"><a href="/">Spec Forge</a></div>')
  })

  it.each([...SITE_PAGES, ...REPOSITORY_PAGES])(
    'links the stylesheet, the script and the icon of %s by the address of their content',
    async (_name, path) => {
      expect((await ask(path)).body).toMatch(
        /<link rel="icon" type="image\/svg\+xml" href="\/-\/assets\/[0-9a-f]{16}\/icon\.svg"><link rel="stylesheet" href="\/-\/assets\/[0-9a-f]{16}\/forge\.css"><script src="\/-\/assets\/[0-9a-f]{16}\/forge\.js" defer><\/script><\/head>/
      )
    }
  )

  it.each([
    ['the stylesheet', 'forge.css', 'text/css; charset=utf-8'],
    ['the script', 'forge.js', 'text/javascript; charset=utf-8'],
    ['the icon', 'icon.svg', 'image/svg+xml'],
  ])('serves %s a page links', async (_name, file, type) => {
    const answer = await ask(assetAddress((await ask('/')).body, file))
    expect([answer.status, answer.headers.get('content-type')]).toEqual([200, type])
  })

  it('answers the stylesheet under the address the earlier pages linked as an unknown path', async () => {
    expect((await ask('/-/forge.css')).status).toBe(404)
  })

  it.each([
    ['a namespace the settings do not list', '/other'],
    ['a name no namespace can have', '/Not_A_Name'],
    ['a name no repository can have', '/acme/Not_A_Name'],
    ['a page of a route no repository has', '/acme/public/wiki'],
    ['a fragment without a commit', '/acme/public/fold'],
    ['a page below the About page', '/-/about/more'],
  ])('answers %s as an unknown path', async (_name, path) => {
    expect((await ask(path)).status).toBe(404)
  })
})
