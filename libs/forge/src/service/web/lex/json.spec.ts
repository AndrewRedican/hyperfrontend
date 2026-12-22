import { describe, expect, it } from '@hyperfrontend/testing'
import { lexJson } from './json'
import { paint } from './paint'

// why: a lexer that read the rest of the text again for every quote or bracket before it would not return from this many characters before the spec file's time limit, so each case on hostile input asserts what was read and reads no clock
const MANY = 4_000_000

/**
 * Reads JSON and writes it as lines, the way a file's page does.
 *
 * @param text - JSON, with or without comments.
 * @returns Its lines of HTML.
 */
function painted(text: string): string[] {
  return paint(text, lexJson(text))
}

describe('lexJson', () => {
  it('reads a member into the pieces its documentation shows', () => {
    expect(lexJson('{"a": 1}')).toEqual({ kinds: ['', 'd', '', 'n'], ends: [1, 4, 6, 7] })
  })

  it('reads an empty text into no piece', () => {
    expect(lexJson('')).toEqual({ kinds: [], ends: [] })
  })

  describe('keys and texts', () => {
    it('reads a quoted text before a colon as a key and any other as a text', () => {
      expect(painted('{"name": "widgets"}')).toEqual([
        '{<span class="d">&quot;name&quot;</span>: <span class="s">&quot;widgets&quot;</span>}',
      ])
    })

    it('reads a key whose colon follows it at once', () => {
      expect(painted('{"a":1}')).toEqual(['{<span class="d">&quot;a&quot;</span>:<span class="n">1</span>}'])
    })

    it('reads a key whose colon comes after spaces', () => {
      expect(painted('{"a" \t: "b"}')).toEqual(['{<span class="d">&quot;a&quot;</span> \t: <span class="s">&quot;b&quot;</span>}'])
    })

    it('reads a key whose colon is on the next line', () => {
      expect(painted('"a"\n: 1')).toEqual(['<span class="d">&quot;a&quot;</span>', ': <span class="n">1</span>'])
    })

    it('reads the texts of a list as texts', () => {
      expect(painted('["a", "b"]')).toEqual(['[<span class="s">&quot;a&quot;</span>, <span class="s">&quot;b&quot;</span>]'])
    })

    it('reads keys and texts between single quotes, as JSON5 writes them', () => {
      expect(painted(`{'a': 'b'}`)).toEqual(['{<span class="d">&#39;a&#39;</span>: <span class="s">&#39;b&#39;</span>}'])
    })

    it('reads a quote after a backslash as part of the text', () => {
      expect(painted('["a\\"b", 1]')).toEqual(['[<span class="s">&quot;a\\&quot;b&quot;</span>, <span class="n">1</span>]'])
    })

    it('ends a text that is never closed at the end of its line', () => {
      expect(painted('"open\n"a": 1')).toEqual([
        '<span class="s">&quot;open</span>',
        '<span class="d">&quot;a&quot;</span>: <span class="n">1</span>',
      ])
    })

    it('reads a colon inside a text as part of the text', () => {
      expect(painted('["a: b"]')).toEqual(['[<span class="s">&quot;a: b&quot;</span>]'])
    })
  })

  describe('values', () => {
    it.each(['0', '42', '-1', '1.5', '-1.5e+3', '2E-7', '0x1F'])('reads %s as one number', (number) => {
      expect(painted(`[${number}]`)).toEqual([`[<span class="n">${number}</span>]`])
    })

    it.each(['true', 'false', 'null'])('reads %s as a value', (word) => {
      expect(painted(`[${word}]`)).toEqual([`[<span class="n">${word}</span>]`])
    })

    it('leaves any other word alone', () => {
      expect(painted('[nil, True, nulls]')).toEqual(['[nil, True, nulls]'])
    })

    it('reads a hyphen that no digit follows as punctuation', () => {
      expect(painted('- -a')).toEqual(['- -a'])
    })
  })

  describe('comments', () => {
    it('reads a comment to the end of its line', () => {
      expect(painted('{\n  // one "two"\n  "a": 1\n}')).toEqual([
        '{',
        '  <span class="c">// one &quot;two&quot;</span>',
        '  <span class="d">&quot;a&quot;</span>: <span class="n">1</span>',
        '}',
      ])
    })

    it('reads a block comment to where it closes, over the lines it spans', () => {
      expect(painted('[1, /* two\n three */ 4]')).toEqual([
        '[<span class="n">1</span>, <span class="c">/* two</span>',
        '<span class="c"> three */</span> <span class="n">4</span>]',
      ])
    })

    it('reads a block comment that is never closed to the end of the text', () => {
      expect(painted('/* open\n"a": 1')).toEqual(['<span class="c">/* open</span>', '<span class="c">&quot;a&quot;: 1</span>'])
    })

    it('reads a slash that opens no comment as punctuation', () => {
      expect(painted('1 / 2')).toEqual(['<span class="n">1</span> / <span class="n">2</span>'])
    })
  })

  describe('on hostile input', () => {
    it('reads a text of quotes as quoted texts end to end', () => {
      expect(lexJson('"'.repeat(MANY))).toEqual({ kinds: ['', 's'], ends: [0, MANY] })
    })

    it('ends an unclosed quoted text on every line of a text of them', () => {
      expect(lexJson('"a\n'.repeat(MANY / 4)).kinds.filter((kind) => kind === 's')).toHaveLength(MANY / 4)
    })

    it('reads a quote and the spaces after it as one text', () => {
      expect(lexJson(`"${' '.repeat(MANY)}`)).toEqual({ kinds: ['', 's'], ends: [0, MANY + 1] })
    })

    it('looks once for the colon after a text that white space follows to the end', () => {
      expect(lexJson(`"a"${' \n'.repeat(MANY / 2)}`).kinds).toEqual(['', 's', ''])
    })

    it('reads a key for every text of a text of them that a line of spaces sets apart from its colon', () => {
      expect(lexJson('"a"    \n    :'.repeat(MANY / 16)).kinds.filter((kind) => kind === 'd')).toHaveLength(MANY / 16)
    })

    it('reads a text of opening brackets as nothing in particular', () => {
      expect(lexJson('[{'.repeat(MANY / 2)).kinds).toEqual([''])
    })

    it('reads a text of comment openings, none of them closed, as one comment', () => {
      expect(lexJson('/* '.repeat(MANY / 4))).toEqual({ kinds: ['', 'c'], ends: [0, (MANY / 4) * 3] })
    })

    it('reads a text of hyphens as nothing in particular', () => {
      expect(lexJson('-'.repeat(MANY)).kinds).toEqual([''])
    })

    it('reads a text of digits and signs as one number', () => {
      expect(lexJson('1e+'.repeat(MANY / 4))).toEqual({ kinds: ['', 'n'], ends: [0, (MANY / 4) * 3] })
    })
  })
})
