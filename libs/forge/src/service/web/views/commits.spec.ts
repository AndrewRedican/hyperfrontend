import { describe, expect, it } from '@hyperfrontend/testing'
import { commitRows, commitsView } from './commits'

const ID = '4f2a9c1e'.repeat(5)
const COMMIT = { id: ID, author: 'Ada <L>', time: 1796774400, subject: 'Add <pages>' }

describe('commitRows', () => {
  it("writes each commit's id as a link, its subject, its author and its time", () => {
    expect(commitRows('/acme/widgets', [COMMIT])).toBe(
      `<table class="commits"><tr><td class="id"><a href="/acme/widgets/commit/${ID}"><code>4f2a9c1e4f</code></a></td><td class="subject">Add &lt;pages&gt;</td><td class="author">Ada &lt;L&gt;</td><td class="time">2026-12-09 00:00 UTC</td></tr></table>`
    )
  })
})

describe('commitsView', () => {
  it('names the revision', () => {
    expect(commitsView({ base: '/acme/widgets', revision: 'a<b', commits: [COMMIT], page: 1, older: false })).toContain(
      '<h2>Commits of a&lt;b</h2>'
    )
  })

  it('links no other page from the only one', () => {
    expect(commitsView({ base: '/acme/widgets', revision: 'main', commits: [COMMIT], page: 1, older: false })).not.toContain(
      'class="pages"'
    )
  })

  it('links the page of older commits', () => {
    expect(commitsView({ base: '/acme/widgets', revision: 'main', commits: [COMMIT], page: 1, older: true })).toContain(
      '<nav class="pages"><a href="?page=2">Older</a></nav>'
    )
  })

  it('links the pages of newer and older commits from one between them', () => {
    expect(commitsView({ base: '/acme/widgets', revision: 'main', commits: [COMMIT], page: 3, older: true })).toContain(
      '<nav class="pages"><a href="?page=2">Newer</a> <a href="?page=4">Older</a></nav>'
    )
  })

  it('says a page past the last commit shows none', () => {
    expect(commitsView({ base: '/acme/widgets', revision: 'main', commits: [], page: 2, older: false })).toContain(
      '<p class="note">No commits on this page.</p>\n<nav class="pages"><a href="?page=1">Newer</a></nav>'
    )
  })
})
