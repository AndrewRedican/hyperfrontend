import { describe, expect, it } from '@hyperfrontend/testing'
import { libraryDocsUrl, libraryLinksLine, libraryPlainTextLine } from './links'

describe('libraryDocsUrl', () => {
  it('addresses a utility by its path under libs/, not by its package name', () => {
    expect(libraryDocsUrl('utils/list')).toBe('https://www.hyperfrontend.dev/docs/libraries/utils/list/')
  })
})

describe('libraryLinksLine', () => {
  it('links documentation, API reference and the guides filtered to the package', () => {
    expect(libraryLinksLine({ docsSlug: 'utils/list', packageName: '@hyperfrontend/list-utils', architecture: false })).toBe(
      '👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/utils/list/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/utils/list/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Flist-utils)'
    )
  })

  it('links the architecture page last, for a library that has one', () => {
    expect(libraryLinksLine({ docsSlug: 'nexus', packageName: '@hyperfrontend/nexus', architecture: true })).toMatch(
      / · \[\*\*Architecture\*\*\]\(https:\/\/www\.hyperfrontend\.dev\/docs\/libraries\/nexus\/architecture\/\)$/
    )
  })
})

describe('libraryPlainTextLine', () => {
  it('names the Markdown copy of the page and the site index', () => {
    expect(libraryPlainTextLine('utils/list')).toBe(
      'The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/utils/list.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).'
    )
  })
})
