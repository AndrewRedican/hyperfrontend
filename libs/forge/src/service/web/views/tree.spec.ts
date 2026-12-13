import type { TreeEntry } from '../git'
import { describe, expect, it } from '@hyperfrontend/testing'
import { trail, treeView } from './tree'

const ID = 'a'.repeat(40)

/**
 * Writes the listing of one entry at the root of `main`.
 *
 * @param entry - What the directory holds.
 * @returns The listing's HTML.
 */
function listing(entry: TreeEntry): string {
  return treeView({ base: '/acme/widgets', revision: 'main', path: ['src'], entries: [entry], more: false })
}

describe('trail', () => {
  it('writes the revision alone at the root', () => {
    expect(trail('/acme/widgets', 'main', [])).toBe('<nav class="path"><a href="/acme/widgets/tree/main">main</a></nav>')
  })

  it('links every directory above the last segment', () => {
    expect(trail('/acme/widgets', 'feature/pages', ['docs', 'guides', 'a <b>.md'])).toBe(
      '<nav class="path"><a href="/acme/widgets/tree/feature/pages">feature/pages</a> / <a href="/acme/widgets/tree/feature/pages/docs">docs</a> / <a href="/acme/widgets/tree/feature/pages/docs/guides">guides</a> / a &lt;b&gt;.md</nav>'
    )
  })
})

describe('treeView', () => {
  it('links a directory to its page', () => {
    expect(listing({ mode: '040000', type: 'tree', id: ID, size: null, name: 'lib' })).toContain(
      '<tr class="dir"><td><a href="/acme/widgets/tree/main/src/lib">lib</a></td><td class="size"></td></tr>'
    )
  })

  it('links a file to its page, with its size', () => {
    expect(listing({ mode: '100644', type: 'blob', id: ID, size: 12, name: 'a b.ts' })).toContain(
      '<tr class="file"><td><a href="/acme/widgets/blob/main/src/a%20b.ts">a b.ts</a></td><td class="size">12</td></tr>'
    )
  })

  it('links a symbolic link to the page that shows its target', () => {
    expect(listing({ mode: '120000', type: 'blob', id: ID, size: 9, name: 'current' })).toContain(
      '<tr class="link"><td><a href="/acme/widgets/blob/main/src/current">current</a></td>'
    )
  })

  it('writes a submodule as its commit id, without a link', () => {
    expect(listing({ mode: '160000', type: 'commit', id: ID, size: null, name: 'vendor' })).toContain(
      `<tr class="submodule"><td>vendor <code class="id">${ID}</code></td><td></td></tr>`
    )
  })

  it('says nothing of more entries when all are shown', () => {
    expect(listing({ mode: '040000', type: 'tree', id: ID, size: null, name: 'lib' })).not.toContain('class="note"')
  })

  it('says a directory holds more entries than are shown', () => {
    expect(treeView({ base: '/acme/widgets', revision: 'main', path: [], entries: [], more: true })).toContain(
      '<p class="note">This directory holds more entries than the 5,000 shown.</p>'
    )
  })
})
