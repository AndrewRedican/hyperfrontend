import type { PathView } from './tree'
import { describe, expect, it } from '@hyperfrontend/testing'
import { icon } from '../icons'
import { pathView } from './tree'

/**
 * Writes where a page is, the root of the trunk `main` unless told otherwise.
 *
 * @param over - What differs.
 * @returns The trail as HTML.
 */
function trail(over: Partial<PathView> = {}): string {
  return pathView({ base: '/acme/widgets', revision: 'main', path: [], trunk: true, ...over })
}

describe('pathView', () => {
  it('writes the trunk alone at its root, as the way to that root', () => {
    expect(trail()).toBe(
      `<nav class="path" aria-label="Path"><a class="rev" href="/acme/widgets/tree/main" title="The trunk">${icon('trunk')}main</a></nav>`
    )
  })

  it('marks a revision that is not the trunk as one', () => {
    expect(trail({ revision: 'v1.0.0', trunk: false })).toBe(
      `<nav class="path" aria-label="Path"><a class="rev" href="/acme/widgets/tree/v1.0.0" title="A revision that is not the trunk">${icon('branch')}v1.0.0</a></nav>`
    )
  })

  it('links each step but the last to its directory, and writes the last as where the page is', () => {
    expect(trail({ path: ['src', 'lib', 'render.ts'] })).toBe(
      [
        `<nav class="path" aria-label="Path"><a class="rev" href="/acme/widgets/tree/main" title="The trunk">${icon('trunk')}main</a>`,
        '<a href="/acme/widgets/tree/main/src">src</a>',
        '<a href="/acme/widgets/tree/main/src/lib">lib</a>',
        '<span class="here">render.ts</span></nav>',
      ].join('<span class="sep">/</span>')
    )
  })

  it('writes the one step of a path as where the page is, without a link', () => {
    expect(trail({ path: ['docs'] })).toContain('</a><span class="sep">/</span><span class="here">docs</span></nav>')
  })

  it('keeps the slashes of the name of a revision in its address and encodes each segment', () => {
    expect(trail({ revision: 'feature/a b#1', trunk: false, path: ['docs', 'guide.md'] })).toContain(
      '<a href="/acme/widgets/tree/feature/a%20b%231/docs">docs</a>'
    )
  })

  it('escapes the name of a revision and encodes it in its address', () => {
    expect(trail({ revision: 'a<b>&"c', trunk: false })).toContain(
      `href="/acme/widgets/tree/a%3Cb%3E%26%22c" title="A revision that is not the trunk">${icon('branch')}a&lt;b&gt;&amp;&quot;c</a>`
    )
  })

  it('escapes the name of a directory on the way and encodes it in its address', () => {
    expect(trail({ path: ['a&b "<1>"?', 'x.md'] })).toContain(
      '<a href="/acme/widgets/tree/main/a%26b%20%22%3C1%3E%22%3F">a&amp;b &quot;&lt;1&gt;&quot;?</a>'
    )
  })

  it('escapes the name the path ends in', () => {
    expect(trail({ path: ['docs', 'a&b "<1>".md'] })).toContain('<span class="here">a&amp;b &quot;&lt;1&gt;&quot;.md</span>')
  })

  it('escapes the path of the repository in every address', () => {
    expect(trail({ base: '/acme/a&b', path: ['docs', 'guide.md'] })).toContain(
      `href="/acme/a&amp;b/tree/main" title="The trunk">${icon('trunk')}main</a><span class="sep">/</span><a href="/acme/a&amp;b/tree/main/docs">docs</a>`
    )
  })
})
