import type { CommitSummary, DiffText } from '../git'
import type { CompareView } from './compare'
import { describe, expect, it } from '@hyperfrontend/testing'
import { commitRows } from './commits'
import { compareView } from './compare'
import { diffView } from './diff'
import { note } from './parts'

// note: Midnight of 9 December 2026 in UTC, in seconds and in milliseconds.
const THEN = 1796774400
const NOW = THEN * 1000

const COMMIT: CommitSummary = { id: 'c'.repeat(40), author: 'Ada Okafor', time: THEN - 10800, subject: 'feat: draw the strip' }
const EARLIER: CommitSummary = { id: 'd'.repeat(40), author: 'Grace Hopper', time: THEN - 86400, subject: 'Add the pages' }

const DIFF: DiffText = { text: 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new\n', cut: false }

/**
 * Reads no class from a first line, as an instance that brings no convention does.
 *
 * @returns `null` for every line.
 */
function unclassed(): null {
  return null
}

/**
 * Writes a comparison of two tags a release apart, of one commit and its diff unless told otherwise.
 *
 * @param over - What differs.
 * @returns The body of the page as HTML.
 */
function page(over: Partial<CompareView> = {}): string {
  return compareView({
    base: '/acme/widgets',
    from: 'v0.2.0',
    to: 'v1.0.0',
    commits: [COMMIT],
    more: false,
    diff: DIFF,
    classOf: unclassed,
    now: NOW,
    ...over,
  })
}

describe('compareView', () => {
  it('writes a comparison: the two sides, what one has that the other has not as commits, and one diff of what changed', () => {
    expect(page()).toBe(
      [
        '<h2><code>v0.2.0</code> to <code>v1.0.0</code></h2>',
        '<h3 class="label">1 commit</h3>',
        commitRows({ base: '/acme/widgets', commits: [COMMIT], classOf: unclassed, now: NOW }),
        '',
        '<h3 class="label">What changed</h3>',
        diffView(DIFF),
      ].join('\n')
    )
  })

  it('escapes the names of the two sides', () => {
    expect(page({ from: 'v1<0', to: 'feature/"a"&b' })).toContain(
      '<h2><code>v1&lt;0</code> to <code>feature/&quot;a&quot;&amp;b</code></h2>'
    )
  })

  it.each([
    ['no commit', [], false, '0 commits'],
    ['one commit', [COMMIT], false, '1 commit'],
    ['two commits', [COMMIT, EARLIER], false, '2 commits'],
    ['more commits than are listed', [COMMIT, EARLIER], true, '2+ commits'],
  ])('counts %s', (_what, commits, more, said) => {
    expect(page({ commits, more })).toContain(`</h2>\n<h3 class="label">${said}</h3>\n`)
  })

  it('lists the commits as a list of commits does, newest first', () => {
    expect(page({ commits: [COMMIT, EARLIER] })).toContain(
      `commits</h3>\n${commitRows({ base: '/acme/widgets', commits: [COMMIT, EARLIER], classOf: unclassed, now: NOW })}\n`
    )
  })

  it('labels the commits whose first line has a class with it, and no other', () => {
    const classOf: CompareView['classOf'] = (subject) => (subject.startsWith('feat: ') ? { type: 'feat', breaking: false } : null)
    const opened = /<li class="row">(?:<span class="chip">feat<\/span>)?<a class="name"/g
    expect([...page({ commits: [COMMIT, EARLIER], classOf }).matchAll(opened)].map((row) => row[0])).toEqual([
      '<li class="row"><span class="chip">feat</span><a class="name"',
      '<li class="row"><a class="name"',
    ])
  })

  it('says that there are no commits to show where one side has none the other has not', () => {
    expect(page({ commits: [] })).toContain(`<h3 class="label">0 commits</h3>\n${note('No commits to show.')}\n`)
  })

  it('says below the commits that there are more than are listed', () => {
    expect(page({ more: true })).toContain(`</ul>\n${note('More commits than the 250 listed.')}\n<h3 class="label">What changed</h3>`)
  })

  it('says nothing of more commits where every one is listed', () => {
    expect(page()).not.toContain('More commits')
  })

  it('says that histories that share no commit have no diff', () => {
    expect(page({ diff: null })).toContain(
      `<h3 class="label">What changed</h3>\n${note('These histories share no commit, so there is no diff.')}`
    )
  })

  it('says that nothing changed between two sides whose diff is empty', () => {
    expect(page({ commits: [], diff: { text: '', cut: false } })).toContain(
      `<h3 class="label">What changed</h3>\n${note('Nothing changed.')}`
    )
  })

  it('escapes the path of the repository in the way to a commit', () => {
    expect(page({ base: '/acme/a&b' })).toContain(`<a class="name" href="/acme/a&amp;b/commit/${COMMIT.id}">`)
  })
})
