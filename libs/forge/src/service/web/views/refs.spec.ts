import { describe, expect, it } from '@hyperfrontend/testing'
import { refsView } from './refs'

const ID = 'c'.repeat(40)

describe('refsView', () => {
  it('links each name to its files, with its tip and its date', () => {
    const refs = [{ name: 'feature/a#b', id: ID, type: 'commit', created: 1796774400 }]
    expect(refsView({ base: '/acme/widgets', heading: 'Branches', refs, more: false })).toBe(
      `<h2>Branches</h2>\n<table class="refs"><tr><td><a href="/acme/widgets/tree/feature/a%23b">feature/a#b</a></td><td class="id"><code>${ID}</code></td><td class="time">2026-12-09 00:00 UTC</td></tr></table>\n`
    )
  })

  it('writes no date for a ref whose object has none', () => {
    const refs = [{ name: 'data', id: ID, type: 'blob', created: 0 }]
    expect(refsView({ base: '/acme/widgets', heading: 'Tags', refs, more: false })).toContain('<td class="time"></td>')
  })

  it('says a repository has none yet', () => {
    expect(refsView({ base: '/acme/widgets', heading: 'Tags', refs: [], more: false })).toBe(
      '<h2>Tags</h2>\n<p class="note">None yet.</p>\n'
    )
  })

  it('says there are more than are shown', () => {
    expect(refsView({ base: '/acme/widgets', heading: 'Tags', refs: [], more: true })).toContain(
      '<p class="note">More than the 1,000 shown.</p>'
    )
  })
})
