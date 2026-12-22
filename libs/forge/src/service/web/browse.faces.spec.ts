import type { PagesForge } from '../__test-utils__/pages'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { ODD_BRANCH, saidBy, startPages } from '../__test-utils__/pages'
import { STAND_IN, STAND_IN_MODULE } from '../__test-utils__/readme-worker'

const GAVE_UP = '<p class="note">This file could not be rendered, so it is shown as its source.</p>'
const HELD_HTML = '<p class="note">This file holds HTML, which is not shown.</p>'
const MORE_LINES = 'This file holds more lines than the 10,000 shown.'

// note: The files of the branch `extra`, each a shape a file's page shows in a way of its own.
const FILES = {
  'faces/unended.txt': 'one\ntwo',
  'faces/bound.txt': 'x\n'.repeat(10000),
  'faces/long.txt': 'x\n'.repeat(10001),
  // why: under the largest file shown, while every `&` is five bytes of HTML, so its page would pass the largest page
  'faces/dense.txt': '&'.repeat(1000000),
  'faces/other.markdown': 'Hello there\n',
  'faces/thrown.md': STAND_IN.throw,
  'faces/most.md': 'y'.repeat(65536),
  'faces/over.md': 'y'.repeat(65537),
  'faces/binary.md': Buffer.from([35, 32, 0, 1]),
}

describe('the face a file is shown in', () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge

  /**
   * Asks for a file's page as nobody and reads what it says.
   *
   * @param path - What follows the repository's path.
   * @returns What is inside its `main` element, without the drawings.
   */
  const said = async (path: string): Promise<string> => saidBy((await pages.forge.send('GET', `/acme/public/${path}`)).body)

  /**
   * Reads what a file's page states of the file above it: its kind, its size and its lines.
   *
   * @param path - What follows the repository's path.
   * @returns The line at the head of the file.
   */
  const stated = async (path: string): Promise<string | undefined> => /<div class="head"><span>([^<]*)<\/span>/.exec(await said(path))?.[1]

  /**
   * Reads which face a file's switch marks as the one shown.
   *
   * @param path - What follows the repository's path.
   * @returns `Rendered`, `Source`, or `null` for a page without a switch or with neither marked.
   */
  const marked = async (path: string): Promise<string | null> =>
    /<span class="faces">.*?aria-current="true">([^<]*)<\/a>/.exec(await said(path))?.[1] ?? null

  before(async () => {
    pages = await startPages(temp.path, { big: true, odd: true, extra: FILES }, { options: { readmeWorker: STAND_IN_MODULE } })
  })

  after(async () => {
    await pages.forge.stop()
  })

  it.each([
    ['a source file', 'blob/main/src/main.ts', 'TypeScript · 42 B · 2 lines'],
    ['a file whose last line has no end', 'blob/extra/faces/unended.txt', 'Text · 7 B · 2 lines'],
    ['Markdown shown as its source', 'blob/main/docs/guide.md?face=source', 'Markdown · 41 B · 4 lines'],
    ['Markdown that is rendered', 'blob/main/docs/guide.md', 'Markdown · 41 B'],
    ['a symbolic link', 'blob/main/link', 'Symbolic link · 13 B · 1 line'],
    ['a picture', 'blob/main/docs/logo.png', 'Picture · 12 B'],
    ['a picture whose ending is in capitals', 'blob/main/docs/photo.JPG', 'Picture · 12 B'],
    ['an SVG, which is shown as its source', 'blob/main/docs/drawing.svg', 'SVG picture · 72 B · 1 line'],
    ['a binary file', 'blob/main/bin/data.bin', '5 B'],
    ['a text file past the largest shown', 'blob/big/big/big.txt', 'Text · 1.3 MB'],
    ['a binary file past the largest shown', 'blob/big/big/big.bin', '1.5 MB'],
    ['a file whose page would pass the largest page', 'blob/extra/faces/dense.txt', 'Text · 1.0 MB'],
    ['a file of as many lines as are shown', 'blob/extra/faces/bound.txt', 'Text · 20.0 kB · 10000 lines'],
    ['a file of more lines than are shown', 'blob/extra/faces/long.txt', 'Text · 20.0 kB · 10000+ lines'],
  ])('states the kind, the size and the lines of %s', async (_name, path, line) => {
    expect(await stated(path)).toBe(line)
  })

  it('shows a source file highlighted, a line of the page per line of the file', async () => {
    expect(await said('blob/main/src/main.ts')).toContain(
      '<pre class="code"><code><span class="l" id="L1"><span class="k">export</span> <span class="k">const</span> one = <span class="n">1</span>\n</span><span class="l" id="L2"><span class="k">export</span> <span class="k">const</span> two = <span class="n">2</span>\n</span></code></pre>'
    )
  })

  it('numbers the lines of a source file, each number a link to its line', async () => {
    expect(await said('blob/main/src/main.ts')).toContain(
      '<pre class="lines" aria-hidden="true"><a href="#L1">1</a><a href="#L2">2</a></pre>'
    )
  })

  it('offers no other face of a file that is no Markdown', async () => {
    expect(await said('blob/main/src/main.ts')).not.toContain('class="faces"')
  })

  it('escapes the text of a file it shows as source', async () => {
    expect(await said('blob/main/docs/drawing.svg')).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })

  it('shows an SVG as no picture', async () => {
    expect(await said('blob/main/docs/drawing.svg')).not.toContain('<img')
  })

  it('renders Markdown for a reader who reads to understand', async () => {
    expect(await said('blob/main/docs/guide.md')).toContain(
      '<div class="body prose"><p># Guide\n\nsecond line\nthird line, changed\n</p></div>'
    )
  })

  it.each([
    ['read to understand', 'blob/main/docs/guide.md', 'Rendered'],
    ['read for its code', 'blob/main/docs/guide.md?as=inspect', 'Source'],
    ['read to follow it', 'blob/main/docs/guide.md?as=trace', 'Source'],
    ['asked for as its source', 'blob/main/docs/guide.md?face=source', 'Source'],
    ['asked for rendered by a reader of code', 'blob/main/docs/guide.md?as=inspect&face=rendered', 'Rendered'],
    ['asked for rendered by a reader who follows', 'blob/main/docs/guide.md?as=trace&face=rendered', 'Rendered'],
    ['asked for in a face there is none of', 'blob/main/docs/guide.md?face=sideways', 'Source'],
    ['whose name ends in .markdown', 'blob/extra/faces/other.markdown', 'Rendered'],
    ['of the most bytes rendered', 'blob/extra/faces/most.md', 'Rendered'],
    ['of a byte more than is rendered', 'blob/extra/faces/over.md', 'Source'],
    ['its parser throws on', 'blob/extra/faces/thrown.md', 'Source'],
    ['that is binary', 'blob/extra/faces/binary.md', null],
  ])('marks the face it shows of Markdown %s', async (_name, path, face) => {
    expect(await marked(path)).toBe(face)
  })

  it('shows Markdown asked for as its source with its lines', async () => {
    expect(await said('blob/main/docs/guide.md?face=source')).toContain('<span class="l" id="L3">second line\n</span>')
  })

  it('shows a rendering it kept as it showed it first', async () => {
    const first = await said('blob/extra/faces/other.markdown')
    expect(await said('blob/extra/faces/other.markdown')).toBe(first)
  })

  it('leads a link of rendered Markdown to the file beside it', async () => {
    expect(await said('blob/main/docs/README.md')).toContain('<a href="/acme/public/blob/main/docs/guide.md">Guide</a>')
  })

  it('shows a picture of rendered Markdown by the bytes of the file beside it', async () => {
    expect(await said('blob/main/docs/README.md')).toContain('<img src="/acme/public/raw/main/docs/logo.png" alt="Logo">')
  })

  it('writes a link of rendered Markdown that leaves the repository as its text alone', async () => {
    expect(await said('blob/main/docs/README.md')).not.toContain('outside.md')
  })

  it('shows no HTML that Markdown holds, and says so', async () => {
    const page = await said('blob/main/docs/README.md')
    expect([page.includes(HELD_HTML), page.includes('<script>')]).toEqual([true, false])
  })

  it('leads a link of rendered Markdown on a branch whose name holds a slash to that branch', async () => {
    expect(await said('blob/feature/pages/docs/README.md')).toContain('<a href="/acme/public/blob/feature/pages/docs/guide.md">Guide</a>')
  })

  it('leads a link of rendered Markdown on a branch whose name needs encoding to that branch', async () => {
    expect(await said(`blob/${encodeURIComponent(ODD_BRANCH)}/docs/README.md`)).toContain(
      '<a href="/acme/public/blob/it&#39;s%26co/docs/guide.md">Guide</a>'
    )
  })

  it('leads a link of rendered Markdown at a commit to that commit', async () => {
    expect(await said(`blob/${pages.history.docs}/docs/README.md`)).toContain(
      `<a href="/acme/public/blob/${pages.history.docs}/docs/guide.md">Guide</a>`
    )
  })

  it('shows Markdown its parser throws on as its source, and says so', async () => {
    const page = await said('blob/extra/faces/thrown.md')
    expect([page.includes(GAVE_UP), page.includes(`<span class="l" id="L1">${STAND_IN.throw}\n</span>`)]).toEqual([true, true])
  })

  it('shows Markdown past the most bytes rendered as its source, and says nothing went wrong', async () => {
    const page = await said('blob/extra/faces/over.md')
    expect([page.includes(GAVE_UP), page.includes('<span class="l" id="L1">yyyy')]).toEqual([false, true])
  })

  it('says nothing went wrong of Markdown a reader asked for as its source', async () => {
    expect(await said('blob/extra/faces/thrown.md?face=source')).not.toContain(GAVE_UP)
  })

  it('shows a picture by its bytes at the revision of the page', async () => {
    expect(await said('blob/main/docs/logo.png')).toContain('<img class="shown" src="/acme/public/raw/main/docs/logo.png" alt="logo.png">')
  })

  it('shows a picture at a commit by its bytes at that commit', async () => {
    expect(await said(`blob/${pages.history.docs}/docs/logo.png`)).toContain(
      `<img class="shown" src="/acme/public/raw/${pages.history.docs}/docs/logo.png" alt="logo.png">`
    )
  })

  it('says a file is binary, and links its bytes', async () => {
    expect(await said('blob/main/bin/data.bin')).toContain(
      '<p class="note">This file is binary (5 B). <a href="/acme/public/raw/main/bin/data.bin">Download it</a>.</p>'
    )
  })

  it('says a file whose name ends as Markdown does is binary when it is', async () => {
    expect(await said('blob/extra/faces/binary.md')).toContain('This file is binary (4 B).')
  })

  it.each([
    ['a text file past the largest shown', 'big/big/big.txt', '1.3 MB'],
    ['a binary file past the largest shown, which is never read', 'big/big/big.bin', '1.5 MB'],
    ['a file whose page would pass the largest page', 'extra/faces/dense.txt', '1.0 MB'],
  ])('says %s is too large to show, and links its bytes', async (_name, place, size) => {
    expect(await said(`blob/${place}`)).toContain(
      `<p class="note">This file is too large to show (${size}). <a href="/acme/public/raw/${place}">Download it</a>.</p>`
    )
  })

  it('shows the first 10,000 lines of a file that holds more', async () => {
    expect((await said('blob/extra/faces/long.txt')).split('<span class="l" id="L')).toHaveLength(10001)
  })

  it('says a file holds more lines than it shows, and links all of them', async () => {
    expect(await said('blob/extra/faces/long.txt')).toContain(
      `<p class="note">${MORE_LINES} <a href="/acme/public/raw/extra/faces/long.txt">Its raw bytes</a> hold all of them.</p>`
    )
  })

  it('says no such thing of a file of exactly as many lines as it shows', async () => {
    expect(await said('blob/extra/faces/bound.txt')).not.toContain(MORE_LINES)
  })
})
