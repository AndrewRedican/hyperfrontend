import type { PagesForge } from '../__test-utils__/pages'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { saidBy, startPages } from '../__test-utils__/pages'

// note: The files of the branch `extra` a preview is cut for: by its lines, by its bytes, or not at all.
const FILES = {
  'peek/exact.txt': 'z\n'.repeat(24),
  'peek/thirty.txt': 'z\n'.repeat(30),
  // why: 20 lines of 1,001 bytes pass the 16,384 bytes a preview reads within the 17th line, of which half is read
  'peek/wide.txt': `${'y'.repeat(1000)}\n`.repeat(20),
  'peek/long.txt': 'x\n'.repeat(10000),
}

describe('the fragments a page takes in', () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge
  let extra = ''

  /**
   * Asks for a fragment as nobody and reads what it says.
   *
   * @param path - What follows the repository's path, `{main}` for the id of the tip of `main` and `{extra}` for that of `extra`.
   * @param cookie - The `Cookie` header, or none.
   * @returns The fragment, without the drawings.
   */
  const said = async (path: string, cookie?: string): Promise<string> =>
    saidBy(
      (
        await pages.forge.send(
          'GET',
          `/acme/public/${path.replace('{main}', pages.history.main).replace('{extra}', extra)}`,
          cookie === undefined ? {} : { Cookie: cookie }
        )
      ).body
    )

  /**
   * Asks for a target as it is written and keeps its status alone.
   *
   * @param path - What follows the repository's path, `{main}` for the id of the tip of `main`.
   * @returns What the instance answered with, as a number.
   */
  const status = async (path: string): Promise<number> =>
    (await pages.target('GET', `/acme/public/${path.replace('{main}', pages.history.main)}`)).status

  /**
   * Reads where the rows of a fragment lead, in the order it shows them.
   *
   * @param path - What follows the repository's path.
   * @returns The address of each row that has one.
   */
  const rows = async (path: string): Promise<readonly string[]> =>
    [...(await said(path)).matchAll(/<li class="row [a-z]+"[^>]*><a class="name" href="([^"]*)"/g)].map((row) => row[1] as string)

  before(async () => {
    pages = await startPages(temp.path, { extra: FILES })
    extra = /commit\/([0-9a-f]{40})/.exec((await pages.forge.send('GET', '/acme/public/commits/extra')).body)?.[1] ?? 'none'
  })

  after(async () => {
    await pages.forge.stop()
  })

  it.each([
    ['the rows of a directory', 'fold/{main}/docs'],
    ['the first lines of a file', 'peek/{main}/docs/guide.md'],
  ])('answers %s as a piece of a page, and no document', async (_name, path) => {
    const fragment = await said(path)
    expect([fragment.includes('<html'), fragment.includes('<main'), fragment.includes('<title>')]).toEqual([false, false, false])
  })

  it('lists the entries of a directory at a commit, each linked at that commit', async () => {
    expect([...(await rows('fold/{main}/docs'))].sort()).toEqual(
      ['README.md', 'drawing.svg', 'first%20steps%20%231%3F.md', 'guide.md', 'logo.png', 'photo.JPG'].map(
        (name) => `/acme/public/blob/${pages.history.main}/docs/${name}`
      )
    )
  })

  it('lists the root of a commit asked for without a path', async () => {
    expect(await rows('fold/{main}')).toContain(`/acme/public/tree/${pages.history.main}/docs`)
  })

  it('reads an address written with a slash at its end as the same directory', async () => {
    expect(await rows('fold/{main}/docs/')).toEqual(await rows('fold/{main}/docs'))
  })

  it('lists a directory of a commit no branch has at its tip', async () => {
    expect(await rows(`fold/${pages.history.docs}/src`)).toEqual([`/acme/public/blob/${pages.history.docs}/src/main.ts`])
  })

  it.each([
    ['a branch', 'main', 'main'],
    ['a branch whose name holds a slash', 'feature%2Fpages', 'feature/pages'],
    ['a tag', 'v1.0.0', 'v1.0.0'],
  ])('links the entries at %s the page was at', async (_name, at, revision) => {
    expect(await rows(`fold/{main}/docs?at=${at}`)).toContain(`/acme/public/blob/${revision}/docs/guide.md`)
  })

  it('pins what a row of the fragment unfolds to the same commit, and carries the revision and the stance on', async () => {
    expect(await said('fold/{main}?at=main&as=inspect')).toContain(
      `<li class="row dir" data-fold="/acme/public/fold/${pages.history.main}/docs?at=main&amp;as=inspect">`
    )
  })

  it('pins what a row of the fragment previews to the same commit', async () => {
    expect(await said('fold/{main}/docs?at=main')).toContain(`data-peek="/acme/public/peek/${pages.history.main}/docs/guide.md"`)
  })

  it.each([
    ['read to understand', 'read', { sizes: false, last: false }],
    ['read for its code', 'inspect', { sizes: true, last: false }],
    ['read to follow it', 'trace', { sizes: false, last: true }],
  ] as const)('writes the rows of a directory %s', async (_name, stance, facts) => {
    const fragment = await said(`fold/{main}/docs?as=${stance}`)
    expect({
      sizes: fragment.includes('<span class="meta">41 B</span>'),
      last: fragment.includes('<span class="say">change the guide</span>'),
    }).toEqual(facts)
  })

  it('writes the rows in the stance the cookie of the browser keeps', async () => {
    expect(await said('fold/{main}/docs', 'forge-stance=inspect')).toContain('<span class="meta">41 B</span>')
  })

  it.each([
    ['a branch in the place of the commit', 'fold/main/docs'],
    ['the start of an id', `fold/${'a'.repeat(10)}/docs`],
    ['an id a character short', `fold/${'a'.repeat(39)}/docs`],
    ['an id a character long', `fold/${'a'.repeat(41)}/docs`],
    ['an id written in capitals', `fold/${'A'.repeat(40)}/docs`],
    ['a commit the repository does not hold', `fold/${'0'.repeat(39)}1/docs`],
    ['a directory the commit does not hold', 'fold/{main}/gone'],
    ['a file asked for as a directory', 'fold/{main}/docs/guide.md'],
    ['a submodule asked for as a directory', 'fold/{main}/vendor/lib'],
    ['a branch in the place of the commit of a preview', 'peek/main/docs/guide.md'],
    ['the start of an id in a preview', `peek/${'a'.repeat(10)}/docs/guide.md`],
    ['a preview at a commit the repository does not hold', `peek/${'0'.repeat(39)}1/docs/guide.md`],
    ['a preview of a file the commit does not hold', 'peek/{main}/docs/gone.md'],
    ['a preview of a directory', 'peek/{main}/docs'],
    ['a preview of the root', 'peek/{main}'],
    ['a preview of a submodule', 'peek/{main}/vendor/lib'],
    ['a preview below a file', 'peek/{main}/docs/guide.md/more'],
  ])('answers %s as an unknown path', async (_name, path) => {
    expect(await status(path)).toBe(404)
  })

  it.each([
    ['a tag object', 'tag', 'fold', ''],
    ['a file', 'blob', 'fold', ''],
    ['a tag object', 'tag', 'peek', '/README.md'],
    ['a file', 'blob', 'peek', '/README.md'],
  ] as const)('answers the id of %s in the place of the commit of a %s as an unknown path', async (_name, object, word, path) => {
    expect(await status(`${word}/${pages.history[object]}${path}`)).toBe(404)
  })

  it.each([
    ['dot segments', 'fold/{main}/../../private'],
    ['dot segments after a directory', 'fold/{main}/docs/../../../private'],
    ['encoded dot segments', 'fold/{main}/%2e%2e/%2e%2e/private'],
    ['an encoded slash', 'fold/{main}/docs%2f..%2f..'],
    ['a dot segment alone', 'fold/{main}/./docs'],
    ['dot segments in a preview', 'peek/{main}/../../private/README.md'],
    ['encoded dot segments in a preview', 'peek/{main}/docs/%2e%2e/%2e%2e/%2e%2e/private/README.md'],
    ['an encoded slash in a preview', 'peek/{main}/docs%2fguide.md'],
    ['an empty segment in a preview', 'peek/{main}//README.md'],
  ])('refuses a path that leaves the repository by %s', async (_name, path) => {
    expect(await status(path)).toBe(400)
  })

  it.each([
    ['another origin', '%2F%2Felsewhere.example'],
    ['a backslash', 'a%5Cb'],
    ['a line break', 'main%0d%0aX-Injected:%20yes'],
    ['more than a name holds', 'a'.repeat(256)],
    ['nothing', ''],
    ['dot segments', '..%2F..%2F..%2F-%2Fprefer'],
    ['a dot segment between names', 'feature%2F..%2Fpages'],
    ['a dot segment at its start', '.%2Fmain'],
    ['an empty segment', 'feature%2F%2Fpages'],
    ['a slash at its end', 'main%2F'],
  ])('refuses to link the rows at a revision written as %s', async (_name, at) => {
    expect(await status(`fold/{main}/docs?at=${at}`)).toBe(400)
  })

  it('takes a revision of as many characters as a name holds', async () => {
    expect(await status(`fold/{main}/docs?at=${'a'.repeat(255)}`)).toBe(200)
  })

  it('writes a revision that holds markup into the links of the rows encoded, and nowhere else', async () => {
    const fragment = (
      await pages.target('GET', `/acme/public/fold/${pages.history.main}/docs?at=%22%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E`)
    ).body
    expect([fragment.includes('<script>'), fragment.includes('/acme/public/blob/%22%3E%3Cscript%3Ealert(1)%3C/')]).toEqual([false, true])
  })

  it('shows the first lines of a file, highlighted, and states its kind and its size', async () => {
    expect(await said('peek/{main}/docs/guide.md')).toBe(
      '<pre><code><span class="d"># Guide</span>\n\nsecond line\nthird line, changed</code></pre><p class="note">Markdown · 41 B</p>'
    )
  })

  it('highlights the first lines of a source file', async () => {
    expect(await said('peek/{main}/src/main.ts')).toBe(
      '<pre><code><span class="k">export</span> <span class="k">const</span> one = <span class="n">1</span>\n<span class="k">export</span> <span class="k">const</span> two = <span class="n">2</span></code></pre><p class="note">TypeScript · 42 B</p>'
    )
  })

  it('escapes the text of a file it previews', async () => {
    expect(await said('peek/{main}/docs/drawing.svg')).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })

  it('previews a symbolic link as the text of its target', async () => {
    expect(await said('peek/{main}/link')).toContain('<pre><code>docs/guide.md</code></pre>')
  })

  it('previews a file whose name needs encoding', async () => {
    expect(await said('peek/{main}/docs/first%20steps%20%231%3F.md')).toContain('<pre><code>Widgets</code></pre>')
  })

  it('previews a picture by its bytes at the commit', async () => {
    expect(await said('peek/{main}/docs/logo.png')).toBe(
      `<img src="/acme/public/raw/${pages.history.main}/docs/logo.png" alt=""><p class="note">Picture · 12 B</p>`
    )
  })

  it('says a file is binary and shows none of it', async () => {
    expect(await said('peek/{main}/bin/data.bin')).toBe('<p class="note">Binary · 5 B</p>')
  })

  it.each([
    ['of exactly as many lines as it shows', 'exact', 24, 'Text · 48 B'],
    ['of more lines than it shows', 'thirty', 24, 'Text · 60 B · the first 24 lines'],
    ['of more bytes than it reads, in few lines', 'wide', 16, 'Text · 20.0 kB · the first 16 lines'],
    ['of more bytes than it reads, in many lines', 'long', 24, 'Text · 20.0 kB · the first 24 lines'],
  ])('previews a file %s by its whole lines, and says how many they are', async (_name, which, lines, note) => {
    const fragment = await said(`peek/{extra}/peek/${which}.txt`)
    expect([
      /<pre><code>([^<]*)<\/code><\/pre>/.exec(fragment)?.[1]?.split(/\r?\n/).length,
      /<p class="note">([^<]*)<\/p>/.exec(fragment)?.[1],
    ]).toEqual([lines, note])
  })

  it('shows no line of a preview that its read cut in two', async () => {
    expect(/<pre><code>([^<]*)<\/code><\/pre>/.exec(await said('peek/{extra}/peek/wide.txt'))?.[1]).toBe(
      `${'y'.repeat(1000)}\n`.repeat(16).slice(0, -1)
    )
  })
})
