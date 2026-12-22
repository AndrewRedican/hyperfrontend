import type { RepositoryRecord } from '../../registry/documents'
import { describe, expect, it } from '@hyperfrontend/testing'
import { icon } from '../icons'
import { note } from './parts'
import { emptyView, ledeView, startView } from './repository'

const CLONE = 'https://forge.example/acme/widgets.git'

const RECORD: RepositoryRecord = {
  schema: 1,
  id: 'r1',
  namespace: 'acme',
  name: 'widgets',
  visibility: 'public',
  defaultBranch: 'main',
  description: null,
  pushLimitBytes: 1048576,
  allowForcePush: false,
  mirror: null,
  createdAt: 0,
  createdBy: 'command',
  sizeBytes: null,
  sizeMeasuredAt: null,
}

/**
 * Writes where to start among some files of `main`, plain files unless a mode is given.
 *
 * @param paths - The segments of each file, the most helpful first.
 * @param mode - The mode of every file as Git writes it.
 * @returns The list as HTML.
 */
function start(paths: readonly (readonly string[])[], mode = '100644'): string {
  return startView(
    '/acme/widgets',
    'main',
    paths.map((segments) => ({ path: segments, mode }))
  )
}

describe('ledeView', () => {
  it('writes the line a repository says about itself', () => {
    expect(ledeView({ ...RECORD, description: 'Widgets for the command line.' })).toBe('<p class="lede">Widgets for the command line.</p>')
  })

  it('escapes the line', () => {
    expect(ledeView({ ...RECORD, description: 'Widgets & <gears> for "all"' })).toBe(
      '<p class="lede">Widgets &amp; &lt;gears&gt; for &quot;all&quot;</p>'
    )
  })

  it('writes nothing for a repository that says nothing about itself', () => {
    expect(ledeView(RECORD)).toBe('')
  })
})

describe('startView', () => {
  it('writes nothing where there is no file to start with', () => {
    expect(start([])).toBe('')
  })

  it('writes a file at the root whose name is a known one with what it is for', () => {
    expect(start([['README.md']])).toBe(
      `<h2 class="label">Start here</h2><ul class="start"><li><a href="/acme/widgets/blob/main/README.md"><span class="name">${icon('prose')}README.md</span><span class="why">Start here</span></a></li></ul>`
    )
  })

  it('writes a file below a directory whose name is a known one with what it is for and where it lies', () => {
    expect(start([['docs', 'guides', 'CONTRIBUTING.md']])).toContain(
      `<a href="/acme/widgets/blob/main/docs/guides/CONTRIBUTING.md"><span class="name">${icon('prose')}CONTRIBUTING.md</span><span class="why">How to contribute · docs/guides/</span></a>`
    )
  })

  it('writes a file below a directory whose name says nothing with where it lies alone', () => {
    expect(start([['docs', 'guide.md']])).toContain(`<span class="name">${icon('prose')}guide.md</span><span class="why">docs/</span></a>`)
  })

  it('writes a file at the root whose name says nothing without a reason', () => {
    expect(start([['index.ts']])).toBe(
      `<h2 class="label">Start here</h2><ul class="start"><li><a href="/acme/widgets/blob/main/index.ts"><span class="name">${icon('source')}index.ts</span></a></li></ul>`
    )
  })

  it('lists the files in the order given', () => {
    const picks = [['README.md'], ['docs', 'guide.md'], ['index.ts']]
    expect([...start(picks).matchAll(/<li><a href="([^"]*)">/g)].map((card) => card[1])).toEqual([
      '/acme/widgets/blob/main/README.md',
      '/acme/widgets/blob/main/docs/guide.md',
      '/acme/widgets/blob/main/index.ts',
    ])
  })

  it('draws a symbolic link as one', () => {
    expect(start([['GUIDE']], '120000')).toContain(`<span class="name">${icon('link')}GUIDE</span></a>`)
  })

  it('escapes the name of a file', () => {
    expect(start([['a<b>&"c".md']])).toContain(`<span class="name">${icon('prose')}a&lt;b&gt;&amp;&quot;c&quot;.md</span>`)
  })

  it('escapes where a file lies', () => {
    expect(start([['d<1>&"2"', 'guide.md']])).toContain('<span class="why">d&lt;1&gt;&amp;&quot;2&quot;/</span>')
  })

  it('encodes every segment of the path of a file in the way to it', () => {
    expect(start([['d<1>&"2"', 'first steps #1?.md']])).toContain(
      '<a href="/acme/widgets/blob/main/d%3C1%3E%26%222%22/first%20steps%20%231%3F.md">'
    )
  })

  it('keeps the slashes of the name of the revision in the way to a file and encodes each segment', () => {
    expect(startView('/acme/widgets', 'feature/a b', [{ path: ['README.md'], mode: '100644' }])).toContain(
      '<a href="/acme/widgets/blob/feature/a%20b/README.md">'
    )
  })

  it('escapes the path of the repository in the way to a file', () => {
    expect(startView('/acme/a&b', 'main', [{ path: ['README.md'], mode: '100644' }])).toContain(
      '<a href="/acme/a&amp;b/blob/main/README.md">'
    )
  })
})

describe('emptyView', () => {
  it('says that the repository holds no commit yet, how to clone it, and how to push one that exists', () => {
    expect(emptyView(RECORD, CLONE)).toBe(
      [
        note('This repository holds no commit yet.'),
        `<h2 class="label">Clone it</h2><div class="clone"><code data-copy>git clone ${CLONE}</code></div>`,
        `<h2 class="label">Or push a repository you already have</h2><div class="clone"><code data-copy>git push ${CLONE} HEAD:refs/heads/main</code></div>`,
      ].join('')
    )
  })

  it('pushes to the branch the repository names as its trunk', () => {
    expect(emptyView({ ...RECORD, defaultBranch: 'trunk' }, CLONE)).toContain(
      `<code data-copy>git push ${CLONE} HEAD:refs/heads/trunk</code>`
    )
  })

  it('escapes the name of the trunk', () => {
    expect(emptyView({ ...RECORD, defaultBranch: 'a<b>&"c"' }, CLONE)).toContain('HEAD:refs/heads/a&lt;b&gt;&amp;&quot;c&quot;</code>')
  })

  it('escapes the address the repository is cloned from in the command that clones it', () => {
    expect(emptyView(RECORD, 'https://forge.example/acme/a&b<c>.git')).toContain(
      '<code data-copy>git clone https://forge.example/acme/a&amp;b&lt;c&gt;.git</code>'
    )
  })

  it('escapes the address the repository is cloned from in the command that pushes to it', () => {
    expect(emptyView(RECORD, 'https://forge.example/acme/a&b<c>.git')).toContain(
      '<code data-copy>git push https://forge.example/acme/a&amp;b&lt;c&gt;.git HEAD:refs/heads/main</code>'
    )
  })
})
