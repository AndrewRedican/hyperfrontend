import type { RepositoryRecord } from '../../registry/documents'
import { describe, expect, it } from '@hyperfrontend/testing'
import { emptyView, summaryView } from './repository'

const CLONE = 'https://forge.example.com/acme/widgets.git'
const RECORD = { namespace: 'acme', name: 'widgets', description: null, defaultBranch: 'main' } as RepositoryRecord

describe('summaryView', () => {
  it('writes the address a repository is cloned from', () => {
    expect(summaryView(RECORD, CLONE)).toBe(`\n<p class="clone">Clone <code>${CLONE}</code></p>`)
  })

  it('writes its description first, escaped', () => {
    expect(summaryView({ ...RECORD, description: 'Widgets & <gears>' }, CLONE)).toContain(
      '<p class="description">Widgets &amp; &lt;gears&gt;</p>\n<p class="clone">'
    )
  })
})

describe('emptyView', () => {
  it('says how to clone the repository', () => {
    expect(emptyView(RECORD, CLONE)).toContain(`<pre class="clone">git clone ${CLONE}</pre>`)
  })

  it('says how to push a first branch to it', () => {
    expect(emptyView({ ...RECORD, defaultBranch: 'trunk' }, CLONE)).toContain(
      `<pre class="clone">git push ${CLONE} HEAD:refs/heads/trunk</pre>`
    )
  })

  it('says the repository is empty', () => {
    expect(emptyView(RECORD, CLONE)).toContain('<p class="note">This repository is empty.</p>')
  })
})
