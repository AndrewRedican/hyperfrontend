import type { CommitDetail, DiffText } from '../git'
import type { CommitView } from './commit'
import { describe, expect, it } from '@hyperfrontend/testing'
import { icon } from '../icons'
import { commitView } from './commit'
import { diffView } from './diff'
import { authorOf, note, timeOf } from './parts'

// note: Midnight of 9 December 2026 in UTC, in seconds and in milliseconds.
const THEN = 1796774400
const NOW = THEN * 1000

const ID = 'c'.repeat(40)
const PARENT = `0123456789${'d'.repeat(30)}`
const MERGED = `9876543210${'e'.repeat(30)}`

// note: A commit of one parent, written and committed by one person three hours before the present.
const DETAIL: CommitDetail = {
  tree: 'f'.repeat(40),
  parents: [PARENT],
  author: { name: 'Ada Okafor', time: THEN - 10800 },
  committer: { name: 'Ada Okafor', time: THEN - 10800 },
  message: 'feat: draw the strip\n\nThe strip says where the content comes from.\n',
}

const DIFF: DiffText = { text: 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new\n', cut: false }

/**
 * Writes the page of a commit the conventions do not class, unless told otherwise.
 *
 * @param detail - What differs in the commit as its object states it.
 * @param over - What differs in the rest of the page.
 * @returns The body of the page as HTML.
 */
function page(detail: Partial<CommitDetail> = {}, over: Partial<CommitView> = {}): string {
  return commitView({ base: '/acme/widgets', id: ID, detail: { ...DETAIL, ...detail }, diff: DIFF, klass: null, now: NOW, ...over })
}

describe('commitView', () => {
  it('writes a commit of one line and no parent: its heading, who wrote it and when, its id, the way to its files, and its diff', () => {
    expect(page({ message: 'Add the pages', parents: [] }, { diff: { text: '', cut: false } })).toBe(
      [
        '<h2> Add the pages</h2>',
        `<ul class="facts"><li class="fact">${authorOf('Ada Okafor')}</li><li class="fact">${timeOf(THEN - 10800, NOW)}</li><li class="fact">${icon('commit')}<code class="id">${ID}</code></li><li class="fact"><a href="/acme/widgets/tree/${ID}">Files at this commit</a></li></ul>`,
        '',
        note('Nothing changed.'),
      ].join('\n')
    )
  })

  describe('the heading', () => {
    it('writes the first line of the message after the class of the commit', () => {
      expect(page({}, { klass: { type: 'feat', breaking: false } })).toContain(
        '<h2><span class="chip">feat</span> feat: draw the strip</h2>'
      )
    })

    it('says that a commit breaks those who depend on what it changes', () => {
      expect(page({}, { klass: { type: 'feat', breaking: true } })).toContain(
        '<h2><span class="chip">feat</span><span class="chip break">breaking</span> feat: draw the strip</h2>'
      )
    })

    it('says that a commit of more than one parent is a merge', () => {
      expect(page({ parents: [PARENT, MERGED] })).toContain('<h2><span class="chip">merge</span> feat: draw the strip</h2>')
    })

    it('writes the whole message of a commit of one line', () => {
      expect(page({ message: 'Add the pages' })).toContain('<h2> Add the pages</h2>')
    })

    it('escapes the first line of the message', () => {
      expect(page({ message: 'fix: <b>"quotes" & more</b>\n' })).toContain(
        '<h2> fix: &lt;b&gt;&quot;quotes&quot; &amp; more&lt;/b&gt;</h2>'
      )
    })
  })

  describe('the facts', () => {
    it('names who wrote the commit and when', () => {
      expect(page()).toContain(
        `<ul class="facts"><li class="fact">${authorOf('Ada Okafor')}</li><li class="fact">${timeOf(THEN - 10800, NOW)}</li><li class="fact">${icon('commit')}`
      )
    })

    it('says no time for a commit whose author line holds none', () => {
      expect(page({ author: { name: 'Ada Okafor', time: null } })).toContain(
        `<ul class="facts"><li class="fact">${authorOf('Ada Okafor')}</li><li class="fact">${icon('commit')}`
      )
    })

    it('names who committed it where that is someone else', () => {
      expect(page({ committer: { name: 'Grace Hopper', time: THEN } })).toContain(
        `</time></li><li class="fact">Committed by ${authorOf('Grace Hopper')}</li><li class="fact">${icon('commit')}`
      )
    })

    it('says nothing of who committed it where the author did', () => {
      expect(page()).not.toContain('Committed by')
    })

    it('escapes the name of the author', () => {
      expect(page({ author: { name: '<Ada> & "co"', time: null } })).toContain('<span>&lt;Ada&gt; &amp; &quot;co&quot;</span></span></li>')
    })

    it('escapes the name of the committer', () => {
      expect(page({ committer: { name: "Grace <O'Neil>", time: null } })).toContain('<span>Grace &lt;O&#39;Neil&gt;</span></span></li>')
    })

    it('writes the whole id of the commit', () => {
      expect(page()).toContain(`<li class="fact">${icon('commit')}<code class="id">${ID}</code></li>`)
    })

    it('links the parent of the commit by the start of its id', () => {
      expect(page()).toContain(
        `</code></li><li class="fact">Parent <a href="/acme/widgets/commit/${PARENT}"><code class="id">0123456789</code></a></li><li class="fact"><a href="/acme/widgets/tree/`
      )
    })

    it('links every parent of a merge, the first first', () => {
      expect(page({ parents: [PARENT, MERGED] })).toContain(
        `<li class="fact">Parent <a href="/acme/widgets/commit/${PARENT}"><code class="id">0123456789</code></a></li><li class="fact">Parent <a href="/acme/widgets/commit/${MERGED}"><code class="id">9876543210</code></a></li>`
      )
    })

    it('names no parent of a commit without one', () => {
      expect(page({ parents: [] })).not.toContain('Parent')
    })

    it('leads to the files as they were at the commit', () => {
      expect(page()).toContain(`<li class="fact"><a href="/acme/widgets/tree/${ID}">Files at this commit</a></li></ul>`)
    })

    it('escapes the path of the repository in the way to a parent', () => {
      expect(page({}, { base: '/acme/a&b' })).toContain(`Parent <a href="/acme/a&amp;b/commit/${PARENT}">`)
    })

    it('escapes the path of the repository in the way to the files', () => {
      expect(page({}, { base: '/acme/a&b' })).toContain(`<a href="/acme/a&amp;b/tree/${ID}">Files at this commit</a>`)
    })
  })

  describe('the rest of the message', () => {
    it('writes what follows the first line below the facts, without the empty lines around it', () => {
      expect(page()).toContain('</ul>\n<pre class="message">The strip says where the content comes from.</pre>\n')
    })

    it('keeps the lines between its paragraphs', () => {
      expect(page({ message: 'Add the pages\n\nOne paragraph.\n\nAnother, of\ntwo lines.\n' })).toContain(
        '<pre class="message">One paragraph.\n\nAnother, of\ntwo lines.</pre>'
      )
    })

    it('escapes what follows the first line', () => {
      expect(page({ message: 'Add the pages\n\n<script>alert("x") & more</script>\n' })).toContain(
        '<pre class="message">&lt;script&gt;alert(&quot;x&quot;) &amp; more&lt;/script&gt;</pre>'
      )
    })

    it.each([
      ['of one line', 'Add the pages'],
      ['of one line that ends', 'Add the pages\n'],
      ['whose other lines are empty', 'Add the pages\n\n  \n'],
    ])('writes nothing below the facts for a message %s', (_what, message) => {
      expect(page({ message })).not.toContain('class="message"')
    })
  })

  it('writes the diff of the commit last', () => {
    const view = page()
    expect(view.slice(view.indexOf('</pre>\n'))).toBe(`</pre>\n${diffView(DIFF)}`)
  })
})
