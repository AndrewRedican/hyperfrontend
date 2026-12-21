import type { MirrorSetting, RepositoryRecord } from '../../registry/documents'
import type { ListingView } from './listing'
import { describe, expect, it } from '@hyperfrontend/testing'
import { icon } from '../icons'
import { listingView } from './listing'
import { note } from './parts'

// note: A mirror as a record holds it, with the address and the credential no page shows.
const PULLED: MirrorSetting = { direction: 'pull', url: 'https://git.example/acme/widgets.git', credential: 'upstream' }

/**
 * Builds the record of a public repository hosted here, without a line about itself unless told otherwise.
 *
 * @param over - What differs.
 * @returns The repository as the registry keeps it.
 */
function record(over: Partial<RepositoryRecord> = {}): RepositoryRecord {
  return {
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
    ...over,
  }
}

/**
 * Writes the home page of an instance that lists one repository to nobody, unless told otherwise.
 *
 * @param over - What differs.
 * @returns The body of the page as HTML.
 */
function page(over: Partial<ListingView> = {}): string {
  return listingView({ heading: 'Acme Forge', intro: null, own: [], repositories: [record()], next: null, ...over })
}

describe('listingView', () => {
  it('writes a page of one repository: a heading for a reader who hears the page, and the repository as a row', () => {
    expect(page()).toBe(
      [
        '<h1 class="vh">Acme Forge</h1>',
        '',
        `<h2 class="label">Repositories</h2><ul class="rows"><li class="row big">${icon('native')}<div class="text"><a class="name" href="/acme/widgets">acme/widgets</a></div></li></ul>`,
        '',
      ].join('\n')
    )
  })

  it('escapes the heading', () => {
    expect(page({ heading: 'Acme <Code> & "more"' })).toContain('<h1 class="vh">Acme &lt;Code&gt; &amp; &quot;more&quot;</h1>')
  })

  it('writes the line of introduction under the heading, escaped', () => {
    expect(page({ intro: 'Code of <Acme> & "friends"' })).toContain(
      '<h1 class="vh">Acme Forge</h1><p class="lede intro">Code of &lt;Acme&gt; &amp; &quot;friends&quot;</p>\n'
    )
  })

  it('writes no line under the heading of a page without an introduction', () => {
    expect(page()).not.toContain('class="lede intro"')
  })

  describe('the row of a repository', () => {
    it('says what the repository says about itself, escaped', () => {
      expect(page({ repositories: [record({ description: 'Widgets & <gears> for "all"' })] })).toContain(
        '<a class="name" href="/acme/widgets">acme/widgets</a><span class="say">Widgets &amp; &lt;gears&gt; for &quot;all&quot;</span></div></li>'
      )
    })

    it('says that a repository is private', () => {
      expect(page({ repositories: [record({ visibility: 'private' })] })).toContain(
        `</div><span class="meta"><span class="chip notice">${icon('private')}Private</span></span></li>`
      )
    })

    it.each([
      ['pulled from another host', 'pull', 'Mirror'],
      ['pushed to another host', 'push', 'Mirrored out'],
    ] as const)('draws a repository %s as a mirror, and says which way it goes', (_what, direction, said) => {
      expect(page({ repositories: [record({ mirror: { ...PULLED, direction } })] })).toContain(
        `<li class="row big">${icon('mirror')}<div class="text"><a class="name" href="/acme/widgets">acme/widgets</a></div><span class="meta"><span class="chip">${said}</span></span></li>`
      )
    })

    it('says neither where a mirror leads nor what it is reached with', () => {
      expect(page({ repositories: [record({ mirror: PULLED })] })).not.toMatch(/git\.example|upstream/)
    })

    it('says that a private mirror is private before it says that it is a mirror', () => {
      expect(page({ repositories: [record({ visibility: 'private', mirror: PULLED })] })).toContain(
        `<span class="meta"><span class="chip notice">${icon('private')}Private</span><span class="chip">Mirror</span></span>`
      )
    })

    it('writes nothing after the name of a public repository hosted here', () => {
      expect(page()).not.toContain('class="meta"')
    })

    it('escapes the path of a repository where it is read and in the way to it', () => {
      expect(page({ repositories: [record({ namespace: 'a&b', name: 'c<d>' })] })).toContain(
        '<a class="name" href="/a&amp;b/c&lt;d&gt;">a&amp;b/c&lt;d&gt;</a>'
      )
    })

    it('writes a row for every repository, in the order given', () => {
      const three = [record({ name: 'b' }), record({ name: 'a' }), record({ namespace: 'beta', name: 'c' })]
      expect([...page({ repositories: three }).matchAll(/<a class="name" href="([^"]*)">/g)].map((row) => row[1])).toEqual([
        '/acme/b',
        '/acme/a',
        '/beta/c',
      ])
    })
  })

  describe('the repositories shared with the reader', () => {
    it('lists them first, under a label of their own, each with what the reader may do', () => {
      expect(
        page({
          own: [
            { record: record({ name: 'mine', visibility: 'private' }), access: 'write' },
            { record: record({ name: 'theirs' }), access: 'read' },
          ],
        })
      ).toContain(
        [
          '<h1 class="vh">Acme Forge</h1>\n<h2 class="label">Shared with you</h2><ul class="rows">',
          `<li class="row big">${icon('native')}<div class="text"><a class="name" href="/acme/mine">acme/mine</a></div><span class="meta"><span class="chip notice">${icon('private')}Private</span><span class="chip">You may write</span></span></li>`,
          `<li class="row big">${icon('native')}<div class="text"><a class="name" href="/acme/theirs">acme/theirs</a></div><span class="meta"><span class="chip">You may read</span></span></li>`,
          '</ul>\n<h2 class="label">Repositories</h2>',
        ].join('')
      )
    })

    it('writes no such label for a reader nothing is shared with', () => {
      expect(page()).not.toContain('Shared with you')
    })

    it('says of no repository of the page itself what the reader may do', () => {
      expect(page({ own: [{ record: record(), access: 'write' }] }).split('You may')).toHaveLength(2)
    })
  })

  it('says that there is no repository to show on a page without one', () => {
    expect(page({ repositories: [] })).toBe(
      ['<h1 class="vh">Acme Forge</h1>', '', `<h2 class="label">Repositories</h2>${note('No repository to show here.')}`, ''].join('\n')
    )
  })

  it('leads to more repositories by the path the next page starts after, encoded', () => {
    expect(page({ next: 'acme/widgets' })).toContain('</ul>\n<nav class="pages"><a class="btn" href="?after=acme%2Fwidgets">More</a></nav>')
  })

  it('escapes what encoding leaves of the path the next page starts after', () => {
    expect(page({ next: "acme/it's&co" })).toContain('<a class="btn" href="?after=acme%2Fit&#39;s%26co">More</a>')
  })

  it('leads nowhere from the last page', () => {
    expect(page()).not.toContain('class="pages"')
  })
})
