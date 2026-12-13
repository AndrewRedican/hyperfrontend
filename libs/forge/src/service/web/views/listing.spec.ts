import type { RepositoryRecord } from '../../registry/documents'
import { describe, expect, it } from '@hyperfrontend/testing'
import { listingView } from './listing'

/**
 * Builds a repository's record.
 *
 * @param over - The members that differ from a public repository without a description.
 * @returns A repository as the registry keeps it.
 */
function record(over: Partial<RepositoryRecord>): RepositoryRecord {
  return { namespace: 'acme', name: 'widgets', visibility: 'public', description: null, ...over } as RepositoryRecord
}

describe('listingView', () => {
  it('lists each repository with its visibility', () => {
    expect(listingView({ heading: 'Repositories', own: [], repositories: [record({})], next: null })).toBe(
      '<h1>Repositories</h1>\n\n<ul class="repositories"><li><a href="/acme/widgets">acme/widgets</a> <span class="visibility">public</span></li></ul>\n'
    )
  })

  it('writes a description escaped', () => {
    expect(listingView({ heading: 'acme', own: [], repositories: [record({ description: 'A <b>' })], next: null })).toContain(
      ' <span class="description">A &lt;b&gt;</span></li>'
    )
  })

  it('says a page shows no repository', () => {
    expect(listingView({ heading: 'acme', own: [], repositories: [], next: null })).toContain(
      '<p class="note">No repositories to show on this page.</p>'
    )
  })

  it("lists a person's own repositories first, with what they may do", () => {
    const view = listingView({
      heading: 'acme',
      own: [{ record: record({ name: 'mine' }), access: 'write' }],
      repositories: [],
      next: null,
    })
    expect(view).toContain(
      '<h2>Your repositories</h2><ul class="repositories"><li><a href="/acme/mine">acme/mine</a> <span class="access">write</span></li></ul>'
    )
  })

  it('links the next page by the path it starts after', () => {
    expect(listingView({ heading: 'acme', own: [], repositories: [record({})], next: 'acme/widgets' })).toContain(
      '<nav class="pages"><a href="?after=acme%2Fwidgets">Next</a></nav>'
    )
  })
})
