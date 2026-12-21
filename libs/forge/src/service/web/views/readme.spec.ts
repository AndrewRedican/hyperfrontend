import { describe, expect, it } from '@hyperfrontend/testing'
import { icon } from '../icons'
import { note } from './parts'
import { readmeText, readmeView } from './readme'

describe('readmeText', () => {
  it('writes a README that is plain text as it is, preformatted', () => {
    expect(readmeText('Widgets\n=======\n')).toBe('<pre>Widgets\n=======\n</pre>')
  })

  it('escapes the text', () => {
    expect(readmeText('Widgets <2> & "more"\n')).toBe('<pre>Widgets &lt;2&gt; &amp; &quot;more&quot;\n</pre>')
  })
})

describe('readmeView', () => {
  it('writes nothing for a directory without a README', () => {
    expect(readmeView(null)).toBe('')
  })

  it('writes a README as a panel under the name of its file', () => {
    expect(readmeView({ name: 'README.md', line: null, body: '<h1>Widgets</h1>' })).toBe(
      `<section class="panel readme"><div class="head"><span>${icon('prose')} README.md</span></div><div class="body prose"><h1>Widgets</h1></div></section>`
    )
  })

  it('escapes the name of the file', () => {
    expect(readmeView({ name: 'README <1> & "2".md', line: null, body: '' })).toContain(
      `<span>${icon('prose')} README &lt;1&gt; &amp; &quot;2&quot;.md</span>`
    )
  })

  it('writes the line that says how the README is shown above it, as the line is given', () => {
    expect(readmeView({ name: 'README', line: 'Shown as <b>text</b>.', body: '<pre>Widgets</pre>' })).toContain(
      `<div class="body prose">${note('Shown as <b>text</b>.')}<pre>Widgets</pre></div></section>`
    )
  })

  it('writes what is shown of the README as it is given, which is HTML already', () => {
    expect(readmeView({ name: 'README.md', line: null, body: '<p>a &amp; <em>b</em></p>' })).toContain(
      '<div class="body prose"><p>a &amp; <em>b</em></p></div>'
    )
  })

  it('writes the panel of a README of which nothing is shown, with the line that says why', () => {
    expect(readmeView({ name: 'README.md', line: 'This file is too large to show.', body: '' })).toContain(
      `<div class="body prose">${note('This file is too large to show.')}</div></section>`
    )
  })
})
