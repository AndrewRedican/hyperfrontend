import type { RepositoryRecord } from '../../registry/documents'
import type { MirrorStanding, Provenance } from '../provenance'
import type { RepositoryNames } from './parts'
import type { StripView } from './strip'
import { describe, expect, it } from '@hyperfrontend/testing'
import { icon } from '../icons'
import { timeOf } from './parts'
import { historyNav, stripView } from './strip'

// note: Midnight of 9 December 2026 in UTC, in milliseconds, and a success of the mirror three hours before it.
const NOW = 1796774400000
const SUCCESS = NOW - 3 * 3600 * 1000

const NAMES: RepositoryNames = { base: '/acme/widgets', namespace: 'acme', name: 'widgets' }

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

const NATIVE: Provenance = { kind: 'native', host: null, standing: 'steady', lastSuccessAt: null }
const PULLED: Provenance = { kind: 'pull', host: 'git.example', standing: 'steady', lastSuccessAt: SUCCESS }
const PUSHED: Provenance = { kind: 'push', host: 'git.example', standing: 'steady', lastSuccessAt: SUCCESS }

/**
 * Builds a strip, a public repository hosted here unless told otherwise.
 *
 * @param over - What differs.
 * @returns The strip as HTML.
 */
function strip(over: Partial<StripView> = {}): string {
  return stripView({
    names: NAMES,
    record: RECORD,
    provenance: NATIVE,
    latest: null,
    stance: 'read',
    here: '/acme/widgets',
    clone: 'https://forge.example/acme/widgets.git',
    now: NOW,
    ...over,
  })
}

/**
 * Reads the disclosure that says where a repository's content comes from.
 *
 * @param html - A strip.
 * @returns The disclosure, from its opening tag to its closing one.
 */
function originIn(html: string): string {
  return (/<details class="origin.*?<\/details>/.exec(html) as RegExpExecArray)[0]
}

describe('stripView', () => {
  describe('the facts', () => {
    it('says that a public repository is public', () => {
      expect(strip()).toContain(`<div class="strip"><ul class="facts"><li class="fact">${icon('public')}Public</li>`)
    })

    it('says that a private repository is private, as something to mind', () => {
      expect(strip({ record: { ...RECORD, visibility: 'private' } })).toContain(
        `<ul class="facts"><li class="fact warn">${icon('private')}Private</li>`
      )
    })

    it('names the trunk as a link to the branches', () => {
      expect(strip()).toContain(
        `<li class="fact"><a href="/acme/widgets/branches" title="The trunk: every branch starts from it">${icon('trunk')}main</a></li>`
      )
    })

    it('escapes the name of the trunk', () => {
      expect(strip({ record: { ...RECORD, defaultBranch: 'a<b>&c' } })).toContain(`${icon('trunk')}a&lt;b&gt;&amp;c</a>`)
    })

    it('names the newest tag as a link to the tags', () => {
      expect(strip({ latest: { name: 'v1.2.0', id: 'a'.repeat(40), type: 'tag', commit: true, created: 0 } })).toContain(
        `<li class="fact"><a href="/acme/widgets/tags" title="The newest tag">${icon('tag')}v1.2.0</a></li></ul>`
      )
    })

    it('escapes the name of the newest tag', () => {
      expect(strip({ latest: { name: '<v1>', id: 'a'.repeat(40), type: 'commit', commit: true, created: 0 } })).toContain(
        `${icon('tag')}&lt;v1&gt;</a>`
      )
    })

    it('says nothing of a tag for a repository without one', () => {
      expect(strip()).not.toContain('The newest tag')
    })

    it('escapes the path of the repository in its links', () => {
      expect(strip({ names: { ...NAMES, base: '/acme/a&b' } })).toContain('<a href="/acme/a&amp;b/branches"')
    })
  })

  describe('where the content comes from', () => {
    it('says of a repository hosted here that this instance is authoritative, with its trunk and who may see it', () => {
      expect(originIn(strip())).toBe(
        `<details class="origin"><summary>${icon('native')}Hosted here</summary><dl class="known"><dt>Authoritative</dt><dd>This instance</dd><dt>Trunk</dt><dd><code>main</code></dd><dt>Visibility</dt><dd>Public: anyone may read and clone it</dd></dl></details>`
      )
    })

    it('says of a mirror that is pulled whose it is, how fresh, and that the other host is authoritative', () => {
      expect(originIn(strip({ provenance: PULLED }))).toBe(
        `<details class="origin"><summary>${icon('mirror')}Mirror of git.example · ${timeOf(SUCCESS / 1000, NOW)}</summary><dl class="known"><dt>Authoritative</dt><dd>git.example</dd><dt>Direction</dt><dd>Pulled from git.example on a schedule</dd><dt>Last success</dt><dd>2026-12-08 21:00 UTC</dd><dt>Trunk</dt><dd><code>main</code></dd><dt>Visibility</dt><dd>Public: anyone may read and clone it</dd></dl></details>`
      )
    })

    it('says of a repository that is pushed elsewhere where to, and that this instance stays authoritative', () => {
      expect(originIn(strip({ provenance: PUSHED }))).toBe(
        `<details class="origin"><summary>${icon('mirror')}Pushes to git.example · ${timeOf(SUCCESS / 1000, NOW)}</summary><dl class="known"><dt>Authoritative</dt><dd>This instance</dd><dt>Direction</dt><dd>Pushed to git.example after each push here</dd><dt>Last success</dt><dd>2026-12-08 21:00 UTC</dd><dt>Trunk</dt><dd><code>main</code></dd><dt>Visibility</dt><dd>Public: anyone may read and clone it</dd></dl></details>`
      )
    })

    it('reads the time of the last success to the second it fell in', () => {
      expect(originIn(strip({ provenance: { ...PULLED, lastSuccessAt: SUCCESS + 999 } }))).toContain(
        `· ${timeOf(SUCCESS / 1000, NOW)}</summary>`
      )
    })

    it('says only the host of a steady mirror whose last success is not known', () => {
      expect(originIn(strip({ provenance: { ...PULLED, lastSuccessAt: null } }))).toContain(
        `<summary>${icon('mirror')}Mirror of git.example</summary>`
      )
    })

    it('says that a mirror that never succeeded has no last success yet', () => {
      expect(originIn(strip({ provenance: { ...PULLED, standing: 'waiting', lastSuccessAt: null } }))).toContain(
        '<dt>Last success</dt><dd>None yet</dd>'
      )
    })

    it.each([
      ['waiting', 'origin', 'not run yet'],
      ['stale', 'origin warn', 'behind'],
      ['failing', 'origin fail', 'the last run failed'],
      ['diverged', 'origin warn', 'some refs differ there'],
      ['paused', 'origin warn', 'paused'],
    ])('says how a mirror that is %s stands, in place of how fresh it is', (standing: MirrorStanding, classes: string, said: string) => {
      expect(originIn(strip({ provenance: { ...PULLED, standing } }))).toContain(
        `<details class="${classes}"><summary>${icon('mirror')}Mirror of git.example · ${said}</summary>`
      )
    })

    it('says that the content comes from another host when the address of the mirror names none', () => {
      expect(originIn(strip({ provenance: { ...PULLED, host: null, lastSuccessAt: null } }))).toContain(
        `Mirror of another host</summary><dl class="known"><dt>Authoritative</dt><dd>another host</dd><dt>Direction</dt><dd>Pulled from another host on a schedule</dd>`
      )
    })

    it('escapes the host of the other side', () => {
      expect(originIn(strip({ provenance: { ...PUSHED, host: 'a<b>&"c"', lastSuccessAt: null } }))).toContain(
        'Pushes to a&lt;b&gt;&amp;&quot;c&quot;</summary>'
      )
    })

    it('says of a private repository who may see it', () => {
      expect(originIn(strip({ record: { ...RECORD, visibility: 'private' } }))).toContain(
        '<dt>Visibility</dt><dd>Private: only those it is shared with may see it</dd>'
      )
    })
  })

  describe('the stances', () => {
    it('links the three stances, each to the page it is on, and marks the one the page is written in', () => {
      expect(strip({ stance: 'inspect', here: '/acme/widgets/tree/main?as=read' })).toContain(
        [
          '<div class="acts"><nav class="stances" aria-label="Stance">',
          `<a rel="nofollow" href="/-/prefer?stance=read&amp;back=%2Facme%2Fwidgets%2Ftree%2Fmain%3Fas%3Dread" title="Understand what this is">${icon('read')}Read</a>`,
          `<a rel="nofollow" href="/-/prefer?stance=inspect&amp;back=%2Facme%2Fwidgets%2Ftree%2Fmain%3Fas%3Dread" title="Find and read code" aria-current="true">${icon('inspect')}Inspect</a>`,
          `<a rel="nofollow" href="/-/prefer?stance=trace&amp;back=%2Facme%2Fwidgets%2Ftree%2Fmain%3Fas%3Dread" title="Follow what is happening">${icon('trace')}Trace</a>`,
          '</nav>',
        ].join('')
      )
    })

    it.each(['read', 'inspect', 'trace'] as const)('marks no stance but %s on a page written in it', (stance) => {
      expect(strip({ stance }).split('aria-current="true"')).toHaveLength(2)
    })

    it('offers none on a page no stance changes, and keeps the way to clone', () => {
      expect(strip({ stance: null })).toContain('<div class="acts"><details class="pop">')
    })
  })

  describe('the way to clone', () => {
    it('gives the address to clone from as a text that can be copied, and the way to the trunk', () => {
      expect(strip()).toContain(
        `<details class="pop"><summary class="btn">${icon('download')}Clone</summary><div class="pop-body"><p>Clone over HTTPS</p><div class="clone"><code data-copy>https://forge.example/acme/widgets.git</code></div><p><a href="/acme/widgets/tree/main">Browse the trunk</a></p></div></details></div></div>`
      )
    })

    it('says of a private repository that cloning asks for a token, and where one is made', () => {
      expect(strip({ record: { ...RECORD, visibility: 'private' } })).toContain(
        '</code></div><p>A private repository asks for a token: make one on <a href="/-/profile">your profile</a> and give it as the password.</p><p>'
      )
    })

    it('escapes the address to clone from', () => {
      expect(strip({ clone: 'https://forge.example/acme/a&b<c>.git' })).toContain(
        '<code data-copy>https://forge.example/acme/a&amp;b&lt;c&gt;.git</code>'
      )
    })

    it('encodes the trunk in the way to it, a slash of its name staying a slash', () => {
      expect(strip({ record: { ...RECORD, defaultBranch: 'release/1 x' } })).toContain(
        '<a href="/acme/widgets/tree/release/1%20x">Browse the trunk</a>'
      )
    })
  })
})

describe('historyNav', () => {
  it('links the changes and the commits of the revision, the branches and the tags, and marks the page shown', () => {
    expect(historyNav(NAMES, 'main', 'Commits')).toBe(
      '<div class="strip"><nav class="stances" aria-label="History"><a href="/acme/widgets/changes/main">Changes</a><a href="/acme/widgets/commits/main" aria-current="page">Commits</a><a href="/acme/widgets/branches">Branches</a><a href="/acme/widgets/tags">Tags</a></nav></div>'
    )
  })

  it.each(['Changes', 'Commits', 'Branches', 'Tags'] as const)('marks the page of the %s when it is the one shown', (current) => {
    expect(historyNav(NAMES, 'main', current)).toContain(` aria-current="page">${current}</a>`)
  })

  it('marks no page on one that is none of the four', () => {
    expect(historyNav(NAMES, 'main', null)).not.toContain('aria-current')
  })

  it('encodes the revision, a slash of its name staying a slash', () => {
    expect(historyNav(NAMES, 'feature/a b', null)).toContain(
      '<a href="/acme/widgets/changes/feature/a%20b">Changes</a><a href="/acme/widgets/commits/feature/a%20b">Commits</a>'
    )
  })

  it('escapes the path of the repository in the ways to the changes and the commits', () => {
    expect(historyNav({ ...NAMES, base: '/acme/a&b' }, 'main', null)).toContain(
      '<a href="/acme/a&amp;b/changes/main">Changes</a><a href="/acme/a&amp;b/commits/main">Commits</a>'
    )
  })

  it('escapes the path of the repository in the ways to the branches and the tags', () => {
    expect(historyNav({ ...NAMES, base: '/acme/a&b' }, 'main', null)).toContain(
      '<a href="/acme/a&amp;b/branches">Branches</a><a href="/acme/a&amp;b/tags">Tags</a>'
    )
  })
})
