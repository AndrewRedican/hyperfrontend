import type { CommitDetail } from '../git'
import { describe, expect, it } from '@hyperfrontend/testing'
import { commitView } from './commit'

const ID = 'c'.repeat(40)
const PARENT = 'd'.repeat(40)
const DETAIL: CommitDetail = {
  tree: 'e'.repeat(40),
  parents: [PARENT],
  author: { name: 'Ada <L>', time: 1796774400 },
  committer: { name: 'Grace', time: null },
  message: 'Add <pages>\n\nThe body.\n',
}

describe('commitView', () => {
  const view = commitView({ base: '/acme/widgets', id: ID, detail: DETAIL, diff: { text: '+a', cut: false } })

  it("writes the commit's id", () => {
    expect(view).toContain(`<h2>Commit <code class="id">${ID}</code></h2>`)
  })

  it('writes who authored and committed it, escaped, with the times there are', () => {
    expect(view).toContain('<dt>Author</dt><dd>Ada &lt;L&gt; 2026-12-09 00:00 UTC</dd><dt>Committer</dt><dd>Grace </dd>')
  })

  it('links each parent', () => {
    expect(view).toContain(`<dt>Parents</dt><dd><a href="/acme/widgets/commit/${PARENT}"><code>${PARENT}</code></a></dd>`)
  })

  it('links the files at the commit', () => {
    expect(view).toContain(`<dt>Tree</dt><dd><a href="/acme/widgets/tree/${ID}">Files at this commit</a></dd>`)
  })

  it('writes the message escaped', () => {
    expect(view).toContain('<pre class="message">Add &lt;pages&gt;\n\nThe body.\n</pre>')
  })

  it('writes the diff below the message', () => {
    expect(view.endsWith('<pre class="diff"><span class="add">+a</span></pre>')).toBe(true)
  })
})
