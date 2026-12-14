import { describe, expect, it } from '@hyperfrontend/testing'
import { addressOf, note, repositoryHead, when } from './parts'

describe('addressOf', () => {
  it('writes the repository, the word, the revision and the path', () => {
    expect(addressOf('/acme/widgets', 'tree', 'main', ['docs'])).toBe('/acme/widgets/tree/main/docs')
  })

  it("keeps a revision's slashes and encodes every segment", () => {
    expect(addressOf('/acme/widgets', 'blob', 'feature/a#b', ['first steps?.md', '100%.txt'])).toBe(
      '/acme/widgets/blob/feature/a%23b/first%20steps%3F.md/100%25.txt'
    )
  })

  it('escapes what an attribute cannot hold', () => {
    expect(addressOf('/acme/widgets', 'blob', 'main', [`it's.md`])).toBe('/acme/widgets/blob/main/it&#39;s.md')
  })
})

describe('when', () => {
  it('writes a time in UTC to the minute', () => {
    expect(when(1796774400)).toBe('2026-12-09 00:00 UTC')
  })

  it('writes nothing for no time', () => {
    expect(when(null)).toBe('')
  })

  it('writes the seconds of a time past the year 9999, which no date holds', () => {
    expect(when(9000000000000)).toBe('9000000000000 s after the epoch')
  })

  it('writes the seconds of a time before the year 0', () => {
    expect(when(-62167219201)).toBe('-62167219201 s after the epoch')
  })

  it('writes the last second of the year 9999 as a date', () => {
    expect(when(253402300799)).toBe('9999-12-31 23:59 UTC')
  })
})

describe('note', () => {
  it('writes a line of the class note', () => {
    expect(note('Cut <b>here</b>.')).toBe('<p class="note">Cut <b>here</b>.</p>')
  })
})

describe('repositoryHead', () => {
  it("links the namespace, the repository and the repository's pages", () => {
    expect(repositoryHead({ base: '/acme/widgets', namespace: 'acme', name: 'widgets' })).toBe(
      [
        '<h1 class="repository"><a href="/acme">acme</a>/<a href="/acme/widgets">widgets</a></h1>',
        '<nav class="repository"><a href="/acme/widgets">Files</a> <a href="/acme/widgets/commits/HEAD">Commits</a> <a href="/acme/widgets/branches">Branches</a> <a href="/acme/widgets/tags">Tags</a></nav>',
      ].join('\n')
    )
  })
})
