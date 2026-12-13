import { describe, expect, it } from '@hyperfrontend/testing'
import { diffView } from './diff'

describe('diffView', () => {
  it.each([
    ['a file header', 'diff --git a/a b/a', 'meta'],
    ['an index line', 'index 83ba..1c2f 100644', 'meta'],
    ['the old name', '--- a/a', 'meta'],
    ['the new name', '+++ b/a', 'meta'],
    ['a binary notice', 'Binary files a/a and b/a differ', 'meta'],
    ['a hunk header', '@@ -1 +1 @@', 'hunk'],
    ['an added line', '+added', 'add'],
    ['a removed line', '-removed', 'del'],
  ])('writes %s in its class', (_name, line, kind) => {
    expect(diffView({ text: line, cut: false })).toBe(`<pre class="diff"><span class="${kind}">${line}</span></pre>`)
  })

  it('writes a context line as it is', () => {
    expect(diffView({ text: ' context', cut: false })).toBe('<pre class="diff"> context</pre>')
  })

  it('escapes every line', () => {
    expect(diffView({ text: '+<script>\n a & b', cut: false })).toBe(
      '<pre class="diff"><span class="add">+&lt;script&gt;</span>\n a &amp; b</pre>'
    )
  })

  it('says so above a diff that was cut', () => {
    expect(diffView({ text: '+a', cut: true })).toBe(
      '<p class="note">This diff is longer than the 1,048,576 bytes shown.</p><pre class="diff"><span class="add">+a</span></pre>'
    )
  })
})
