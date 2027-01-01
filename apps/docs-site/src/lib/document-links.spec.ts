import { describe, expect, it } from 'vitest'
import { transformDocumentLinks } from './document-links'
import { filePage } from './repository'

describe('transformDocumentLinks', () => {
  it("sends a library's own architecture link to that library's page, keeping the anchor", () => {
    expect(transformDocumentLinks('[design](./ARCHITECTURE.md#flow)', 'library', 'nexus')).toBe(
      '[design](/docs/libraries/nexus/architecture#flow)'
    )
  })

  it('sends a root architecture link to the site-wide page', () => {
    expect(transformDocumentLinks('[design](./ARCHITECTURE.md)', 'root')).toBe('[design](/architecture)')
  })

  it("resolves another core library's architecture link from the site's library list", () => {
    expect(transformDocumentLinks('[wire](libs/network-protocol/ARCHITECTURE.md)', 'root')).toBe(
      '[wire](/docs/libraries/network-protocol/architecture)'
    )
  })

  it('leaves an architecture link no core or supporting library answers to', () => {
    expect(transformDocumentLinks('[x](libs/utils/json/ARCHITECTURE.md) [y](libs/none/ARCHITECTURE.md)', 'root')).toBe(
      '[x](libs/utils/json/ARCHITECTURE.md) [y](libs/none/ARCHITECTURE.md)'
    )
  })

  it("keeps the text of a link into a library's source and drops the link", () => {
    expect(transformDocumentLinks('see [the parser](src/parse.ts)', 'library', 'nexus')).toBe('see the parser')
  })

  it('points a repository-only document at its page on the host', () => {
    expect(transformDocumentLinks('[licence](../../LICENSE.md)', 'library', 'nexus')).toBe(`[licence](${filePage('LICENSE.md')})`)
  })

  it("removes the README's own pointer lines to the site and nothing else", () => {
    const readme = [
      'intro',
      '👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/nexus/) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fnexus)',
      '• 👉 See [**documentation**](https://www.hyperfrontend.dev/docs/libraries/nexus/)',
      '• 👉 See [elsewhere](https://example.com)',
      'Read the [docs](https://www.hyperfrontend.dev/docs/) 👉 here',
    ].join('\n')
    expect(transformDocumentLinks(readme, 'library', 'nexus')).toBe(
      ['intro', '• 👉 See [elsewhere](https://example.com)', 'Read the [docs](https://www.hyperfrontend.dev/docs/) 👉 here'].join('\n')
    )
  })
})
