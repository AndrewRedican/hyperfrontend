import type { Kind } from './paint'
import { describe, expect, it } from '@hyperfrontend/testing'
import { paint } from './paint'
import { lexToml } from './toml'

// why: a lexer that read the rest of a line again for every bracket or quote before it would not return from this many characters before the spec file's time limit, so each case on hostile input asserts what was read and reads no clock
const MANY = 4_000_000

/**
 * Reads TOML and writes it as lines, the way a file's page does.
 *
 * @param text - TOML.
 * @returns Its lines of HTML.
 */
function painted(text: string): string[] {
  return paint(text, lexToml(text))
}

/**
 * Counts the pieces of one kind a text is read into.
 *
 * @param text - TOML.
 * @param kind - The kind to count.
 * @returns How many pieces are of that kind.
 */
function count(text: string, kind: Kind): number {
  return lexToml(text).kinds.filter((each) => each === kind).length
}

describe('lexToml', () => {
  it('reads a table and a member', () => {
    expect(painted('[server]\nport = 8080')).toEqual([
      '<span class="k">[server]</span>',
      '<span class="d">port</span> <span class="p">=</span> <span class="n">8080</span>',
    ])
  })

  it('reads an empty text into no piece', () => {
    expect(lexToml('')).toEqual({ kinds: [], ends: [] })
  })

  describe('tables', () => {
    it('reads the header of a table in a list of tables', () => {
      expect(painted('[[bin]]')).toEqual(['<span class="k">[[bin]]</span>'])
    })

    it('reads an indented header and the comment after it', () => {
      expect(painted('\t [a.b] # two')).toEqual(['\t <span class="k">[a.b]</span> <span class="c"># two</span>'])
    })

    it('reads a header that is never closed to the end of its line', () => {
      expect(painted('[open\nk = 1')).toEqual([
        '<span class="k">[open</span>',
        '<span class="d">k</span> <span class="p">=</span> <span class="n">1</span>',
      ])
    })

    it('reads a header to the last bracket that closes on its line', () => {
      expect(painted('[a."b]"] x')).toEqual(['<span class="k">[a.&quot;b]&quot;]</span> x'])
    })
  })

  describe('keys', () => {
    it('reads a key with dots as one key', () => {
      expect(painted('a.b.c = 1')).toEqual(['<span class="d">a.b.c</span> <span class="p">=</span> <span class="n">1</span>'])
    })

    it('reads a quoted key whole, with the equals sign it holds', () => {
      expect(painted('"a = b" = 1')).toEqual(['<span class="d">&quot;a = b&quot;</span> <span class="p">=</span> <span class="n">1</span>'])
    })

    it('reads a key indented with spaces and tabs, set off by tabs', () => {
      expect(painted(' \tk\t=\t1')).toEqual([' \t<span class="d">k</span>\t<span class="p">=</span>\t<span class="n">1</span>'])
    })

    it('reads a key that has no value yet', () => {
      expect(painted('k =')).toEqual(['<span class="d">k</span> <span class="p">=</span>'])
    })

    it('reads only the first equals sign of a line as the one after its key', () => {
      expect(painted('m = { n = 2 }')).toEqual(['<span class="d">m</span> <span class="p">=</span> { n = <span class="n">2</span> }'])
    })

    it('reads no key on a line without an equals sign', () => {
      expect(painted('no equals here')).toEqual(['no equals here'])
    })

    it('reads no key on a line whose equals sign is in a comment', () => {
      expect(painted('k # c = 1')).toEqual(['k <span class="c"># c = 1</span>'])
    })
  })

  describe('values', () => {
    it.each(['8080', '+2', '-1.5', '1_000', '0xff', '6.02e23', '1979-05-27T07:32:00Z', '07:32:00'])(
      'reads %s as a number or a date',
      (value) => {
        expect(painted(`k = ${value}`)).toEqual([`<span class="d">k</span> <span class="p">=</span> <span class="n">${value}</span>`])
      }
    )

    it.each(['true', 'false', 'inf', 'nan'])('reads the word %s as a value', (word) => {
      expect(painted(`k = ${word}`)).toEqual([`<span class="d">k</span> <span class="p">=</span> <span class="n">${word}</span>`])
    })

    it('leaves any other word alone', () => {
      expect(painted('k = maybe')).toEqual(['<span class="d">k</span> <span class="p">=</span> maybe'])
    })

    it('reads a text between double quotes and one between single quotes', () => {
      expect(painted(`k = ["a # b", 'c']`)).toEqual([
        '<span class="d">k</span> <span class="p">=</span> [<span class="s">&quot;a # b&quot;</span>, <span class="s">&#39;c&#39;</span>]',
      ])
    })

    it('ends a text that is never closed at the end of its line', () => {
      expect(painted('k = "open\nj = 1')).toEqual([
        '<span class="d">k</span> <span class="p">=</span> <span class="s">&quot;open</span>',
        '<span class="d">j</span> <span class="p">=</span> <span class="n">1</span>',
      ])
    })

    it('reads a comment after a value to the end of its line', () => {
      expect(painted('k = 1 # one "two"')).toEqual([
        '<span class="d">k</span> <span class="p">=</span> <span class="n">1</span> <span class="c"># one &quot;two&quot;</span>',
      ])
    })

    it('reads a line that starts with a number sign as a comment', () => {
      expect(painted('# only = comment')).toEqual(['<span class="c"># only = comment</span>'])
    })
  })

  describe('texts over several lines', () => {
    it('reads a text between three double quotes over the lines it spans, and what follows it', () => {
      expect(painted('text = """\none = 1\n  two""" # after\nn = 1')).toEqual([
        '<span class="d">text</span> <span class="p">=</span> <span class="s">&quot;&quot;&quot;</span>',
        '<span class="s">one = 1</span>',
        '<span class="s">  two&quot;&quot;&quot;</span> <span class="c"># after</span>',
        '<span class="d">n</span> <span class="p">=</span> <span class="n">1</span>',
      ])
    })

    it('reads a text between three single quotes, which three double quotes do not close', () => {
      expect(painted(`u = '''\n"""\n''' 3`)).toEqual([
        '<span class="d">u</span> <span class="p">=</span> <span class="s">&#39;&#39;&#39;</span>',
        '<span class="s">&quot;&quot;&quot;</span>',
        '<span class="s">&#39;&#39;&#39;</span> <span class="n">3</span>',
      ])
    })

    it('reads a text between three quotes that closes on its own line', () => {
      expect(painted(`t = '''a "b"''' c`)).toEqual([
        '<span class="d">t</span> <span class="p">=</span> <span class="s">&#39;&#39;&#39;a &quot;b&quot;&#39;&#39;&#39;</span> c',
      ])
    })

    it('reads a text between three quotes that is never closed to the end of the text', () => {
      expect(painted('t = """\n[a]\nk = 1')).toEqual([
        '<span class="d">t</span> <span class="p">=</span> <span class="s">&quot;&quot;&quot;</span>',
        '<span class="s">[a]</span>',
        '<span class="s">k = 1</span>',
      ])
    })
  })

  describe('on hostile input', () => {
    it('reads a line of opening brackets as one header', () => {
      expect(lexToml('['.repeat(MANY))).toEqual({ kinds: ['', 'k', ''], ends: [0, MANY, MANY + 1] })
    })

    it('reads a header on every line of a text of opening brackets', () => {
      expect(count('[\n'.repeat(MANY / 2), 'k')).toBe(MANY / 2)
    })

    it('reads a line of double quotes as texts end to end', () => {
      expect(lexToml('"'.repeat(MANY))).toEqual({ kinds: ['', 's', ''], ends: [0, MANY, MANY + 1] })
    })

    it('reads a line of three single and three double quotes in turn as texts end to end', () => {
      expect(lexToml(`'''"""`.repeat(MANY / 8))).toEqual({ kinds: ['', 's', ''], ends: [0, (MANY / 8) * 6, (MANY / 8) * 6 + 1] })
    })

    it('reads a key on every other line of a text of lines that each open a text over several', () => {
      expect(count('a = """\n'.repeat(MANY / 8), 'd')).toBe(MANY / 16)
    })

    it('reads every line after three quotes that never close as a text', () => {
      expect(count(`a = '''\n${'x\n'.repeat(MANY / 2)}`, 's')).toBe(MANY / 2 + 1)
    })

    it('reads one equals sign after the key on a line of them', () => {
      expect(lexToml(`a${'='.repeat(MANY)}`).kinds).toEqual(['', 'd', 'p', ''])
    })

    it('reads every text of a line of quoted texts', () => {
      expect(count(`a = [${'"b", '.repeat(MANY / 5)}]`, 's')).toBe(MANY / 5)
    })
  })
})
