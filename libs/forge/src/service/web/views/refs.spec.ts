import type { RefTip } from '../git'
import type { RefsView } from './refs'
import { describe, expect, it } from '@hyperfrontend/testing'
import { icon } from '../icons'
import { note, timeOf } from './parts'
import { refsView } from './refs'

// note: Midnight of 9 December 2026 in UTC, in seconds and in milliseconds.
const THEN = 1796774400
const NOW = THEN * 1000

// note: When the refs of these specs were made, three hours before the present, as a row writes it.
const MADE = timeOf(THEN - 10800, NOW)

/**
 * Builds a branch or a tag whose object was made three hours before the present.
 *
 * @param name - What the ref is called below `refs/heads/` or `refs/tags/`.
 * @param over - What differs.
 * @returns The ref as a page of refs is given it.
 */
function tip(name: string, over: Partial<RefTip> = {}): RefTip {
  return { name, id: `0123456789${'c'.repeat(30)}`, type: 'commit', commit: true, created: THEN - 10800, ...over }
}

/**
 * Lists the refs of a repository whose trunk is `main`, unless told otherwise.
 *
 * @param kind - Whether the refs are branches or tags.
 * @param refs - The refs, in the order of the page.
 * @param over - What differs.
 * @returns The list as HTML.
 */
function listed(kind: 'branches' | 'tags', refs: readonly RefTip[], over: Partial<RefsView> = {}): string {
  return refsView({ base: '/acme/widgets', kind, refs, more: false, trunk: 'main', now: NOW, ...over })
}

describe('refsView', () => {
  describe('the branches', () => {
    it('says that a repository has no branch yet', () => {
      expect(listed('branches', [])).toBe(note('No branch yet.'))
    })

    it('writes the trunk as a row: its name as the way to its files, that it is the trunk, when it last moved, and its id', () => {
      expect(listed('branches', [tip('main')])).toBe(
        `<ul class="rows"><li class="row"><a class="name" href="/acme/widgets/tree/main">${icon('trunk')}<span>main</span></a><span class="chip">trunk</span><span class="meta">${MADE}<code class="id wide">0123456789</code></span></li></ul>`
      )
    })

    it('writes any other branch with the way to its comparison with the trunk', () => {
      expect(listed('branches', [tip('topic')])).toBe(
        `<ul class="rows"><li class="row"><a class="name" href="/acme/widgets/tree/topic">${icon('branch')}<span>topic</span></a><span class="meta">${MADE}<a class="wide" href="/acme/widgets/compare/main...topic">Compare with the trunk</a><code class="id wide">0123456789</code></span></li></ul>`
      )
    })

    it('marks the trunk alone among the branches', () => {
      expect(listed('branches', [tip('main'), tip('topic'), tip('mainline')]).split('<span class="chip">trunk</span>')).toHaveLength(2)
    })

    it('keeps the slashes of the name of a branch in its comparison', () => {
      expect(listed('branches', [tip('feature/pages')])).toContain('<a class="wide" href="/acme/widgets/compare/main...feature/pages">')
    })

    it('encodes each segment of the name of a branch in its comparison', () => {
      expect(listed('branches', [tip('feature/a#b c%d')])).toContain(
        '<a class="wide" href="/acme/widgets/compare/main...feature/a%23b%20c%25d">'
      )
    })

    it('keeps the slashes of the name of the trunk in a comparison and encodes each segment', () => {
      expect(listed('branches', [tip('topic')], { trunk: 'release/1 x' })).toContain(
        '<a class="wide" href="/acme/widgets/compare/release/1%20x...topic">Compare with the trunk</a>'
      )
    })

    it('keeps the slashes of the name of a branch in the way to its files and encodes each segment', () => {
      expect(listed('branches', [tip('feature/a#b c')])).toContain(
        `<a class="name" href="/acme/widgets/tree/feature/a%23b%20c">${icon('branch')}<span>feature/a#b c</span></a>`
      )
    })

    it('escapes the name of a branch where it is read', () => {
      expect(listed('branches', [tip(`it's<b>&"co"`)])).toContain(`${icon('branch')}<span>it&#39;s&lt;b&gt;&amp;&quot;co&quot;</span></a>`)
    })

    it('escapes what encoding leaves of the name of a branch in the way to its files', () => {
      expect(listed('branches', [tip(`it's<b>&"co"`)])).toContain('<a class="name" href="/acme/widgets/tree/it&#39;s%3Cb%3E%26%22co%22">')
    })

    it('escapes what encoding leaves of the name of a branch in its comparison', () => {
      expect(listed('branches', [tip(`it's<b>&"co"`)])).toContain(
        '<a class="wide" href="/acme/widgets/compare/main...it&#39;s%3Cb%3E%26%22co%22">'
      )
    })

    it('writes the start of the id a branch names', () => {
      expect(listed('branches', [tip('main', { id: `abcdef0123${'4'.repeat(30)}` })])).toContain(
        '<code class="id wide">abcdef0123</code></span></li>'
      )
    })

    it('writes no time for a branch whose object has no date', () => {
      expect(listed('branches', [tip('main', { created: 0 })])).toContain(
        '<span class="chip">trunk</span><span class="meta"><code class="id wide">'
      )
    })

    it('says after the branches that there are more than are shown', () => {
      expect(listed('branches', [tip('main')], { more: true })).toContain(`</li></ul>${note('More than the 1,000 shown.')}`)
    })

    it('says nothing of more branches where every one is shown', () => {
      expect(listed('branches', [tip('main')])).not.toContain('More than')
    })

    it('escapes the path of the repository in the way to the files of a branch', () => {
      expect(listed('branches', [tip('topic')], { base: '/acme/a&b' })).toContain('<a class="name" href="/acme/a&amp;b/tree/topic">')
    })

    it('escapes the path of the repository in a comparison', () => {
      expect(listed('branches', [tip('topic')], { base: '/acme/a&b' })).toContain(
        '<a class="wide" href="/acme/a&amp;b/compare/main...topic">'
      )
    })
  })

  describe('the tags', () => {
    it('says that a repository has no tag yet', () => {
      expect(listed('tags', [])).toBe(note('No tag yet.'))
    })

    it('writes each tag as a row that leads to what changed since the tag below it, and the last one to no comparison', () => {
      expect(listed('tags', [tip('v2.0.0', { type: 'tag' }), tip('v1.0.0')])).toBe(
        [
          `<ul class="rows"><li class="row"><a class="name" href="/acme/widgets/tree/v2.0.0">${icon('tag')}<span>v2.0.0</span></a><span class="meta">${MADE}<a class="wide" href="/acme/widgets/compare/v1.0.0...v2.0.0">Changes since v1.0.0</a><code class="id wide">0123456789</code></span></li>`,
          `<li class="row"><a class="name" href="/acme/widgets/tree/v1.0.0">${icon('tag')}<span>v1.0.0</span></a><span class="meta">${MADE}<code class="id wide">0123456789</code></span></li></ul>`,
        ].join('')
      )
    })

    it('never marks a tag as the trunk, whatever it is called', () => {
      expect(listed('tags', [tip('main')])).toContain(`${icon('tag')}<span>main</span></a><span class="meta">`)
    })

    it('keeps the slashes of the names of two tags in their comparison and encodes each segment', () => {
      expect(listed('tags', [tip('release/2 b'), tip('release/1#a')])).toContain(
        '<a class="wide" href="/acme/widgets/compare/release/1%23a...release/2%20b">Changes since release/1#a</a>'
      )
    })

    it('escapes the name of the tag below where a row reads it', () => {
      expect(listed('tags', [tip('v2'), tip('a<b>&"c"')])).toContain('">Changes since a&lt;b&gt;&amp;&quot;c&quot;</a>')
    })

    it('writes no time for a tag whose object has no date', () => {
      expect(listed('tags', [tip('data', { type: 'blob', commit: false, created: 0 })])).toContain(
        '<span>data</span></a><span class="meta"><code class="id wide">'
      )
    })

    it('offers no changes since anything for a tag that names no commit', () => {
      expect(listed('tags', [tip('data', { type: 'tag', commit: false }), tip('v1')])).not.toContain('Changes since')
    })

    it('compares a tag with the next one below that names a commit, past a tag that names none', () => {
      expect(listed('tags', [tip('v2'), tip('data', { type: 'blob', commit: false }), tip('v1')])).toContain('">Changes since v1</a>')
    })

    it('offers no changes since a tag that names no commit, where none below names one', () => {
      expect(listed('tags', [tip('v2'), tip('data', { type: 'tree', commit: false })])).not.toContain('Changes since')
    })

    it('says after the tags that there are more than are shown', () => {
      expect(listed('tags', [tip('v1.0.0')], { more: true })).toContain(`</li></ul>${note('More than the 1,000 shown.')}`)
    })
  })
})
