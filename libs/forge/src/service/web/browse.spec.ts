import type { PagesForge } from '../__test-utils__/pages'
import type { DirectoryRead } from './browse'
import type { Visit } from './visit'
import { after, before } from 'node:test'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { saidBy, startPages } from '../__test-utils__/pages'
import { directoryRows, segmentsOf } from './browse'

const MORE = '<p class="note">This directory holds more entries than the 5,000 shown.</p>'

describe('segmentsOf', () => {
  it.each([
    ['main', ['main']],
    ['main/docs', ['main', 'docs']],
    ['main/docs/', ['main', 'docs']],
    ['main/', ['main']],
    ['', ['']],
  ])('reads "%s" as its segments, a slash at the end as none', (rest, segments) => {
    expect(segmentsOf(rest)).toEqual(segments)
  })
})

describe('directoryRows', () => {
  const visit = { names: { base: '/acme/widgets' }, prefs: { stance: 'inspect' } } as unknown as Visit
  const place = { commit: 'c'.repeat(40), revision: 'main', pinned: false, path: [] }

  /**
   * Builds what a directory's read came to: one file, and whether Git's listing was cut.
   *
   * @param truncated - Whether the listing was cut at its bound.
   * @returns The root tree, its one entry, and no changeset that touched it.
   */
  const read = (truncated: boolean): DirectoryRead => ({
    root: 'r'.repeat(40),
    listing: { entries: [{ mode: '100644', type: 'blob', id: 'b'.repeat(40), size: 8, name: 'guide.md' }], truncated },
    sets: [],
    touches: createMap(),
  })

  it('says a directory whose listing was cut holds more than is shown', () => {
    expect(directoryRows(visit, read(true), place, 0, null, true)).toContain(MORE)
  })

  it('says no such thing of a directory listed whole', () => {
    expect(directoryRows(visit, read(false), place, 0, null, true)).not.toContain(MORE)
  })
})

describe("the pages of a repository's files", () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge

  /**
   * Asks for a page as nobody.
   *
   * @param path - The path and query.
   * @returns The whole document.
   */
  const page = async (path: string): Promise<string> => (await pages.forge.send('GET', path)).body

  /**
   * Asks for a page as nobody and reads what it says.
   *
   * @param path - The path and query.
   * @returns What is inside its `main` element, without the drawings.
   */
  const said = async (path: string): Promise<string> => saidBy(await page(path))

  /**
   * Reads where the rows of a page lead, in the order the page shows them.
   *
   * @param path - The path and query.
   * @returns The address of each row that has one.
   */
  const rows = async (path: string): Promise<readonly string[]> =>
    [...(await said(path)).matchAll(/<li class="row [a-z]+"[^>]*><a class="name" href="([^"]*)"/g)].map((row) => row[1] as string)

  before(async () => {
    pages = await startPages(temp.path, { many: true })
    await pages.api('PATCH', '/repositories/acme/public', pages.owner, { description: 'Widgets & "gears"' })
  })

  after(async () => {
    await pages.forge.stop()
  })

  it('names the repository in the title of its own page', async () => {
    expect(await page('/acme/public')).toContain('<title>acme/public · Spec Forge</title>')
  })

  it("tells a search engine a repository's description", async () => {
    expect(await page('/acme/public')).toContain('<meta name="description" content="Widgets &amp; &quot;gears&quot;">')
  })

  it("shows a repository's description above its files", async () => {
    expect(await said('/acme/public')).toContain('<p class="lede">Widgets &amp; &quot;gears&quot;</p>')
  })

  it('tells a search engine nothing of a repository without a description', async () => {
    expect(await page('/acme/empty')).not.toContain('<meta name="description"')
  })

  it("writes a repository's clone address from the instance's origin", async () => {
    expect(await said('/acme/public')).toContain('<div class="clone"><code data-copy>http://127.0.0.1:8080/acme/public.git</code></div>')
  })

  it('shows the root of the default branch on the repository page', async () => {
    expect(await rows('/acme/public')).toEqual([
      '/acme/public/tree/main/docs',
      '/acme/public/blob/main/README.md',
      '/acme/public/tree/main/bin',
      '/acme/public/tree/main/linked',
      '/acme/public/tree/main/notes',
      '/acme/public/tree/main/src',
      '/acme/public/blob/main/link',
      '/acme/public/tree/main/vendor',
    ])
  })

  it('answers a name that ends in .git with the same files', async () => {
    expect(await rows('/acme/public.git')).toEqual(await rows('/acme/public'))
  })

  it('shows the README of the root beside its files', async () => {
    expect(await said('/acme/public')).toContain(
      '<section class="panel readme"><div class="head"><span> README.md</span></div><div class="body prose"><pre>Widgets\n</pre></div></section>'
    )
  })

  it('points a newcomer at the four files most likely to help, never the README the page shows nor a symbolic link', async () => {
    expect([...(await said('/acme/public')).matchAll(/<li><a href="([^"]*)"><span class="name">/g)].map((pick) => pick[1])).toEqual([
      '/acme/public/blob/main/docs/README.md',
      '/acme/public/blob/main/docs/guide.md',
      '/acme/public/blob/main/notes/README',
      '/acme/public/blob/main/docs/drawing.svg',
    ])
  })

  it('names the newest tag of a repository on its own page', async () => {
    expect(await said('/acme/public')).toContain('<a href="/acme/public/tags" title="The newest tag">v1.0.0</a>')
  })

  it('names no tag on the page of a repository without one', async () => {
    expect(saidBy((await pages.forge.send('GET', '/acme/private', { Cookie: pages.owner })).body)).not.toContain('The newest tag')
  })

  it('pins the rows a directory unfolds to the commit, and carries the revision the page is at', async () => {
    expect(await said('/acme/public/tree/feature/pages')).toContain(
      `<li class="row dir" data-fold="/acme/public/fold/${pages.history.feature}/docs?at=feature%2Fpages&amp;as=read">`
    )
  })

  it('pins the first lines a file previews to the commit', async () => {
    expect(await said('/acme/public/tree/main/docs')).toContain(
      `<li class="row file" data-peek="/acme/public/peek/${pages.history.main}/docs/guide.md">`
    )
  })

  it('names a repository without a commit in the title of its page', async () => {
    expect(await page('/acme/empty')).toContain('<title>acme/empty · Spec Forge</title>')
  })

  it('says how to clone a repository without a commit', async () => {
    expect(await said('/acme/empty')).toContain('<code data-copy>git clone http://127.0.0.1:8080/acme/empty.git</code>')
  })

  it.each(['read', 'inspect', 'trace'])(
    'says to a reader in the %s stance how to push to a repository without a commit',
    async (stance) => {
      expect(await said(`/acme/empty?as=${stance}`)).toContain(
        '<code data-copy>git push http://127.0.0.1:8080/acme/empty.git HEAD:refs/heads/main</code>'
      )
    }
  )

  it('offers no stance on the page of a repository without a commit, since each would show the same', async () => {
    expect(await page('/acme/empty')).not.toContain('aria-label="Stance"')
  })

  it('offers the stances on the page of a repository with a commit', async () => {
    expect(await page('/acme/public')).toContain('aria-label="Stance"')
  })

  it.each([
    ['a directory of a repository without a commit', '/acme/empty/tree/HEAD'],
    ['a directory of the default branch of a repository without a commit', '/acme/empty/tree/main'],
    ['a file of a repository without a commit', '/acme/empty/blob/main/README.md'],
    ['a revision the repository does not hold', '/acme/public/tree/gone/docs'],
    ['a tag that names no commit', '/acme/public/tree/not-a-commit'],
    ['a directory the revision does not hold', '/acme/public/tree/main/gone'],
    ['a file asked for as a directory', '/acme/public/tree/main/docs/guide.md'],
    ['a submodule asked for as a directory', '/acme/public/tree/main/vendor/lib'],
    ['a directory asked for as a file', '/acme/public/blob/main/docs'],
    ['a submodule asked for as a file', '/acme/public/blob/main/vendor/lib'],
    ['a file the revision does not hold', '/acme/public/blob/main/docs/gone.md'],
    ['a file below a file', '/acme/public/blob/main/docs/guide.md/more'],
    ['a file of a revision the repository does not hold', '/acme/public/blob/gone/docs/guide.md'],
    ['a revision without a path asked for as a file', '/acme/public/blob/main'],
  ])('answers %s as an unknown path', async (_name, path) => {
    expect((await pages.forge.send('GET', path)).status).toBe(404)
  })

  it.each(['inspect', 'trace'])('answers a file the revision does not hold as an unknown path in the %s stance', async (stance) => {
    expect((await pages.forge.send('GET', `/acme/public/blob/main/docs/gone.md?as=${stance}`)).status).toBe(404)
  })

  it('shows where a directory is, the trunk first', async () => {
    expect(await said('/acme/public/tree/main/docs')).toContain(
      '<nav class="path" aria-label="Path"><a class="rev" href="/acme/public/tree/main" title="The trunk">main</a><span class="sep">/</span><span class="here">docs</span></nav>'
    )
  })

  it('reads HEAD as the trunk', async () => {
    expect(await said('/acme/public/tree/HEAD/docs')).toContain('<a class="rev" href="/acme/public/tree/HEAD" title="The trunk">HEAD</a>')
  })

  it.each([
    ['a branch whose name holds a slash', 'feature/pages'],
    ['an annotated tag', 'v1.0.0'],
    ['a plain tag', 'light'],
  ])('says %s is not the trunk', async (_name, revision) => {
    expect(await said(`/acme/public/tree/${revision}/docs`)).toContain(
      `<a class="rev" href="/acme/public/tree/${revision}" title="A revision that is not the trunk">${revision}</a>`
    )
  })

  it.each(['HEAD', 'main', 'feature/pages', 'v1.0.0', 'light'])(
    'links the files of a directory at %s by that revision',
    async (revision) => {
      expect(await rows(`/acme/public/tree/${revision}/docs`)).toContain(`/acme/public/blob/${revision}/docs/guide.md`)
    }
  )

  it('links the files of a directory at a commit by its id', async () => {
    expect(await rows(`/acme/public/tree/${pages.history.feature}/docs`)).toContain(
      `/acme/public/blob/${pages.history.feature}/docs/guide.md`
    )
  })

  it('reads an address written with a slash at its end as the same directory', async () => {
    expect(await rows('/acme/public/tree/main/docs/')).toEqual(await rows('/acme/public/tree/main/docs'))
  })

  it('names the directory and the revision in the title', async () => {
    expect(await page('/acme/public/tree/main/docs')).toContain('<title>docs at main · acme/public · Spec Forge</title>')
  })

  it('names the root in the title of a revision', async () => {
    expect(await page('/acme/public/tree/main')).toContain('<title>/ at main · acme/public · Spec Forge</title>')
  })

  it('links a file whose name needs encoding by its encoded address', async () => {
    expect(await said('/acme/public/tree/main/docs')).toContain(
      '<a class="name" href="/acme/public/blob/main/docs/first%20steps%20%231%3F.md"><span>first steps #1?.md</span></a>'
    )
  })

  it('shows a symbolic link as a link to the page of its target text', async () => {
    expect(await said('/acme/public/tree/main')).toContain(
      `<li class="row link" data-peek="/acme/public/peek/${pages.history.main}/link"><a class="name" href="/acme/public/blob/main/link"><span>link</span></a>`
    )
  })

  it('shows a submodule as the commit it is at, without a link', async () => {
    expect(await said('/acme/public/tree/main/vendor')).toContain(
      `<li class="row submodule"><span class="name"><span>lib</span></span><span class="say">Another repository, at <code class="id">${pages.history.first.slice(0, 10)}</code></span></li>`
    )
  })

  it('shows the README of a directory beside its files', async () => {
    expect(await said('/acme/public/tree/main/notes')).toContain(
      '<section class="panel readme"><div class="head"><span> README</span></div><div class="body prose"><pre>Plain &lt;notes&gt;\n</pre></div></section>'
    )
  })

  it('takes no symbolic link for a README', async () => {
    expect(await said('/acme/public/tree/main/linked')).not.toContain('class="panel readme"')
  })

  it('shows a directory without a README as its files alone', async () => {
    expect(await said('/acme/public/tree/main/src')).not.toContain('class="split')
  })

  it('shows as many entries of a directory as its bound', async () => {
    expect(await rows('/acme/public/tree/many/many')).toHaveLength(5000)
  })

  it('says a directory holds more entries than it shows', async () => {
    expect(await said('/acme/public/tree/many/many')).toContain(MORE)
  })

  it('says no such thing of a directory it shows whole', async () => {
    expect(await said('/acme/public/tree/main/docs')).not.toContain(MORE)
  })

  it('shows where a file is, each directory above it a link', async () => {
    expect(await said('/acme/public/blob/main/docs/guide.md')).toContain(
      '<nav class="path" aria-label="Path"><a class="rev" href="/acme/public/tree/main" title="The trunk">main</a><span class="sep">/</span><a href="/acme/public/tree/main/docs">docs</a><span class="sep">/</span><span class="here">guide.md</span></nav>'
    )
  })

  it('names the file and the revision in the title', async () => {
    expect(await page('/acme/public/blob/main/docs/guide.md')).toContain('<title>docs/guide.md at main · acme/public · Spec Forge</title>')
  })

  it('finds a file on a branch whose name holds a slash', async () => {
    expect(await said('/acme/public/blob/feature/pages/docs/guide.md')).toContain(
      '<span class="l" id="L4">the branch changed this line\n</span>'
    )
  })

  it('shows a file whose name needs encoding', async () => {
    expect(await said('/acme/public/blob/main/docs/first%20steps%20%231%3F.md')).toContain('<span class="l" id="L1">Widgets\n</span>')
  })

  it("links a file's bytes at the revision the page is at", async () => {
    expect(await said('/acme/public/blob/v1.0.0/docs/guide.md')).toContain('<a href="/acme/public/raw/v1.0.0/docs/guide.md"> Raw</a>')
  })

  it("links a file's bytes at the commit when the page is at one", async () => {
    expect(await said(`/acme/public/blob/${pages.history.feature}/docs/guide.md`)).toContain(
      `<a href="/acme/public/raw/${pages.history.feature}/docs/guide.md"> Raw</a>`
    )
  })

  it('shows a symbolic link as the text of its target, and never what it points at', async () => {
    expect(await said('/acme/public/blob/main/link')).toContain('<span class="l" id="L1">docs/guide.md\n</span>')
  })

  it('offers no rendering of a symbolic link whose name ends as Markdown does', async () => {
    expect(await said('/acme/public/blob/main/linked/README.md')).not.toContain('class="faces"')
  })
})

// note: Two guides as text orders them. Git lists them the other way round: the bytes of a character past the Basic Multilingual Plane are greater than those of one at its end, while its code units are smaller.
const GUIDES = ['a/guide-\u{1F600}.md', 'a/guide-\uE000.md']

describe('the files a newcomer is pointed at', () => {
  const temp = useTempDir()

  it('are ordered by path as text orders it where two help as much, whatever order Git lists them in', async () => {
    const pages = await startPages(temp.path, { extra: { [GUIDES[0] as string]: 'one\n', [GUIDES[1] as string]: 'two\n' } })
    await pages.api('PATCH', '/repositories/acme/public', pages.owner, { defaultBranch: 'extra' })
    const said = saidBy((await pages.forge.send('GET', '/acme/public')).body)
    await pages.forge.stop()
    expect([...said.matchAll(/<li><a href="\/acme\/public\/blob\/extra\/([^"]*)"><span class="name">/g)].map((pick) => pick[1])).toEqual([
      ...GUIDES.map((name) => `a/${encodeURIComponent(name.slice(2))}`),
      'docs/README.md',
      'docs/guide.md',
    ])
  })
})
