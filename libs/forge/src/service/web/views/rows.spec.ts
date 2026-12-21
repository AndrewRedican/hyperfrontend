import type { Changeset } from '../changes'
import type { TreeEntry } from '../git'
import type { RowsView } from './rows'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { describe, expect, it } from '@hyperfrontend/testing'
import { touchesOf } from '../changes'
import { icon } from '../icons'
import { ROLE_LABELS } from '../roles'
import { heatMark, note, timeOf } from './parts'
import { rowsView } from './rows'

// note: Midnight of 9 December 2026 in UTC, in seconds and in milliseconds.
const THEN = 1796774400
const NOW = THEN * 1000

const COMMIT = 'c'.repeat(40)

/**
 * Builds the entry of a file.
 *
 * @param name - Its name.
 * @param size - Its size in bytes.
 * @param mode - Its mode, a plain file's unless told otherwise.
 * @returns The entry.
 */
function file(name: string, size = 120, mode = '100644'): TreeEntry {
  return { mode, type: 'blob', id: 'b'.repeat(40), size, name }
}

/**
 * Builds the entry of a directory.
 *
 * @param name - Its name.
 * @returns The entry.
 */
function directory(name: string): TreeEntry {
  return { mode: '040000', type: 'tree', id: 'd'.repeat(40), size: null, name }
}

/**
 * Builds a changeset that touched some files, ten lines added to each.
 *
 * @param subject - Its first line.
 * @param time - When it was authored, in seconds.
 * @param touched - Where each file it touched lies.
 * @returns One step of a branch, as a listing is given it.
 */
function changeset(subject: string, time: number, ...touched: string[]): Changeset {
  const files = touched.map((path) => ({ path, added: 10, removed: 0 }))
  return { id: 'e'.repeat(40), parents: [], author: 'Ada Okafor', time, subject, files }
}

/**
 * Lists what a directory holds, to inspect the root of a branch unless told otherwise.
 *
 * @param entries - What the directory holds.
 * @param over - What differs.
 * @returns The lists as HTML.
 */
function rows(entries: readonly TreeEntry[], over: Partial<RowsView> = {}): string {
  return rowsView({
    base: '/acme/widgets',
    revision: 'main',
    commit: COMMIT,
    path: [],
    entries,
    stance: 'inspect',
    touches: createMap(),
    sets: [],
    now: NOW,
    current: null,
    whole: true,
    ...over,
  })
}

/**
 * Reads what the rows of some lists are called, in the order they are written.
 *
 * @param html - The lists.
 * @returns What each row reads as the name of its entry.
 */
function namesIn(html: string): string[] {
  return from(html.matchAll(/<span>([^<]*)<\/span><\/(?:a|span)>/g), (match) => match[1] as string)
}

// note: A root with an entry of every role a reader is shown at once and of every role kept behind a disclosure.
const ROOT = [
  file('package-lock.json'),
  file('Makefile'),
  file('package.json'),
  file('LICENSE'),
  file('parse.spec.ts'),
  file('parse.ts'),
  file('index.ts'),
  file('alpha.ts'),
  directory('src'),
  file('CHANGELOG.md'),
  file('notes.md'),
  file('README.md'),
]

// note: Three changesets, newest first: the latest touched a file under src and the README, the one before it the licence.
const SETS = [
  changeset('feat: draw the strip', THEN - 3600, 'src/strip.ts', 'README.md'),
  changeset('docs: say who may copy it', THEN - 86400, 'LICENSE', 'README.md'),
  changeset('chore: start', THEN - 172800, 'alpha.ts'),
]

// note: What a listing is given of those changesets, and the same for a reader who follows what is happening.
const READ = { touches: touchesOf(SETS), sets: SETS }
const TRACED = { ...READ, stance: 'trace' } as const

describe('rowsView', () => {
  it('says that a directory without an entry is empty', () => {
    expect(rows([])).toBe(note('This directory is empty.'))
  })

  describe('a row', () => {
    it('links a file to its page and carries the address of its preview, pinned to the commit', () => {
      expect(rows([file('index.ts')], { path: ['src'] })).toBe(
        `<ul class="rows"><li class="row file" data-peek="/acme/widgets/peek/${COMMIT}/src/index.ts"><a class="name" href="/acme/widgets/blob/main/src/index.ts">${icon('source')}<span>index.ts</span></a><span class="meta">120 B</span></li></ul>`
      )
    })

    it('links a directory to its page and carries the address its entries unfold from, with the revision and the stance', () => {
      expect(rows([directory('lib')], { path: ['src'], revision: 'feature/a b' })).toBe(
        `<ul class="rows"><li class="row dir" data-fold="/acme/widgets/fold/${COMMIT}/src/lib?at=feature%2Fa%20b&amp;as=inspect"><a class="name" href="/acme/widgets/tree/feature/a%20b/src/lib">${icon('directory')}<span>lib</span></a></li></ul>`
      )
    })

    it('writes a symbolic link as a row of its own class', () => {
      expect(rows([file('latest', 9, '120000')])).toContain(`<li class="row link" data-peek="/acme/widgets/peek/${COMMIT}/latest">`)
    })

    it('writes a submodule as a row without a link, with the commit it stands at', () => {
      expect(rows([{ mode: '160000', type: 'commit', id: '0123456789abcdef0123456789abcdef01234567', size: null, name: 'vendor' }])).toBe(
        `<ul class="rows"><li class="row submodule"><span class="name">${icon('module')}<span>vendor</span></span><span class="say">Another repository, at <code class="id">0123456789</code></span></li></ul>`
      )
    })

    it('escapes the name of a file and encodes it in both of its addresses', () => {
      expect(rows([file('a&b "#1"<c>.txt')])).toContain(
        `data-peek="/acme/widgets/peek/${COMMIT}/a%26b%20%22%231%22%3Cc%3E.txt"><a class="name" href="/acme/widgets/blob/main/a%26b%20%22%231%22%3Cc%3E.txt">${icon('prose')}<span>a&amp;b &quot;#1&quot;&lt;c&gt;.txt</span></a>`
      )
    })

    it('escapes the name of a directory and encodes it in both of its addresses', () => {
      expect(rows([directory('a&b "#1"<c>')])).toContain(
        `data-fold="/acme/widgets/fold/${COMMIT}/a%26b%20%22%231%22%3Cc%3E?at=main&amp;as=inspect"><a class="name" href="/acme/widgets/tree/main/a%26b%20%22%231%22%3Cc%3E">${icon('directory')}<span>a&amp;b &quot;#1&quot;&lt;c&gt;</span></a>`
      )
    })

    it('escapes the name of a submodule', () => {
      expect(rows([{ mode: '160000', type: 'commit', id: 'a'.repeat(40), size: null, name: 'a&b "<c>"' }])).toContain(
        `${icon('module')}<span>a&amp;b &quot;&lt;c&gt;&quot;</span></span>`
      )
    })

    it('encodes the directories above an entry in both of its addresses', () => {
      expect(rows([file('a.ts')], { path: ['d<1> &', 'e#2'] })).toContain(
        `data-peek="/acme/widgets/peek/${COMMIT}/d%3C1%3E%20%26/e%232/a.ts"><a class="name" href="/acme/widgets/blob/main/d%3C1%3E%20%26/e%232/a.ts">`
      )
    })

    it('encodes the revision in the address a directory unfolds from, and escapes what encoding leaves of it', () => {
      expect(rows([directory('src')], { revision: "it's&co" })).toContain(
        `data-fold="/acme/widgets/fold/${COMMIT}/src?at=it&#39;s%26co&amp;as=inspect"><a class="name" href="/acme/widgets/tree/it&#39;s%26co/src">`
      )
    })

    it('escapes the path of the repository in every address of a file, once', () => {
      expect(rows([file('a.ts')], { base: '/acme/a&b' })).toContain(
        `data-peek="/acme/a&amp;b/peek/${COMMIT}/a.ts"><a class="name" href="/acme/a&amp;b/blob/main/a.ts">`
      )
    })

    it('escapes the path of the repository in every address of a directory, once', () => {
      expect(rows([directory('src')], { base: '/acme/a&b' })).toContain(
        `data-fold="/acme/a&amp;b/fold/${COMMIT}/src?at=main&amp;as=inspect"><a class="name" href="/acme/a&amp;b/tree/main/src">`
      )
    })

    it('marks the row of the file that is being read beside the listing', () => {
      expect(rows([file('a.ts'), file('b.ts')], { current: 'b.ts' })).toContain('href="/acme/widgets/blob/main/b.ts" aria-current="page">')
    })

    it('marks no other row than that of the file being read', () => {
      expect(rows([file('a.ts'), file('b.ts')], { current: 'b.ts' }).split('aria-current')).toHaveLength(2)
    })

    it('marks a file the latest changeset touched by how much of it changed', () => {
      expect(rows([file('README.md')], READ)).toContain(`<span>README.md</span></a>${heatMark(2)}<span class="meta">`)
    })

    it('marks a directory that holds what the latest changeset touched with a hollow mark', () => {
      expect(rows([directory('src')], READ)).toContain(`<span>src</span></a>${heatMark('in')}</li>`)
    })

    it('leaves a file that only an earlier changeset touched unmarked', () => {
      expect(rows([file('LICENSE')], READ)).not.toContain('class="heat')
    })
  })

  describe('to inspect', () => {
    it('lists the directories first and then the files, each by name without regard to case', () => {
      expect(namesIn(rows([file('b.ts'), file('a.ts'), file('A.ts'), directory('src'), file('C.ts'), directory('Docs')]))).toEqual([
        'Docs',
        'src',
        'A.ts',
        'a.ts',
        'b.ts',
        'C.ts',
      ])
    })

    it.each([
      ['the small letter first', [file('a.ts'), file('A.ts'), directory('b'), directory('B')]],
      ['the capital first', [directory('B'), directory('b'), file('A.ts'), file('a.ts')]],
    ])('lists of two names that differ only by case the one with the capital first, given %s', (_what, entries) => {
      expect(namesIn(rows(entries))).toEqual(['B', 'b', 'A.ts', 'a.ts'])
    })

    it('lists both entries of a malformed tree that holds one name twice', () => {
      expect(namesIn(rows([file('a.ts'), file('b.ts'), file('a.ts')]))).toEqual(['a.ts', 'a.ts', 'b.ts'])
    })

    it('says how large each file is', () => {
      expect(rows([file('big.bin', 2560000)])).toContain('<span class="meta">2.6 MB</span></li>')
    })

    it('says no size of a directory', () => {
      expect(rows([directory('src')])).not.toContain('class="meta"')
    })

    it('says nothing of what a file is for', () => {
      expect(rows([file('README.md')])).not.toContain('class="say"')
    })

    it('writes one list, whether the listing is a page of its own or a fragment', () => {
      expect(rows(ROOT, { whole: false })).toBe(rows(ROOT, { whole: true }))
    })
  })

  describe('to read', () => {
    it('groups the entries by what they are for, what explains first, each group under its label', () => {
      expect(from(rows(ROOT, { stance: 'read' }).matchAll(/<h3 class="label">([^<]*)<\/h3>/g), (match) => match[1])).toEqual([
        ROLE_LABELS.prose,
        ROLE_LABELS.source,
        ROLE_LABELS.test,
        ROLE_LABELS.legal,
      ])
    })

    it('orders a group by directories first, then by how much each file helps, then by name', () => {
      expect(namesIn(rows(ROOT, { stance: 'read' }))).toEqual([
        'README.md',
        'notes.md',
        'CHANGELOG.md',
        'src',
        'index.ts',
        'alpha.ts',
        'parse.ts',
        'parse.spec.ts',
        'LICENSE',
        'Makefile',
        'package.json',
        'package-lock.json',
      ])
    })

    it('keeps the machinery behind one disclosure that says how many entries it holds and of what kinds', () => {
      expect(rows(ROOT, { stance: 'read' })).toContain(
        `</ul><details class="more"><summary>3 more: automation, settings, generated</summary><ul class="rows"><li class="row file" data-peek="/acme/widgets/peek/${COMMIT}/Makefile">`
      )
    })

    it('names only the kinds of machinery the directory holds', () => {
      expect(rows([file('README.md'), file('package.json')], { stance: 'read' })).toContain('<summary>1 more: settings</summary>')
    })

    it('writes no disclosure for a directory without machinery', () => {
      expect(rows([file('README.md'), file('index.ts')], { stance: 'read' })).not.toContain('<details')
    })

    it('writes only the disclosure for a directory of nothing but machinery', () => {
      expect(rows([file('package.json')], { stance: 'read' }).replace(/<li.*?<\/li>/g, '')).toBe(
        '<details class="more"><summary>1 more: settings</summary><ul class="rows"></ul></details>'
      )
    })

    it.each([
      ['README.md', 'Start here'],
      ['CHANGELOG.md', 'What changed, by version'],
      ['LICENSE', 'Licence'],
    ])('says what %s is for on its row', (name, purpose) => {
      expect(rows([file(name)], { stance: 'read' })).toContain(`<span>${name}</span></a><span class="say">${purpose}</span></li>`)
    })

    it('says nothing on the row of a file whose name is no known one', () => {
      expect(rows([file('index.ts')], { stance: 'read' })).not.toContain('class="say"')
    })

    it('says nothing on the row of a directory, whatever it is called', () => {
      expect(rows([directory('README')], { stance: 'read' })).not.toContain('class="say"')
    })

    it('says no size and no time on a row', () => {
      expect(rows(ROOT, { ...READ, stance: 'read' })).not.toContain('class="meta"')
    })

    it('writes a fragment as one list, without a label or a disclosure', () => {
      expect(rows(ROOT, { stance: 'read', whole: false }).replace(/<li.*?<\/li>/g, '')).toBe('<ul class="rows"></ul>')
    })

    it('keeps the order of the page in a fragment, the machinery last', () => {
      expect(namesIn(rows(ROOT, { stance: 'read', whole: false }))).toEqual(namesIn(rows(ROOT, { stance: 'read' })))
    })

    it('carries the stance in the address a directory unfolds from', () => {
      expect(rows([directory('src')], { stance: 'read' })).toContain(`data-fold="/acme/widgets/fold/${COMMIT}/src?at=main&amp;as=read"`)
    })
  })

  describe('to trace', () => {
    it('lists what changed most lately first, then what the changesets read left alone', () => {
      expect(namesIn(rows(ROOT, TRACED))).toEqual([
        'src',
        'README.md',
        'LICENSE',
        'alpha.ts',
        'CHANGELOG.md',
        'index.ts',
        'Makefile',
        'notes.md',
        'package-lock.json',
        'package.json',
        'parse.spec.ts',
        'parse.ts',
      ])
    })

    it('says on a row the first line of the changeset that last touched the entry, and when it was', () => {
      expect(rows([file('LICENSE')], TRACED)).toContain(
        `<span>LICENSE</span></a><span class="say">docs: say who may copy it</span><span class="meta">${timeOf(THEN - 86400, NOW)}</span></li>`
      )
    })

    it('says on the row of a file two changesets touched the first line of the later one', () => {
      expect(rows([file('README.md')], TRACED)).toContain(`${heatMark(2)}<span class="say">feat: draw the strip</span>`)
    })

    it('says on the row of a directory the first line of the changeset that last touched a file under it', () => {
      expect(rows([directory('src')], TRACED)).toContain(
        `${heatMark('in')}<span class="say">feat: draw the strip</span><span class="meta">${timeOf(THEN - 3600, NOW)}</span></li>`
      )
    })

    it('escapes the first line of a changeset', () => {
      const sets = [changeset('fix: <b>"quotes" & more</b>', THEN, 'a.ts')]
      expect(rows([file('a.ts')], { stance: 'trace', touches: touchesOf(sets), sets })).toContain(
        '<span class="say">fix: &lt;b&gt;&quot;quotes&quot; &amp; more&lt;/b&gt;</span>'
      )
    })

    it('keeps what the changesets read left alone behind a disclosure that says how many entries and how many changesets', () => {
      expect(rows(ROOT, TRACED)).toContain(
        '</ul><details class="more"><summary>8 untouched in the last 3 changesets</summary><ul class="rows">'
      )
    })

    it('says nothing of a change on the row of an entry the changesets read left alone', () => {
      expect(rows([file('notes.md')], TRACED)).not.toMatch(/class="(?:say|meta)"/)
    })

    it('says that nothing changed where the changesets read touched no entry', () => {
      expect(rows([file('notes.md'), directory('docs')], TRACED).replace(/<li.*?<\/li>/g, '')).toBe(
        `${note('Nothing here changed in the changesets read.')}<details class="more"><summary>2 untouched in the last 3 changesets</summary><ul class="rows"></ul></details>`
      )
    })

    it('writes no disclosure where the changesets read touched every entry', () => {
      expect(rows([file('README.md'), file('LICENSE')], TRACED)).not.toContain('<details')
    })

    it('writes a fragment as the list of what changed and the list of the rest, without a disclosure', () => {
      expect(rows(ROOT, { ...TRACED, whole: false }).replace(/<li.*?<\/li>/g, '')).toBe('<ul class="rows"></ul><ul class="rows"></ul>')
    })

    it('writes a fragment of entries that nothing touched as their list alone', () => {
      expect(rows([file('notes.md')], { ...TRACED, whole: false }).replace(/<li.*?<\/li>/g, '')).toBe('<ul class="rows"></ul>')
    })

    it('says nothing of a change whose changeset the page did not read', () => {
      expect(rows([file('alpha.ts')], { ...TRACED, sets: SETS.slice(0, 2) })).not.toMatch(/class="(?:say|meta)"/)
    })

    it('says no size on a row', () => {
      expect(rows([file('notes.md', 2560000)], { stance: 'trace' })).not.toContain('2.6 MB')
    })
  })
})
