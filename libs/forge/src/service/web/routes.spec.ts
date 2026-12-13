import type { PagesForge } from '../__test-utils__/pages'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { startPages } from '../__test-utils__/pages'

describe('the pages', () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge
  let alice = ''

  /**
   * Asks for a page.
   *
   * @param path - The path and query.
   * @param cookie - A session's cookie, or none for nobody.
   * @returns The page's HTML.
   */
  const page = async (path: string, cookie?: string): Promise<string> =>
    (await pages.forge.send('GET', path, cookie === undefined ? {} : { Cookie: cookie })).body

  /**
   * Asks for a page and keeps its status alone.
   *
   * @param path - The path and query.
   * @param cookie - A session's cookie, or none for nobody.
   * @returns What the instance answered with, as a number.
   */
  const status = async (path: string, cookie?: string): Promise<number> =>
    (await pages.forge.send('GET', path, cookie === undefined ? {} : { Cookie: cookie })).status

  before(async () => {
    pages = await startPages(temp.path, { big: true, many: true, long: true })
    alice = await pages.person('alice')
  })

  after(async () => {
    await pages.forge.stop()
  })

  it('answers a page of a public repository to nobody with the headers of every page, for any cache to check again', async () => {
    const answer = await pages.forge.send('GET', '/acme/public')
    expect({
      type: answer.headers.get('content-type'),
      policy: answer.headers.get('content-security-policy'),
      sniff: answer.headers.get('x-content-type-options'),
      referrer: answer.headers.get('referrer-policy'),
      cache: answer.headers.get('cache-control'),
    }).toEqual({
      type: 'text/html; charset=utf-8',
      policy: "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      sniff: 'nosniff',
      referrer: 'same-origin',
      cache: 'no-cache',
    })
  })

  it.each([
    ['a public repository to a person', '/acme/public', true],
    ['a private repository to its owner', '/acme/private', true],
    ['the home page to nobody', '/', false],
    ['a namespace to nobody', '/acme', false],
  ])('keeps a page of %s out of shared caches', async (_name, path, signedIn) => {
    const answer = await pages.forge.send('GET', path, signedIn ? { Cookie: pages.owner } : {})
    expect(answer.headers.get('cache-control')).toBe('private, no-cache')
  })

  it('answers HEAD with the head of the page and no body', async () => {
    const answer = await pages.forge.send('HEAD', '/acme/public')
    expect({ status: answer.status, type: answer.headers.get('content-type'), body: answer.body }).toEqual({
      status: 200,
      type: 'text/html; charset=utf-8',
      body: '',
    })
  })

  it('offers nobody the sign-in', async () => {
    expect(await page('/acme/public')).toContain('<nav><a href="/-/auth/sign-in">Sign in</a></nav>')
  })

  it('offers a person their profile', async () => {
    expect(await page('/acme/public', alice)).toContain('<nav><a href="/-/profile">Profile</a></nav>')
  })

  it("shows a repository's clone address above its files", async () => {
    expect(await page('/acme/public')).toContain('<p class="clone">Clone <code>http://127.0.0.1:8080/acme/public.git</code></p>')
  })

  it('shows the root of the default branch on the repository page', async () => {
    expect(await page('/acme/public')).toContain('<tr class="dir"><td><a href="/acme/public/tree/HEAD/docs">docs</a></td>')
  })

  it('shows the README of the root below its files', async () => {
    expect(await page('/acme/public')).toContain('<section class="readme"><h2>README.md</h2><pre>Widgets\n</pre></section>')
  })

  it('answers a name that ends in .git as the repository, without a redirect', async () => {
    expect(await page('/acme/public.git')).toBe(await page('/acme/public'))
  })

  it('says how to clone and push to a repository without a commit', async () => {
    expect(await page('/acme/empty')).toContain(
      '<pre class="clone">git push http://127.0.0.1:8080/acme/empty.git HEAD:refs/heads/main</pre>'
    )
  })

  it.each([
    ['a repository nobody may read', '/acme/private'],
    ['a repository that does not exist', '/acme/gone'],
    ['a name no repository can have', '/acme/Not_A_Name'],
    ['a directory of a repository without a commit', '/acme/empty/tree/HEAD'],
    ['a revision the repository does not hold', '/acme/public/tree/gone/docs'],
    ['a tag that names no commit', '/acme/public/tree/not-a-commit'],
    ['a directory the revision does not hold', '/acme/public/tree/main/gone'],
    ['a file asked for as a directory', '/acme/public/tree/main/docs/guide.md'],
    ['a directory asked for as a file', '/acme/public/blob/main/docs'],
    ['a submodule asked for as a file', '/acme/public/blob/main/vendor/lib'],
    ['a file the revision does not hold', '/acme/public/blob/main/docs/gone.md'],
    ['a file of a revision the repository does not hold', '/acme/public/blob/gone/docs/guide.md'],
    ['a revision without a path asked for as a file', '/acme/public/blob/main'],
    ['commits with a path after the revision', '/acme/public/commits/main/docs'],
    ['commits of a revision the repository does not hold', '/acme/public/commits/gone'],
    ['a commit by an abbreviated id', '/acme/public/commit/4f2a9c1'],
    ['a commit the repository does not hold', `/acme/public/commit/${'0'.repeat(39)}1`],
    ['a comparison written with two dots', '/acme/public/compare/v1.0.0..main'],
    ['a comparison from a revision the repository does not hold', '/acme/public/compare/gone...main'],
    ['a comparison to a revision the repository does not hold', '/acme/public/compare/main...gone'],
    ['a comparison without one side', '/acme/public/compare/...main'],
  ])('answers %s as an unknown path', async (_name, path) => {
    expect(await status(path)).toBe(404)
  })

  it('answers the id of a tag object asked for as a commit as an unknown path', async () => {
    expect(await status(`/acme/public/commit/${pages.history.tag}`)).toBe(404)
  })

  it('answers a private repository to a person without access as an unknown path', async () => {
    expect(await status('/acme/private', alice)).toBe(404)
  })

  it('shows a private repository to its owner', async () => {
    expect(await status('/acme/private', pages.owner)).toBe(200)
  })

  it('shows a directory at a branch, where it is first', async () => {
    expect(await page('/acme/public/tree/main/docs')).toContain('<nav class="path"><a href="/acme/public/tree/main">main</a> / docs</nav>')
  })

  it('reads an address written with a slash at its end as the same directory', async () => {
    expect(await page('/acme/public/tree/main/docs/')).toBe(await page('/acme/public/tree/main/docs'))
  })

  it('finds a branch whose name holds a slash', async () => {
    expect(await page('/acme/public/tree/feature/pages/docs')).toContain(
      '<a href="/acme/public/blob/feature/pages/docs/guide.md">guide.md</a></td><td class="size">50</td>'
    )
  })

  it.each([
    ['HEAD', 'HEAD', 41],
    ['an annotated tag', 'v1.0.0', 32],
    ['a plain tag', 'light', 32],
  ])('shows a directory at %s', async (_name, revision, size) => {
    expect(await page(`/acme/public/tree/${revision}/docs`)).toContain(
      `<a href="/acme/public/blob/${revision}/docs/guide.md">guide.md</a></td><td class="size">${size}</td>`
    )
  })

  it('shows a directory at a commit id', async () => {
    expect(await page(`/acme/public/tree/${pages.history.feature}/docs`)).toContain(
      `<a href="/acme/public/blob/${pages.history.feature}/docs/guide.md">guide.md</a></td><td class="size">50</td>`
    )
  })

  it('names the directory and the revision in the title', async () => {
    expect(await page('/acme/public/tree/main/docs')).toContain('<title>docs at main · acme/public · Spec Forge</title>')
  })

  it('names the root in the title of a revision', async () => {
    expect(await page('/acme/public/tree/main')).toContain('<title>/ at main · acme/public · Spec Forge</title>')
  })

  it('links a file whose name needs encoding by its encoded address', async () => {
    expect(await page('/acme/public/tree/main/docs')).toContain(
      '<a href="/acme/public/blob/main/docs/first%20steps%20%231%3F.md">first steps #1?.md</a>'
    )
  })

  it('shows a symbolic link as a link to the page of its target text', async () => {
    expect(await page('/acme/public/tree/main')).toContain('<tr class="link"><td><a href="/acme/public/blob/main/link">link</a></td>')
  })

  it('shows a submodule as its commit id, without a link', async () => {
    expect(await page('/acme/public/tree/main/vendor')).toContain(
      `<tr class="submodule"><td>lib <code class="id">${pages.history.first}</code></td><td></td></tr>`
    )
  })

  it('takes no symbolic link for a README', async () => {
    expect(await page('/acme/public/tree/main/linked')).not.toContain('class="readme"')
  })

  it('shows as many entries of a directory as its bound', async () => {
    expect((await page('/acme/public/tree/many/many')).split('<tr class="file">')).toHaveLength(5001)
  })

  it('says a directory holds more entries than it shows', async () => {
    expect(await page('/acme/public/tree/many/many')).toContain(
      '<p class="note">This directory holds more entries than the 5,000 shown.</p>'
    )
  })

  it('shows a file with a number and an anchor per line', async () => {
    expect(await page('/acme/public/blob/main/docs/guide.md')).toContain(
      '<a id="L4" href="#L4">4</a></pre><pre class="code"># Guide\n\nsecond line\nthird line, changed\n</pre>'
    )
  })

  it('shows a file whose name needs encoding', async () => {
    expect(await page('/acme/public/blob/main/docs/first%20steps%20%231%3F.md')).toContain('<pre class="code">Widgets\n</pre>')
  })

  it('shows a symbolic link as the text of its target, and never what it points at', async () => {
    expect(await page('/acme/public/blob/main/link')).toContain('<pre class="code">docs/guide.md</pre>')
  })

  it('says a file is binary', async () => {
    expect(await page('/acme/public/blob/main/bin/data.bin')).toContain(
      'This file is binary (5 bytes). <a href="/acme/public/raw/main/bin/data.bin">Raw</a>'
    )
  })

  it('says a file is too large to show', async () => {
    expect(await page('/acme/public/blob/big/big/big.txt')).toContain(
      'This file is too large to show (1260000 bytes). <a href="/acme/public/raw/big/big/big.txt">Raw</a>'
    )
  })

  it('lists the commits of a revision, newest first', async () => {
    expect(
      [...(await page('/acme/public/commits/main')).matchAll(/<td class="subject">([^<]*)<\/td><td class="author">([^<]*)<\/td>/g)].map(
        (match) => [match[1], match[2]]
      )
    ).toEqual([
      ['change the guide', 'Spec'],
      ['add the docs', 'Spec'],
      ['first', 'Spec'],
    ])
  })

  it('shows no email of an author', async () => {
    expect(await page('/acme/public/commits/main')).not.toContain('spec@example.com')
  })

  it('shows fifty commits a page', async () => {
    expect((await page('/acme/public/commits/long')).split('<td class="subject">')).toHaveLength(51)
  })

  it('links the page of older commits while there is one', async () => {
    expect(await page('/acme/public/commits/long')).toContain('<nav class="pages"><a href="?page=2">Older</a></nav>')
  })

  it('shows the commits left on the last page', async () => {
    expect((await page('/acme/public/commits/long?page=2')).split('<td class="subject">')).toHaveLength(4)
  })

  it('links the page of newer commits from the last page alone', async () => {
    expect(await page('/acme/public/commits/long?page=2')).toContain('<nav class="pages"><a href="?page=1">Newer</a></nav>')
  })

  it.each(['0', '201', '1e1', '', '02'])('refuses the page number "%s"', async (asked) => {
    expect(await status(`/acme/public/commits/main?page=${asked}`)).toBe(400)
  })

  it('shows a commit with its message', async () => {
    expect(await page(`/acme/public/commit/${pages.history.main}`)).toContain('<pre class="message">change the guide\n</pre>')
  })

  it('shows the diff of a commit against its first parent', async () => {
    expect(await page(`/acme/public/commit/${pages.history.main}`)).toContain(
      '<span class="del">-third line</span>\n<span class="add">+third line, changed</span>'
    )
  })

  it('shows the diff of a commit without a parent against nothing', async () => {
    expect(await page(`/acme/public/commit/${pages.history.first}`)).toContain('<span class="add">+Widgets</span>')
  })

  it('says a diff was cut at its bound', async () => {
    expect(await page(`/acme/public/commit/${pages.history.big}`)).toContain(
      '<p class="note">This diff is longer than the 1,048,576 bytes shown.</p>'
    )
  })

  it('shows no email on a commit', async () => {
    expect(await page(`/acme/public/commit/${pages.history.main}`)).not.toContain('spec@example.com')
  })

  it('lists the commits one side of a comparison has and the other has not', async () => {
    expect((await page('/acme/public/compare/v1.0.0...main')).split('<td class="subject">')).toHaveLength(2)
  })

  it('shows the diff of a comparison from the common ancestor', async () => {
    expect(await page('/acme/public/compare/feature/pages...main')).toContain(
      '<span class="del">-third line</span>\n<span class="add">+third line, changed</span>'
    )
  })

  it('compares against HEAD and a commit id', async () => {
    expect(await page(`/acme/public/compare/${pages.history.docs}...HEAD`)).toContain(`<h2>${pages.history.docs}...HEAD</h2>`)
  })

  it('says unrelated histories have no diff, and lists the commits', async () => {
    const compared = await page('/acme/public/compare/main...import')
    expect([compared.includes('an unrelated history'), compared.includes('These histories share no commit, so there is no diff.')]).toEqual(
      [true, true]
    )
  })

  it('lists the branches newest first, and by name where two are as new', async () => {
    expect([...(await page('/acme/public/branches')).matchAll(/<tr><td><a href="[^"]*">([^<]*)<\/a>/g)].map((match) => match[1])).toEqual([
      'big',
      'feature/pages',
      'long',
      'main',
      'many',
      'import',
    ])
  })

  it('links a branch whose name holds a slash to its files', async () => {
    expect(await page('/acme/public/branches')).toContain('<a href="/acme/public/tree/feature/pages">feature/pages</a>')
  })

  it('lists the tags newest first, one that names no commit last', async () => {
    expect([...(await page('/acme/public/tags')).matchAll(/<tr><td><a href="[^"]*">([^<]*)<\/a>/g)].map((match) => match[1])).toEqual([
      'v1.0.0',
      'light',
      'not-a-commit',
    ])
  })
})
