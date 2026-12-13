import { describe, expect, it } from '@hyperfrontend/testing'
import { readmeText, readmeView } from './readme'

describe('readmeText', () => {
  it('writes a README as escaped, preformatted text', () => {
    expect(readmeText('Widgets <2>\n')).toBe('<pre>Widgets &lt;2&gt;\n</pre>')
  })
})

describe('readmeView', () => {
  it('writes nothing for a directory without a README', () => {
    expect(readmeView(null)).toBe('')
  })

  it("writes a README under its file's name", () => {
    expect(readmeView({ name: 'README <1>.md', line: null, body: '<p>a</p>' })).toBe(
      '<section class="readme"><h2>README &lt;1&gt;.md</h2><p>a</p></section>'
    )
  })

  it('writes the line that says how it is shown above it', () => {
    expect(readmeView({ name: 'README.md', line: 'Shown as text.', body: '<pre>a</pre>' })).toBe(
      '<section class="readme"><h2>README.md</h2><p class="note">Shown as text.</p><pre>a</pre></section>'
    )
  })
})
