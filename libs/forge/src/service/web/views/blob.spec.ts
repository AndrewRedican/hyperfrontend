import type { TreeEntry } from '../git'
import { describe, expect, it } from '@hyperfrontend/testing'
import { blobView } from './blob'

const FILE: TreeEntry = { mode: '100644', type: 'blob', id: 'a'.repeat(40), size: 12, name: 'a.txt' }

/**
 * Writes the page of a file at the root of `main`.
 *
 * @param text - The file's text, or `null` for a file that is not shown.
 * @param binary - Whether a file that is not shown is binary.
 * @param entry - The file's entry.
 * @returns The page's HTML.
 */
function page(text: string | null, binary = false, entry = FILE): string {
  return blobView({ base: '/acme/widgets', revision: 'main', path: ['a.txt'], entry, text, binary })
}

describe('blobView', () => {
  it('numbers each line and gives it an anchor', () => {
    expect(page('one\ntwo\n')).toContain(
      '<div class="blob"><pre class="lines"><a id="L1" href="#L1">1</a>\n<a id="L2" href="#L2">2</a></pre><pre class="code">one\ntwo\n</pre></div>'
    )
  })

  it('numbers a last line that does not end in a line feed', () => {
    expect(page('one\ntwo')).toContain('<a id="L2" href="#L2">2</a></pre>')
  })

  it('numbers the one line of an empty file', () => {
    expect(page('')).toContain('<pre class="lines"><a id="L1" href="#L1">1</a></pre><pre class="code"></pre>')
  })

  it('numbers the one line of a file that is a line feed', () => {
    expect(page('\n')).toContain('<pre class="lines"><a id="L1" href="#L1">1</a></pre>')
  })

  it('escapes the text', () => {
    expect(page('<script>')).toContain('<pre class="code">&lt;script&gt;</pre>')
  })

  it("writes the file's size and the link to its bytes", () => {
    expect(page('a')).toContain('<p class="note">12 bytes · <a href="/acme/widgets/raw/main/a.txt">Raw</a></p>')
  })

  it('says a symbolic link is one, above the text of its target', () => {
    expect(page('docs/guide.md', false, { ...FILE, mode: '120000' })).toContain('<p class="note">Symbolic link to the path below, 12 bytes')
  })

  it('says a file is binary, with its size and the link to its bytes', () => {
    expect(page(null, true)).toContain('<p class="note">This file is binary (12 bytes). <a href="/acme/widgets/raw/main/a.txt">Raw</a></p>')
  })

  it('says a file is too large to show, with its size and the link to its bytes', () => {
    expect(page(null, false, { ...FILE, size: 2000000 })).toContain(
      '<p class="note">This file is too large to show (2000000 bytes). <a href="/acme/widgets/raw/main/a.txt">Raw</a></p>'
    )
  })

  it('writes no size for an entry without one', () => {
    expect(page(null, true, { ...FILE, size: null })).toContain('(0 bytes)')
  })
})
