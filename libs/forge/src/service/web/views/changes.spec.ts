import type { Changeset, TouchedFile } from '../changes'
import type { ForgeChangeClass } from '../conventions'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { changeRows, chipsOf, MOST_TOUCHED_SHOWN } from './changes'
import { authorOf, heatMark, note, timeOf } from './parts'

// note: Midnight of 9 December 2026 in UTC, in seconds and in milliseconds.
const THEN = 1796774400
const NOW = THEN * 1000

const ID = '0123456789abcdef0123456789abcdef01234567'

// note: What a row says of a changeset whose files the page did not read.
const ELSEWHERE = note(
  `The files of this change are on <a href="/acme/widgets/commit/${ID}">its own page</a>: a page of changes reads only so many.`
)

/**
 * Builds a file a changeset touched.
 *
 * @param path - Its path.
 * @param added - The lines added, or `null` for a binary file.
 * @param removed - The lines removed, or `null` for a binary file.
 * @returns The file.
 */
function touched(path: string, added: number | null, removed: number | null): TouchedFile {
  return { path, added, removed }
}

/**
 * Builds a changeset of one parent, authored three hours before the present.
 *
 * @param files - What it touched, or `null` for a changeset whose files were not read.
 * @param over - What differs.
 * @returns One step of a branch, as a page of changes is given it.
 */
function changeset(files: readonly TouchedFile[] | null, over: Partial<Changeset> = {}): Changeset {
  return { id: ID, parents: ['f'.repeat(40)], author: 'Ada Okafor', time: THEN - 10800, subject: 'feat: draw the strip', files, ...over }
}

/**
 * Builds a changeset that touched some files, each numbered from 0 and the one numbered highest changed the most.
 *
 * @param count - How many files it touched.
 * @returns One step of a branch, the lines changed in each file as many as its number.
 */
function touching(count: number): Changeset {
  return changeset(from({ length: count }, (_, index) => touched(`file-${index}.ts`, index, 0)))
}

/**
 * Writes some changesets as rows, none of them of a class.
 *
 * @param sets - The changesets.
 * @param classOf - Reads the class of a first line.
 * @returns The list as HTML.
 */
function rows(sets: readonly Changeset[], classOf: (subject: string) => ForgeChangeClass | null = () => null): string {
  return changeRows({ base: '/acme/widgets', sets, classOf, now: NOW })
}

/**
 * Reads the files the rows list, in the order they are written.
 *
 * @param html - The rows.
 * @returns Where each file lies, as its link reads.
 */
function pathsIn(html: string): string[] {
  return from(html.matchAll(/<li>.*?<a href="[^"]*">([^<]*)<\/a><span class="counts">/g), (match) => match[1] as string)
}

describe('chipsOf', () => {
  it('labels a feature that breaks with its class and that it breaks', () => {
    expect(chipsOf({ type: 'feat', breaking: true }, false)).toBe('<span class="chip">feat</span><span class="chip break">breaking</span>')
  })

  it('labels a change that breaks nothing with its class alone', () => {
    expect(chipsOf({ type: 'fix', breaking: false }, false)).toBe('<span class="chip">fix</span>')
  })

  it('labels a merge of no class as a merge', () => {
    expect(chipsOf(null, true)).toBe('<span class="chip">merge</span>')
  })

  it('labels a merge with its class, that it breaks and that it is a merge, in that order', () => {
    expect(chipsOf({ type: 'feat', breaking: true }, true)).toBe(
      '<span class="chip">feat</span><span class="chip break">breaking</span><span class="chip">merge</span>'
    )
  })

  it('writes nothing for a single commit of no class', () => {
    expect(chipsOf(null, false)).toBe('')
  })
})

describe('changeRows', () => {
  it('says that there are no changes to show', () => {
    expect(rows([])).toBe(note('No changes to show.'))
  })

  it('writes a changeset as a row that opens: its first line, who made it and when, how much it touched, and the way to its commit', () => {
    expect(rows([changeset([touched('src/strip.ts', 13, 5)])])).toBe(
      [
        '<ul class="rows"><li class="row"><details class="change"><summary><span class="subject">feat: draw the strip</span>',
        `<span class="meta">${authorOf('Ada Okafor')}${timeOf(THEN - 10800, NOW)}<span class="wide">1 file <span class="plus">+13</span> <span class="minus">−5</span></span><a href="/acme/widgets/commit/${ID}"><code class="id">0123456789</code></a></span></summary>`,
        `<ul class="touched"><li>${heatMark(2)}<a href="/acme/widgets/blob/${ID}/src/strip.ts">src/strip.ts</a><span class="counts"><span class="plus">+13</span> <span class="minus">−5</span></span></li></ul></details></li></ul>`,
      ].join('')
    )
  })

  it('writes a row for every changeset, in the order given', () => {
    expect(
      from(
        rows([changeset([], { subject: 'one' }), changeset(null, { subject: 'two' }), changeset([], { subject: 'three' })]).matchAll(
          /<span class="subject">([^<]*)<\/span>/g
        ),
        (match) => match[1]
      )
    ).toEqual(['one', 'two', 'three'])
  })

  it('escapes the first line of a changeset', () => {
    expect(rows([changeset([], { subject: 'fix: <b>"quotes" & more</b>' })])).toContain(
      '<span class="subject">fix: &lt;b&gt;&quot;quotes&quot; &amp; more&lt;/b&gt;</span>'
    )
  })

  it('escapes the name of who made a changeset', () => {
    expect(rows([changeset([], { author: '<Ada> & "co"' })])).toContain('<span>&lt;Ada&gt; &amp; &quot;co&quot;</span></span><time')
  })

  it('escapes the path of the repository in the way to a commit', () => {
    expect(changeRows({ base: '/acme/a&b', sets: [changeset([touched('a.ts', 1, 0)])], classOf: () => null, now: NOW })).toContain(
      `<a href="/acme/a&amp;b/commit/${ID}"><code class="id">`
    )
  })

  it('escapes the path of the repository in the way to a file', () => {
    expect(changeRows({ base: '/acme/a&b', sets: [changeset([touched('a.ts', 1, 0)])], classOf: () => null, now: NOW })).toContain(
      `<a href="/acme/a&amp;b/blob/${ID}/a.ts">a.ts</a>`
    )
  })

  it('reads the class of a changeset from its first line', () => {
    const classOf = jest.fn(() => null)
    rows([changeset([])], classOf)
    expect(classOf.mock.calls).toEqual([['feat: draw the strip']])
  })

  it('labels a changeset with its class before its first line', () => {
    expect(rows([changeset([])], () => ({ type: 'feat', breaking: true }))).toContain(
      '<summary><span class="chip">feat</span><span class="chip break">breaking</span><span class="subject">'
    )
  })

  it('labels a changeset of more than one parent as a merge', () => {
    expect(rows([changeset([], { parents: ['a'.repeat(40), 'b'.repeat(40)] })])).toContain(
      '<summary><span class="chip">merge</span><span class="subject">'
    )
  })

  it('labels a changeset without a parent as no merge', () => {
    expect(rows([changeset([], { parents: [] })])).toContain('<summary><span class="subject">')
  })

  describe('how much a changeset touched', () => {
    it('counts the files and adds up the lines of all of them, a binary file adding none', () => {
      expect(rows([changeset([touched('a.ts', 10, 2), touched('b.ts', 5, 1), touched('logo.png', null, null)])])).toContain(
        '<span class="wide">3 files <span class="plus">+15</span> <span class="minus">−3</span></span>'
      )
    })

    it('says of a changeset that touched nothing that it touched no files', () => {
      expect(rows([changeset([])])).toContain(
        '<span class="wide">0 files <span class="plus">+0</span> <span class="minus">−0</span></span>'
      )
    })

    it('counts every file of a changeset of more files than it lists', () => {
      expect(rows([touching(MOST_TOUCHED_SHOWN + 5)])).toContain(`<span class="wide">${MOST_TOUCHED_SHOWN + 5} files <span class="plus">+`)
    })
  })

  describe('the files of a changeset', () => {
    it('writes a binary file without counts', () => {
      expect(rows([changeset([touched('logo.png', null, null)])])).toContain(
        `<li>${heatMark(2)}<a href="/acme/widgets/blob/${ID}/logo.png">logo.png</a><span class="counts">binary</span></li>`
      )
    })

    it.each([
      ['no line', 0, 1],
      ['8 lines', 8, 1],
      ['9 lines', 9, 2],
      ['64 lines', 64, 2],
      ['65 lines', 65, 3],
    ] as const)('marks a file of which %s changed by that much', (_what, lines, heat) => {
      expect(rows([changeset([touched('a.ts', lines, 0)])])).toContain(`<ul class="touched"><li>${heatMark(heat)}<a href=`)
    })

    it('weighs the lines removed with the lines added', () => {
      expect(rows([changeset([touched('a.ts', 40, 25)])])).toContain(`<ul class="touched"><li>${heatMark(3)}<a href=`)
    })

    it('links a file to its page at the commit, every segment of its path encoded, and escapes its path', () => {
      expect(rows([changeset([touched('docs/a&b "<1>" #1.md', 1, 0)])])).toContain(
        `<a href="/acme/widgets/blob/${ID}/docs/a%26b%20%22%3C1%3E%22%20%231.md">docs/a&amp;b &quot;&lt;1&gt;&quot; #1.md</a>`
      )
    })

    it('lists the files by how many lines of each changed, the most first', () => {
      expect(pathsIn(rows([changeset([touched('small.ts', 1, 1), touched('large.ts', 80, 40), touched('middle.ts', 10, 10)])]))).toEqual([
        'large.ts',
        'middle.ts',
        'small.ts',
      ])
    })

    it('lists a binary file between a change of 8 lines and one of 10', () => {
      expect(pathsIn(rows([changeset([touched('eight.ts', 8, 0), touched('logo.png', null, null), touched('ten.ts', 5, 5)])]))).toEqual([
        'ten.ts',
        'logo.png',
        'eight.ts',
      ])
    })

    it('lists files of which as many lines changed in the order of their paths', () => {
      const tied = [touched('src/b.ts', 3, 0), touched('docs/z.md', 0, 3), touched('src/a.ts', 2, 1), touched('most.ts', 6, 3)]
      expect(pathsIn(rows([changeset(tied)]))).toEqual(['most.ts', 'docs/z.md', 'src/a.ts', 'src/b.ts'])
    })

    it('lists every file of a changeset of as many files as the most a page lists of one', () => {
      expect(pathsIn(rows([touching(MOST_TOUCHED_SHOWN)]))).toHaveLength(MOST_TOUCHED_SHOWN)
    })

    it('says nothing of more files of a changeset of as many as it lists', () => {
      expect(rows([touching(MOST_TOUCHED_SHOWN)])).not.toContain('more files')
    })

    it('lists of a changeset of more files the ones of which the most lines changed, as many as it lists of one', () => {
      expect(pathsIn(rows([touching(MOST_TOUCHED_SHOWN + 5)]))).toEqual(
        from({ length: MOST_TOUCHED_SHOWN }, (_, index) => `file-${MOST_TOUCHED_SHOWN + 4 - index}.ts`)
      )
    })

    it("says how many more files of such a changeset are on the commit's page", () => {
      expect(rows([touching(MOST_TOUCHED_SHOWN + 5)])).toContain(`</li></ul>${note("5 more files are on the commit's page.")}</details>`)
    })
  })

  describe('a changeset whose files were not read', () => {
    it('says that its files are on its own page, and links it, in place of a list of them', () => {
      expect(rows([changeset(null)])).toBe(
        [
          '<ul class="rows"><li class="row"><details class="change"><summary><span class="subject">feat: draw the strip</span>',
          `<span class="meta">${authorOf('Ada Okafor')}${timeOf(THEN - 10800, NOW)}<a href="/acme/widgets/commit/${ID}"><code class="id">0123456789</code></a></span></summary>`,
          `${ELSEWHERE}</details></li></ul>`,
        ].join('')
      )
    })

    it('says nothing of how much it touched, which was not read', () => {
      expect(rows([changeset(null)])).not.toContain('class="wide"')
    })

    it('is labelled with its class and as a merge as any other', () => {
      expect(rows([changeset(null, { parents: ['a'.repeat(40), 'b'.repeat(40)] })], () => ({ type: 'fix', breaking: false }))).toContain(
        '<summary><span class="chip">fix</span><span class="chip">merge</span><span class="subject">'
      )
    })

    it('escapes the path of the repository in the way to its own page', () => {
      expect(changeRows({ base: '/acme/a&b', sets: [changeset(null)], classOf: () => null, now: NOW })).toContain(
        `The files of this change are on <a href="/acme/a&amp;b/commit/${ID}">its own page</a>`
      )
    })

    it('stands beside a changeset whose files were read, which lists them', () => {
      expect(rows([changeset([touched('a.ts', 1, 0)]), changeset(null)])).toContain(
        '</span></li></ul></details></li><li class="row"><details class="change"><summary><span class="subject">feat: draw the strip</span>'
      )
    })
  })
})
