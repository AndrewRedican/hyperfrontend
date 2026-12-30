import { describe, expect, it } from 'vitest'
import { duplicateIds } from './duplicate-ids'

describe('duplicateIds', () => {
  it('counts an id given to more than one element', () => {
    expect(duplicateIds(`<h4 id="api-x"></h4><a id='api-x'></a><p id="api-y"></p>`)).toEqual([['api-x', 2]])
  })

  it('ignores ids quoted inside scripts and styles', () => {
    expect(duplicateIds('<p id="a"></p><script>document.write(\'<p id="a"></p>\')</script><style>/* id="a" */</style>')).toEqual([])
  })

  it('counts an id after a block whose tag another block splits, as a browser renders it', () => {
    expect(duplicateIds('<p id="a"></p><scr<script></script>ipt><p id="a"></p>')).toEqual([['a', 2]])
  })
})
