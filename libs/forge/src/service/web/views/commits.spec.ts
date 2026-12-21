import type { ForgeChangeClass } from '../conventions'
import type { CommitSummary } from '../git'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { commitRows, pagerView } from './commits'
import { authorOf, note, timeOf } from './parts'

// note: Midnight of 9 December 2026 in UTC, in seconds and in milliseconds.
const THEN = 1796774400
const NOW = THEN * 1000

const ID = '4f2a9c1e'.repeat(5)

// note: A commit authored three hours before the present.
const COMMIT: CommitSummary = { id: ID, author: 'Ada Okafor', time: THEN - 10800, subject: 'feat: draw the strip' }

/**
 * Writes some commits as rows, none of them of a class unless a reader of first lines is given.
 *
 * @param commits - The commits, newest first.
 * @param classOf - Reads the class of a first line.
 * @returns The list as HTML.
 */
function rows(commits: readonly CommitSummary[], classOf: (subject: string) => ForgeChangeClass | null = () => null): string {
  return commitRows({ base: '/acme/widgets', commits, classOf, now: NOW })
}

describe('commitRows', () => {
  it('says that there are no commits to show', () => {
    expect(rows([])).toBe(note('No commits to show.'))
  })

  it('writes a commit as a row: its first line as the way to it, who wrote it, when, and its id', () => {
    expect(rows([COMMIT])).toBe(
      `<ul class="rows"><li class="row"><a class="name" href="/acme/widgets/commit/${ID}"><span>feat: draw the strip</span></a><span class="meta">${authorOf('Ada Okafor')}${timeOf(THEN - 10800, NOW)}<code class="id wide">4f2a9c1e4f</code></span></li></ul>`
    )
  })

  it('writes a row for every commit, in the order given', () => {
    expect(
      from(
        rows([
          { ...COMMIT, subject: 'one' },
          { ...COMMIT, subject: 'two' },
          { ...COMMIT, subject: 'three' },
        ]).matchAll(/<a class="name" href="[^"]*"><span>([^<]*)<\/span><\/a>/g),
        (match) => match[1]
      )
    ).toEqual(['one', 'two', 'three'])
  })

  it('reads the class of a commit from its first line', () => {
    const classOf = jest.fn(() => null)
    rows([COMMIT], classOf)
    expect(classOf.mock.calls).toEqual([['feat: draw the strip']])
  })

  it('labels a commit with its class, and that it breaks, before its first line', () => {
    expect(rows([COMMIT], () => ({ type: 'feat', breaking: true }))).toContain(
      '<li class="row"><span class="chip">feat</span><span class="chip break">breaking</span><a class="name"'
    )
  })

  it('labels a commit of no class with nothing', () => {
    expect(rows([COMMIT])).not.toContain('class="chip')
  })

  it('escapes the first line of a commit', () => {
    expect(rows([{ ...COMMIT, subject: 'fix: <b>"quotes" & more</b>' }])).toContain(
      '<span>fix: &lt;b&gt;&quot;quotes&quot; &amp; more&lt;/b&gt;</span></a>'
    )
  })

  it('escapes the name of the author of a commit', () => {
    expect(rows([{ ...COMMIT, author: '<Ada> & "co"' }])).toContain('<span>&lt;Ada&gt; &amp; &quot;co&quot;</span></span><time')
  })

  it('writes the time of a commit no date holds as the seconds it states', () => {
    expect(rows([{ ...COMMIT, time: 9000000000000 }])).toContain('</span>9000000000000 s after the epoch<code class="id wide">')
  })

  it('escapes the path of the repository in the way to a commit', () => {
    expect(commitRows({ base: '/acme/a&b', commits: [COMMIT], classOf: () => null, now: NOW })).toContain(
      `<a class="name" href="/acme/a&amp;b/commit/${ID}">`
    )
  })
})

describe('pagerView', () => {
  it('writes nothing for a list of one page', () => {
    expect(pagerView(1, false, '')).toBe('')
  })

  it('links the older page alone from the first page', () => {
    expect(pagerView(1, true, '')).toBe('<nav class="pages"><a class="btn" href="?page=2">Older</a></nav>')
  })

  it('links the newer page and the older one from a page between', () => {
    expect(pagerView(2, true, '')).toBe(
      '<nav class="pages"><a class="btn" href="?page=1">Newer</a><a class="btn" href="?page=3">Older</a></nav>'
    )
  })

  it('links the newer page alone from the last page', () => {
    expect(pagerView(9, false, '')).toBe('<nav class="pages"><a class="btn" href="?page=8">Newer</a></nav>')
  })

  it('carries in every link what it is given besides the page, as it is given', () => {
    expect(pagerView(2, true, 'class=feat&amp;')).toBe(
      '<nav class="pages"><a class="btn" href="?class=feat&amp;page=1">Newer</a><a class="btn" href="?class=feat&amp;page=3">Older</a></nav>'
    )
  })
})
