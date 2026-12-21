import type { Spans } from './paint'
import { describe, expect, it } from '@hyperfrontend/testing'
import { emptySpans, mark, paint } from './paint'

/**
 * Starts a run of pieces and marks each given piece on it in turn.
 *
 * @param pieces - Each piece as its kind and where it ends.
 * @returns The run after the last mark.
 */
function marked(...pieces: (readonly [Spans['kinds'][number], number])[]): Spans {
  const spans = emptySpans()
  pieces.forEach(([kind, end]) => mark(spans, kind, end))
  return spans
}

describe('emptySpans', () => {
  it('starts a run without a piece', () => {
    expect(emptySpans()).toEqual({ kinds: [], ends: [] })
  })

  it('starts a run of its own at every call', () => {
    const first = emptySpans()
    mark(first, 'k', 5)
    expect(emptySpans()).toEqual({ kinds: [], ends: [] })
  })
})

describe('mark', () => {
  it('adds a piece to an empty run', () => {
    expect(marked(['k', 5])).toEqual({ kinds: ['k'], ends: [5] })
  })

  it('adds a piece of another kind after the last', () => {
    expect(marked(['k', 5], ['', 6], ['n', 7])).toEqual({ kinds: ['k', '', 'n'], ends: [5, 6, 7] })
  })

  it('extends the last piece with one of the same kind', () => {
    expect(marked(['s', 2], ['s', 9])).toEqual({ kinds: ['s'], ends: [9] })
  })

  it('adds nothing for a piece that ends where the last one did', () => {
    expect(marked(['k', 5], ['', 5])).toEqual({ kinds: ['k'], ends: [5] })
  })

  it('adds nothing for a piece that ends before the last one did', () => {
    expect(marked(['k', 5], ['c', 3])).toEqual({ kinds: ['k'], ends: [5] })
  })

  it('adds a first piece that ends where the text starts', () => {
    expect(marked(['', 0], ['k', 5])).toEqual({ kinds: ['', 'k'], ends: [0, 5] })
  })
})

describe('paint', () => {
  it('writes a comment over two lines as two elements, one a line', () => {
    expect(paint('/* a\n b */', { kinds: ['c'], ends: [10] })).toEqual(['<span class="c">/* a</span>', '<span class="c"> b */</span>'])
  })

  it('writes a piece of each kind in an element of its class and a piece of no kind bare', () => {
    expect(paint('const n = 1', { kinds: ['k', '', 'n'], ends: [5, 10, 11] })).toEqual([
      '<span class="k">const</span> n = <span class="n">1</span>',
    ])
  })

  it.each(['k', 's', 'n', 'c', 'd', 'p'] as const)('names the class %s on the element of a piece of that kind', (kind) => {
    expect(paint('ab', { kinds: [kind], ends: [2] })).toEqual([`<span class="${kind}">ab</span>`])
  })

  it('writes what follows the last piece as nothing in particular', () => {
    expect(paint('let a', { kinds: ['k'], ends: [3] })).toEqual(['<span class="k">let</span> a'])
  })

  it('writes a text without a piece as its lines', () => {
    expect(paint('one\ntwo', emptySpans())).toEqual(['one', 'two'])
  })

  it('writes an empty text as one empty line', () => {
    expect(paint('', emptySpans())).toEqual([''])
  })

  it('writes an empty line after a text that ends with a line feed', () => {
    expect(paint('one\n', emptySpans())).toEqual(['one', ''])
  })

  it('writes no element on an empty line inside a piece', () => {
    expect(paint('`a\n\nb`', { kinds: ['s'], ends: [6] })).toEqual(['<span class="s">`a</span>', '', '<span class="s">b`</span>'])
  })

  it('writes no element for a piece that ends where the one before it did', () => {
    expect(paint('ab', { kinds: ['', 'k'], ends: [0, 2] })).toEqual(['<span class="k">ab</span>'])
  })

  it('escapes what a piece of some kind holds', () => {
    expect(paint(`"<a href='x'>&"`, { kinds: ['s'], ends: [15] })).toEqual([
      '<span class="s">&quot;&lt;a href=&#39;x&#39;&gt;&amp;&quot;</span>',
    ])
  })

  it('escapes what a piece of no kind holds', () => {
    expect(paint('a < b && c > d', emptySpans())).toEqual(['a &lt; b &amp;&amp; c &gt; d'])
  })

  it('leaves the carriage return out of a line that ends with one and a line feed', () => {
    expect(paint('ab\r\ncd', { kinds: ['c'], ends: [6] })).toEqual(['<span class="c">ab</span>', '<span class="c">cd</span>'])
  })

  it('leaves the carriage return out of a line whose last piece ends between it and the line feed', () => {
    expect(paint('// a\r\nb', { kinds: ['c'], ends: [5] })).toEqual(['<span class="c">// a</span>', 'b'])
  })

  it('writes nothing for a piece that is only the carriage return of a line end', () => {
    expect(paint('a\r\nb', { kinds: ['k', 's'], ends: [1, 2] })).toEqual(['<span class="k">a</span>', 'b'])
  })

  it('keeps a carriage return that no line feed follows, which ends no line', () => {
    expect(paint('a\rb', { kinds: ['k'], ends: [2] })).toEqual(['<span class="k">a\r</span>b'])
  })

  it('reads a piece that ends past the text as ending with it', () => {
    expect(paint('ab', { kinds: ['s', ''], ends: [2, 3] })).toEqual(['<span class="s">ab</span>'])
  })
})
