import { describe, expect, it } from '@hyperfrontend/testing'
import { compareView } from './compare'

const COMMIT = { id: 'c'.repeat(40), author: 'Ada', time: 1796774400, subject: 'Add the pages' }
const SIDES = { base: '/acme/widgets', from: 'v1<0', to: 'feature/pages' }

describe('compareView', () => {
  it('names the two sides', () => {
    expect(compareView({ ...SIDES, commits: [COMMIT], more: false, diff: { text: '+a', cut: false } })).toContain(
      '<h2>v1&lt;0...feature/pages</h2>'
    )
  })

  it('lists the commits and writes the diff', () => {
    const view = compareView({ ...SIDES, commits: [COMMIT], more: false, diff: { text: '+a', cut: false } })
    expect([view.includes('<table class="commits">'), view.endsWith('<pre class="diff"><span class="add">+a</span></pre>')]).toEqual([
      true,
      true,
    ])
  })

  it('says there are no commits to show', () => {
    expect(compareView({ ...SIDES, commits: [], more: false, diff: { text: '', cut: false } })).toContain(
      '<p class="note">No commits to show.</p>'
    )
  })

  it('says there are more commits than are listed', () => {
    expect(compareView({ ...SIDES, commits: [COMMIT], more: true, diff: { text: '', cut: false } })).toContain(
      '<p class="note">More commits than the 250 listed.</p>'
    )
  })

  it('says histories that share no commit have no diff', () => {
    expect(compareView({ ...SIDES, commits: [COMMIT], more: false, diff: null })).toContain(
      '<p class="note">These histories share no commit, so there is no diff.</p>'
    )
  })
})
