import { describe, expect, it } from '@hyperfrontend/testing'
import { highlight, HIGHLIGHT_BYTES } from './highlight'

// note: A line that every lexer colours, so that a file past the bound shows by its first line that none read it.
const LINE = 'a = 1 # b\n'

// note: A file's text with what would be markup in every place a lexer cuts a piece from: names, values, quoted texts, comments, keys, headers, anchors, fences and links.
const MARKUP = [
  '<script>alert(1)</script> & <b>',
  '# <i>&amp;</i>',
  '// <i>&</i>',
  '/* <i>&</i> */',
  'const a = "<i>&</i>" + `<b>${<u>}&` + /<i>&/',
  '<k>: <v> & &<a> *<b> !<t> 1<n> # <c>',
  '- <item> & "<q>"',
  'text: |',
  '  <block> &',
  '[<table> & more]',
  '<key> = "<value>" # <c>',
  '> <quote> `<code>&` [a](<target>&) <!-- <comment> & -->',
  '```<info>&',
  '<fenced> &',
  '```',
  '{"<key>&": "<text>&", <bare>: 1<2}',
].join('\n')

/**
 * Takes the elements `highlight` writes out of a line, leaving what it wrote of the file's own text.
 *
 * @param line - One line of HTML.
 * @returns The line without the tags of its pieces.
 */
function withoutPieces(line: string): string {
  return line.replace(/<span class="[ksncdp]">|<\/span>/g, '')
}

describe('highlight', () => {
  it('writes a line of JSON with its key and its text', () => {
    expect(highlight('package.json', '{"name": "widgets"}\n')).toEqual([
      '{<span class="d">&quot;name&quot;</span>: <span class="s">&quot;widgets&quot;</span>}',
    ])
  })

  describe('by the ending of the name', () => {
    it.each(['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'])('reads a file that ends in .%s as code', (ending) => {
      expect(highlight(`parse.${ending}`, 'const a = 1')).toEqual(['<span class="k">const</span> a = <span class="n">1</span>'])
    })

    it.each(['json', 'jsonc', 'json5'])('reads a file that ends in .%s as JSON', (ending) => {
      expect(highlight(`settings.${ending}`, '{"a": true}')).toEqual([
        '{<span class="d">&quot;a&quot;</span>: <span class="n">true</span>}',
      ])
    })

    it.each(['yaml', 'yml'])('reads a file that ends in .%s as YAML', (ending) => {
      expect(highlight(`pipeline.${ending}`, 'a: yes')).toEqual([
        '<span class="d">a</span><span class="p">:</span> <span class="n">yes</span>',
      ])
    })

    it('reads a file that ends in .toml as TOML', () => {
      expect(highlight('Cargo.toml', '[package]')).toEqual(['<span class="k">[package]</span>'])
    })

    it.each(['md', 'markdown'])('reads a file that ends in .%s as Markdown', (ending) => {
      expect(highlight(`README.${ending}`, '# Use')).toEqual(['<span class="d"># Use</span>'])
    })

    it('reads the ending without regard to case', () => {
      expect(highlight('PARSE.TS', 'const a = 1')).toEqual(['<span class="k">const</span> a = <span class="n">1</span>'])
    })

    it('reads only the last ending of a name', () => {
      expect(highlight('parse.ts.txt', 'const a = 1')).toEqual(['const a = 1'])
    })

    it.each([
      ['a file with another ending', 'parse.rs'],
      ['a file without an ending', 'Makefile'],
      ['a file whose name is only an ending', '.ts'],
    ])('writes %s in one ink', (_what, name) => {
      expect(highlight(name, 'const a = 1 // one')).toEqual(['const a = 1 // one'])
    })
  })

  describe('by the size of the text', () => {
    it('colours a text of exactly the largest size', () => {
      expect(highlight('settings.toml', LINE.repeat(HIGHLIGHT_BYTES / LINE.length + 1).slice(0, HIGHLIGHT_BYTES))[0]).toBe(
        '<span class="d">a</span> <span class="p">=</span> <span class="n">1</span> <span class="c"># b</span>'
      )
    })

    it('writes a text one character past the largest size in one ink', () => {
      expect(highlight('settings.toml', LINE.repeat(HIGHLIGHT_BYTES / LINE.length + 1).slice(0, HIGHLIGHT_BYTES + 1))[0]).toBe('a = 1 # b')
    })

    it('escapes a text past the largest size all the same', () => {
      expect(highlight('page.ts', `<b>&</b>\n${'x'.repeat(HIGHLIGHT_BYTES)}`)[0]).toBe('&lt;b&gt;&amp;&lt;/b&gt;')
    })

    it('colours up to 262,144 characters', () => {
      expect(HIGHLIGHT_BYTES).toBe(262144)
    })
  })

  describe('by line', () => {
    it('writes one entry a line, without the line ends', () => {
      expect(highlight('notes.txt', 'one\ntwo\nthree')).toEqual(['one', 'two', 'three'])
    })

    it('writes no line after a text that ends with a line end', () => {
      expect(highlight('notes.txt', 'one\ntwo\n')).toEqual(['one', 'two'])
    })

    it('writes no line after a coloured text that ends with a line end', () => {
      expect(highlight('a.yml', 'a: 1\nb: 2\n')).toEqual([
        '<span class="d">a</span><span class="p">:</span> <span class="n">1</span>',
        '<span class="d">b</span><span class="p">:</span> <span class="n">2</span>',
      ])
    })

    it('keeps the empty lines a text ends with, but for the last', () => {
      expect(highlight('notes.txt', 'one\n\n\n')).toEqual(['one', '', ''])
    })

    it('keeps the empty lines inside a text', () => {
      expect(highlight('a.md', '# Use\n\ntext')).toEqual(['<span class="d"># Use</span>', '', 'text'])
    })

    it('writes an empty text as one empty line', () => {
      expect(highlight('notes.txt', '')).toEqual([''])
    })

    it('writes a text that is one line end as one empty line', () => {
      expect(highlight('a.ts', '\n')).toEqual([''])
    })

    it('leaves the carriage returns out of a text in one ink whose lines end with one and a line feed', () => {
      expect(highlight('notes.txt', 'one\r\ntwo\r\n')).toEqual(['one', 'two'])
    })

    it.each([
      [
        'code',
        'a.ts',
        'let a // one\r\nlet b\r\n',
        ['<span class="k">let</span> a <span class="c">// one</span>', '<span class="k">let</span> b'],
      ],
      ['JSON', 'a.json', '[1, // one\r\n2]\r\n', ['[<span class="n">1</span>, <span class="c">// one</span>', '<span class="n">2</span>]']],
      [
        'YAML',
        'a.yml',
        'a:\r\nb: text\r\n',
        [
          '<span class="d">a</span><span class="p">:</span>',
          '<span class="d">b</span><span class="p">:</span> <span class="s">text</span>',
        ],
      ],
      [
        'TOML',
        'a.toml',
        '[t] # c\r\na = 1\r\n',
        [
          '<span class="k">[t]</span> <span class="c"># c</span>',
          '<span class="d">a</span> <span class="p">=</span> <span class="n">1</span>',
        ],
      ],
      [
        'Markdown',
        'a.md',
        '# Use\r\n```\r\ncode\r\n',
        ['<span class="d"># Use</span>', '<span class="p">```</span>', '<span class="s">code</span>'],
      ],
    ])('leaves the carriage returns out of %s whose lines end with one and a line feed', (_what, name, text, lines) => {
      expect(highlight(name, text)).toEqual(lines)
    })
  })

  describe('what a file holds never becoming markup', () => {
    it.each([
      ['nothing in particular', 'a.ts', 'a <&> b', 'a &lt;&amp;&gt; b'],
      ['a keyword', 'a.yml', 'a: &<&>', '<span class="d">a</span><span class="p">:</span> <span class="k">&amp;&lt;&amp;&gt;</span>'],
      ['a quoted text', 'a.ts', `'<&>'`, '<span class="s">&#39;&lt;&amp;&gt;&#39;</span>'],
      ['a number', 'a.yml', 'a: 1<&>', '<span class="d">a</span><span class="p">:</span> <span class="n">1&lt;&amp;&gt;</span>'],
      ['a comment', 'a.ts', '// <&>', '<span class="c">// &lt;&amp;&gt;</span>'],
      ['a declared name', 'a.md', '# <&>', '<span class="d"># &lt;&amp;&gt;</span>'],
      ['punctuation', 'a.md', '```<&>', '<span class="p">```&lt;&amp;&gt;</span>'],
    ])('escapes the angle brackets and the ampersand of a piece that is %s', (_what, name, text, line) => {
      expect(highlight(name, text)).toEqual([line])
    })

    it.each(['parse.ts', 'settings.json', 'pipeline.yml', 'Cargo.toml', 'README.md', 'notes.txt'])(
      'writes no angle bracket and no bare ampersand of the text of %s',
      (name) => {
        expect(withoutPieces(highlight(name, MARKUP).join('\n'))).not.toMatch(/[<>]|&(?!(?:amp|lt|gt|quot|#39);)/)
      }
    )

    it('writes every character of the text, escaped, between the elements of its pieces', () => {
      expect(withoutPieces(highlight('parse.ts', 'if (a < b && c > d) e = "<f>"').join('\n'))).toBe(
        'if (a &lt; b &amp;&amp; c &gt; d) e = &quot;&lt;f&gt;&quot;'
      )
    })
  })
})
