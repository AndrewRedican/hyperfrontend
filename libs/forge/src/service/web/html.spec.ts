import { describe, expect, it } from '@hyperfrontend/testing'
import { escapeHtml, htmlResponse, layout } from './html'

describe('the pages layout', () => {
  it('escapes the five characters', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
  })

  it("writes the site's name in the title and the header, and its links in the footer", () => {
    const html = layout(
      { name: 'Acme <Code>', links: [{ label: 'Imprint', href: 'https://acme.example/imprint' }] },
      { title: 'Profile', body: '<p>x</p>', signedIn: false }
    )
    expect([
      html.includes('<title>Profile · Acme &lt;Code&gt;</title>'),
      html.includes('<a href="https://acme.example/imprint">Imprint</a>'),
      html.includes('Sign in'),
    ]).toEqual([true, true, true])
  })

  it('writes an empty footer for an instance without links', () => {
    expect(layout({ name: 'Acme' }, { title: 'x', body: '', signedIn: true })).toContain('<footer class="site"></footer>')
  })

  it('lets a page of a public repository to nobody be revalidated by any cache', () => {
    expect(htmlResponse(200, '', 'public').headers['Cache-Control']).toBe('no-cache')
  })
})
