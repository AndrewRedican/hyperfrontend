import type { TreeEntry } from '../git'
import type { BlobView } from './blob'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { describe, expect, it } from '@hyperfrontend/testing'
import { icon } from '../icons'
import { blobView, numbered, PAGE_SHOWN_LINES } from './blob'
import { heatMark, note } from './parts'

const FILE: TreeEntry = { mode: '100644', type: 'blob', id: 'b'.repeat(40), size: 42, name: 'index.ts' }

// note: A Markdown file below `docs`, which has two faces.
const GUIDE = { path: ['docs', 'guide.md'], entry: { ...FILE, name: 'guide.md' }, markdown: true } as const

/**
 * Writes the page of a file, a source file of two lines on `main` unless told otherwise.
 *
 * @param over - What differs.
 * @returns The panel as HTML.
 */
function page(over: Partial<BlobView> = {}): string {
  return blobView({
    base: '/acme/widgets',
    revision: 'main',
    path: ['src', 'index.ts'],
    entry: FILE,
    face: 'source',
    lines: ['one', 'two'],
    more: false,
    rendered: '',
    line: null,
    markdown: false,
    heat: 'none',
    ...over,
  })
}

/**
 * Reads what the head of a file's page states of the file: its kind, its size and its lines.
 *
 * @param html - A file's page.
 * @returns The line at the head of the file.
 */
function stated(html: string): string | undefined {
  return /<div class="head"><span>([^<]*)<\/span>/.exec(html)?.[1]
}

describe('numbered', () => {
  it('writes the numbers in a column of their own, and each line as an element its number links to', () => {
    expect(numbered(['<span class="k">const</span> a = 1', 'b'])).toBe(
      '<div class="blob"><pre class="lines" aria-hidden="true"><a href="#L1">1</a><a href="#L2">2</a></pre><pre class="code"><code><span class="l" id="L1"><span class="k">const</span> a = 1\n</span><span class="l" id="L2">b\n</span></code></pre></div>'
    )
  })

  it('writes a line as it is given, which is HTML already', () => {
    expect(numbered(['a &lt; b'])).toContain('<span class="l" id="L1">a &lt; b\n</span>')
  })

  it('writes two empty columns for a file without a line', () => {
    expect(numbered([])).toBe('<div class="blob"><pre class="lines" aria-hidden="true"></pre><pre class="code"><code></code></pre></div>')
  })
})

describe('blobView', () => {
  it('writes a source file as a panel: what it is, the way to its raw bytes, and its lines with their numbers', () => {
    expect(page()).toBe(
      `<section class="panel"><div class="head"><span>TypeScript · 42 B · 2 lines</span><span class="end"><a href="/acme/widgets/raw/main/src/index.ts">${icon('download')} Raw</a></span></div>${numbered(['one', 'two'])}</section>`
    )
  })

  describe('the head', () => {
    it.each([
      ['README.md', 'Markdown'],
      ['package.json', 'JSON'],
      ['parse.spec.TS', 'TypeScript'],
      ['LICENSE', 'Licence'],
      ['Makefile', 'Build recipes'],
    ])('says what %s is, by its ending before its name', (name, kind) => {
      expect(stated(page({ entry: { ...FILE, name } }))).toBe(`${kind} · 42 B · 2 lines`)
    })

    it('says only the size and the lines of a file whose name says nothing', () => {
      expect(stated(page({ entry: { ...FILE, name: 'data.bin' } }))).toBe('42 B · 2 lines')
    })

    it('says that a symbolic link is one, whatever its name ends in', () => {
      expect(stated(page({ entry: { ...FILE, mode: '120000', size: 13, name: 'README.md' }, lines: ['docs/guide.md'] }))).toBe(
        'Symbolic link · 13 B · 1 line'
      )
    })

    it.each([
      ['no line', 0, false, '0 lines'],
      ['one line', 1, false, '1 line'],
      ['two lines', 2, false, '2 lines'],
      ['as many lines as a page shows', PAGE_SHOWN_LINES, false, `${PAGE_SHOWN_LINES} lines`],
      ['more lines than a page shows', PAGE_SHOWN_LINES, true, `${PAGE_SHOWN_LINES}+ lines`],
    ])('counts the lines of a file of %s', (_what, count, more, said) => {
      expect(stated(page({ lines: from({ length: count }, () => 'x'), more }))).toBe(`TypeScript · 42 B · ${said}`)
    })

    it.each(['rendered', 'picture', 'binary', 'large'] as const)('counts no lines of a file shown as %s', (face) => {
      expect(stated(page({ face }))).toBe('TypeScript · 42 B')
    })

    it('says the size as a person reads it', () => {
      expect(stated(page({ entry: { ...FILE, size: 1300000 }, face: 'large' }))).toBe('TypeScript · 1.3 MB')
    })

    it('says a size of nothing for an entry without one', () => {
      expect(stated(page({ entry: { ...FILE, size: null }, face: 'binary' }))).toBe('TypeScript · 0 B')
    })

    it('marks a file the latest changeset touched, by how much of it changed', () => {
      expect(page({ heat: 3 })).toContain(`2 lines</span>${heatMark(3)}<span class="end">`)
    })

    it('leaves a file the latest changeset left alone unmarked', () => {
      expect(page()).toContain('2 lines</span><span class="end">')
    })

    it('leads to the raw bytes at the revision of the page, a slash of its name staying a slash', () => {
      expect(page({ revision: 'feature/a b' })).toContain(
        `<span class="end"><a href="/acme/widgets/raw/feature/a%20b/src/index.ts">${icon('download')} Raw</a></span>`
      )
    })

    it('encodes every segment of the path in the address of the raw bytes', () => {
      expect(page({ path: ['docs', 'first steps #1?.md'] })).toContain('<a href="/acme/widgets/raw/main/docs/first%20steps%20%231%3F.md">')
    })

    it('escapes the path of the repository in the address of the raw bytes', () => {
      expect(page({ base: '/acme/a&b' })).toContain('<a href="/acme/a&amp;b/raw/main/src/index.ts">')
    })
  })

  describe('the two faces of Markdown', () => {
    it('links both faces before the raw bytes, and marks the rendered one where it is shown', () => {
      expect(page({ ...GUIDE, face: 'rendered' })).toContain(
        '<span class="end"><span class="faces"><a href="/acme/widgets/blob/main/docs/guide.md?face=rendered" aria-current="true">Rendered</a><a href="/acme/widgets/blob/main/docs/guide.md?face=source">Source</a></span><a href="/acme/widgets/raw/main/docs/guide.md">'
      )
    })

    it('marks the source where it is shown', () => {
      expect(page({ ...GUIDE, face: 'source' })).toContain(
        '<a href="/acme/widgets/blob/main/docs/guide.md?face=rendered">Rendered</a><a href="/acme/widgets/blob/main/docs/guide.md?face=source" aria-current="true">Source</a>'
      )
    })

    it.each(['binary', 'large'] as const)('marks neither face of Markdown that is shown as %s', (face) => {
      expect(page({ ...GUIDE, face })).toContain(
        '<a href="/acme/widgets/blob/main/docs/guide.md?face=rendered">Rendered</a><a href="/acme/widgets/blob/main/docs/guide.md?face=source">Source</a>'
      )
    })

    it('offers no other face of a file that is no Markdown', () => {
      expect(page()).not.toContain('class="faces"')
    })

    it('encodes the path in the addresses of the faces, at the revision of the page', () => {
      expect(page({ ...GUIDE, revision: 'feature/pages', path: ['docs', 'a&b "1".md'] })).toContain(
        '<a href="/acme/widgets/blob/feature/pages/docs/a%26b%20%221%22.md?face=rendered">Rendered</a>'
      )
    })
  })

  describe('the line above what is shown', () => {
    it('writes the line between the head and the file, as it is given', () => {
      expect(page({ line: 'Shown as its <b>source</b>.' })).toContain(
        `</span></div><div class="body">${note('Shown as its <b>source</b>.')}</div><div class="blob">`
      )
    })

    it('writes nothing between the head and the file without a line', () => {
      expect(page()).toContain('</span></div><div class="blob">')
    })
  })

  describe('a file shown as its source', () => {
    it('says above the lines that the file holds more than the most shown, and links all of them', () => {
      expect(page({ more: true })).toContain(
        `</span></div>${note(`This file holds more lines than the ${PAGE_SHOWN_LINES / 1000},000 shown. <a href="/acme/widgets/raw/main/src/index.ts">Its raw bytes</a> hold all of them.`)}<div class="blob">`
      )
    })

    it('says no such thing of a file whose lines are all shown', () => {
      expect(page()).not.toContain('more lines')
    })

    it('writes the lines as they are given, which are HTML already', () => {
      expect(page({ lines: ['<span class="k">const</span> a = 1 &lt; 2'] })).toContain(
        '<code><span class="l" id="L1"><span class="k">const</span> a = 1 &lt; 2\n</span></code>'
      )
    })
  })

  describe('a file shown otherwise', () => {
    it('shows rendered Markdown as it is given, in the body of the panel', () => {
      expect(page({ ...GUIDE, face: 'rendered', rendered: '<h1>Guide</h1><p>a &amp; b</p>' })).toContain(
        '</span></div><div class="body prose"><h1>Guide</h1><p>a &amp; b</p></div></section>'
      )
    })

    it('shows a picture by its raw bytes, named for a reader of the page aloud', () => {
      expect(page({ path: ['docs', 'logo.png'], entry: { ...FILE, name: 'logo.png' }, face: 'picture' })).toContain(
        '</span></div><img class="shown" src="/acme/widgets/raw/main/docs/logo.png" alt="logo.png"></section>'
      )
    })

    it('escapes the name of a picture and encodes it in its address', () => {
      expect(page({ path: ['a&b "<1>".png'], entry: { ...FILE, name: 'a&b "<1>".png' }, face: 'picture' })).toContain(
        '<img class="shown" src="/acme/widgets/raw/main/a%26b%20%22%3C1%3E%22.png" alt="a&amp;b &quot;&lt;1&gt;&quot;.png">'
      )
    })

    it('says that a file is binary and how large it is, and links its bytes', () => {
      expect(page({ path: ['bin', 'data.bin'], entry: { ...FILE, size: 5, name: 'data.bin' }, face: 'binary' })).toContain(
        `</span></div><div class="body">${note('This file is binary (5 B). <a href="/acme/widgets/raw/main/bin/data.bin">Download it</a>.')}</div></section>`
      )
    })

    it('says that a file is too large to show and how large it is, and links its bytes', () => {
      expect(page({ entry: { ...FILE, size: 1300000 }, face: 'large' })).toContain(
        `</span></div><div class="body">${note('This file is too large to show (1.3 MB). <a href="/acme/widgets/raw/main/src/index.ts">Download it</a>.')}</div></section>`
      )
    })

    it.each(['rendered', 'picture', 'binary', 'large'] as const)('writes no lines of a file shown as %s', (face) => {
      expect(page({ face })).not.toContain('class="blob"')
    })
  })
})
