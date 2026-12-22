import type { Kind } from './paint'
import { describe, expect, it } from '@hyperfrontend/testing'
import { paint } from './paint'
import { lexYaml } from './yaml'

// why: a lexer that read the rest of a line again for every anchor, quote or dash before it would not return from this many characters before the spec file's time limit, so each case on hostile input asserts what was read and reads no clock
const MANY = 4_000_000

/**
 * Reads YAML and writes it as lines, the way a file's page does.
 *
 * @param text - YAML.
 * @returns Its lines of HTML.
 */
function painted(text: string): string[] {
  return paint(text, lexYaml(text))
}

/**
 * Counts the pieces of one kind a text is read into.
 *
 * @param text - YAML.
 * @param kind - The kind to count.
 * @returns How many pieces are of that kind.
 */
function count(text: string, kind: Kind): number {
  return lexYaml(text).kinds.filter((each) => each === kind).length
}

describe('lexYaml', () => {
  it('reads a key, its number and a comment out of a line', () => {
    expect(painted('port: 8080 # local')).toEqual([
      '<span class="d">port</span><span class="p">:</span> <span class="n">8080</span> <span class="c"># local</span>',
    ])
  })

  it('reads an empty text into no piece', () => {
    expect(lexYaml('')).toEqual({ kinds: [], ends: [] })
  })

  describe('keys', () => {
    it('reads what comes before a colon and a space as a key', () => {
      expect(painted('name: widgets')).toEqual(['<span class="d">name</span><span class="p">:</span> <span class="s">widgets</span>'])
    })

    it('reads what comes before a colon at the end of its line as a key', () => {
      expect(painted('list:\n  inner:')).toEqual([
        '<span class="d">list</span><span class="p">:</span>',
        '  <span class="d">inner</span><span class="p">:</span>',
      ])
    })

    it('reads a key whose line ends with a carriage return and a line feed', () => {
      expect(painted('list:\r\nname: a\r\n')).toEqual([
        '<span class="d">list</span><span class="p">:</span>',
        '<span class="d">name</span><span class="p">:</span> <span class="s">a</span>',
        '',
      ])
    })

    it('reads a quoted key whole, with the colon it holds', () => {
      expect(painted(`"a: b": 1\n'c': 2`)).toEqual([
        '<span class="d">&quot;a: b&quot;</span><span class="p">:</span> <span class="n">1</span>',
        '<span class="d">&#39;c&#39;</span><span class="p">:</span> <span class="n">2</span>',
      ])
    })

    it('reads a colon that no space follows as part of a value', () => {
      expect(painted('key:value')).toEqual(['<span class="s">key:value</span>'])
    })

    it('reads only the first colon of a line as the end of its key', () => {
      expect(painted('url: http://one.test/a#b')).toEqual([
        '<span class="d">url</span><span class="p">:</span> <span class="s">http://one.test/a#b</span>',
      ])
    })

    it('reads no key in what a comment holds', () => {
      expect(painted('plain # a: b')).toEqual(['<span class="s">plain</span> <span class="c"># a: b</span>'])
    })
  })

  describe('values', () => {
    it.each(['true', 'False', 'NULL', 'yes', 'No', 'on', 'OFF', '~'])('reads the word %s as a value', (word) => {
      expect(painted(`a: ${word}`)).toEqual([`<span class="d">a</span><span class="p">:</span> <span class="n">${word}</span>`])
    })

    it.each(['8080', '-5', '1.5e3', '0x1f', '12:30', '2026-12-21'])('reads %s as a number', (number) => {
      expect(painted(`a: ${number}`)).toEqual([`<span class="d">a</span><span class="p">:</span> <span class="n">${number}</span>`])
    })

    it.each(['nope', '-', '-x', 'truely', 'v1'])('reads the plain value %s as a text', (plain) => {
      expect(painted(`a: ${plain}`)).toEqual([`<span class="d">a</span><span class="p">:</span> <span class="s">${plain}</span>`])
    })

    it('reads a plain value with its spaces, up to the comment after it', () => {
      expect(painted('a: one two  # three')).toEqual([
        '<span class="d">a</span><span class="p">:</span> <span class="s">one two </span> <span class="c"># three</span>',
      ])
    })

    it('reads quoted values, each to its closing quote', () => {
      expect(painted(`a: "one # two" 'three'`)).toEqual([
        '<span class="d">a</span><span class="p">:</span> <span class="s">&quot;one # two&quot;</span> <span class="s">&#39;three&#39;</span>',
      ])
    })

    it('ends a quoted value that is never closed at the end of its line', () => {
      expect(painted('a: "open\nb: 1')).toEqual([
        '<span class="d">a</span><span class="p">:</span> <span class="s">&quot;open</span>',
        '<span class="d">b</span><span class="p">:</span> <span class="n">1</span>',
      ])
    })

    it('reads an anchor, an alias and a tag as keywords and what follows them as the value', () => {
      expect(painted('a: &base *other !!str 5')).toEqual([
        '<span class="d">a</span><span class="p">:</span> <span class="k">&amp;base</span> <span class="k">*other</span> <span class="k">!!str</span> <span class="n">5</span>',
      ])
    })

    it('reads an anchor that ends its line', () => {
      expect(painted('a: &base\n  b: 1')).toEqual([
        '<span class="d">a</span><span class="p">:</span> <span class="k">&amp;base</span>',
        '  <span class="d">b</span><span class="p">:</span> <span class="n">1</span>',
      ])
    })

    it('reads a line without a key as a value', () => {
      expect(painted('just text\n42')).toEqual(['<span class="s">just text</span>', '<span class="n">42</span>'])
    })
  })

  describe('comments, documents and lists', () => {
    it('reads a line that starts with a number sign as a comment', () => {
      expect(painted('# top\n  # inner')).toEqual(['<span class="c"># top</span>', '  <span class="c"># inner</span>'])
    })

    it('reads no key in a comment that holds a colon', () => {
      expect(painted('# note: local\n  # port: 8080')).toEqual([
        '<span class="c"># note: local</span>',
        '  <span class="c"># port: 8080</span>',
      ])
    })

    it('reads no key in the comment after the dash of a list item', () => {
      expect(painted('- # note: local')).toEqual(['<span class="p">-</span> <span class="c"># note: local</span>'])
    })

    it('reads the marks that start and end a document as punctuation', () => {
      expect(painted('---\na: 1\n...')).toEqual([
        '<span class="p">---</span>',
        '<span class="d">a</span><span class="p">:</span> <span class="n">1</span>',
        '<span class="p">...</span>',
      ])
    })

    it('reads the dash of a list item as punctuation and what follows as the item', () => {
      expect(painted('- one\n- 2\n-\n- a: b')).toEqual([
        '<span class="p">-</span> <span class="s">one</span>',
        '<span class="p">-</span> <span class="n">2</span>',
        '<span class="p">-</span>',
        '<span class="p">-</span> <span class="d">a</span><span class="p">:</span> <span class="s">b</span>',
      ])
    })

    it('reads the dashes of a list in a list as punctuation', () => {
      expect(painted('- - nested')).toEqual(['<span class="p">- -</span> <span class="s">nested</span>'])
    })

    it('reads a dash that no space follows as part of a value', () => {
      expect(painted('-x: 1')).toEqual(['<span class="d">-x</span><span class="p">:</span> <span class="n">1</span>'])
    })
  })

  describe('blocks', () => {
    it('reads the lines a bar opens as a text, until one is indented no deeper than the key', () => {
      expect(painted('text: |\n  one\n  two: 2\nnext: 1')).toEqual([
        '<span class="d">text</span><span class="p">:</span> <span class="p">|</span>',
        '<span class="s">  one</span>',
        '<span class="s">  two: 2</span>',
        '<span class="d">next</span><span class="p">:</span> <span class="n">1</span>',
      ])
    })

    it('keeps an empty line inside a block in the block', () => {
      expect(painted('text: >\n  one\n\n  two\n')).toEqual([
        '<span class="d">text</span><span class="p">:</span> <span class="p">&gt;</span>',
        '<span class="s">  one</span>',
        '',
        '<span class="s">  two</span>',
        '',
      ])
    })

    it.each([
      ['|', '|'],
      ['>', '&gt;'],
      ['|-', '|-'],
      ['>+', '&gt;+'],
      ['|2', '|2'],
      ['>2-', '&gt;2-'],
      ['|+1', '|+1'],
    ])('reads %s as the opening of a block', (opening, shown) => {
      expect(painted(`a: ${opening}\n b: 1`)).toEqual([
        `<span class="d">a</span><span class="p">:</span> <span class="p">${shown}</span>`,
        '<span class="s"> b: 1</span>',
      ])
    })

    it('reads a comment after the opening of a block and the block after it', () => {
      expect(painted('a: | # note\n  text\nb: 1')).toEqual([
        '<span class="d">a</span><span class="p">:</span> <span class="p">|</span> <span class="c"># note</span>',
        '<span class="s">  text</span>',
        '<span class="d">b</span><span class="p">:</span> <span class="n">1</span>',
      ])
    })

    it('reads a block under a nested key against the indentation of that key', () => {
      expect(painted('a:\n  b: |\n    in\n  c: 1')).toEqual([
        '<span class="d">a</span><span class="p">:</span>',
        '  <span class="d">b</span><span class="p">:</span> <span class="p">|</span>',
        '<span class="s">    in</span>',
        '  <span class="d">c</span><span class="p">:</span> <span class="n">1</span>',
      ])
    })

    it('reads a value that only starts like the opening of a block as a text', () => {
      expect(painted('a: |x\n b: 1')).toEqual([
        '<span class="d">a</span><span class="p">:</span> <span class="s">|x</span>',
        ' <span class="d">b</span><span class="p">:</span> <span class="n">1</span>',
      ])
    })
  })

  describe('on hostile input', () => {
    it('reads every anchor of a line of them', () => {
      expect(count(`a: ${'&a '.repeat(MANY / 4)}`, 'k')).toBe(MANY / 4)
    })

    it('reads every anchor and alias of a chain of lines that each name the one before', () => {
      expect(count('a: &a *a\n'.repeat(MANY / 10), 'k')).toBe((MANY / 10) * 2)
    })

    it('reads a line of quotes as quoted texts end to end', () => {
      expect(lexYaml('"'.repeat(MANY))).toEqual({ kinds: ['', 's', ''], ends: [0, MANY, MANY + 1] })
    })

    it('reads a line of dashes as punctuation', () => {
      expect(lexYaml('- '.repeat(MANY / 2)).kinds).toEqual(['', 'p', ''])
    })

    it('reads one key on a line of colons', () => {
      expect(lexYaml(`a${': '.repeat(MANY / 2)}`).kinds).toEqual(['', 'd', 'p', '', 's', ''])
    })

    it('reads a key on every line of a text of lines that each open a block', () => {
      expect(count('a: |\n'.repeat(MANY / 5), 'd')).toBe(MANY / 5)
    })

    it('reads every line of one long block as a text', () => {
      expect(count(`a: |\n${' x\n'.repeat(MANY / 4)}`, 's')).toBe(MANY / 4)
    })

    it('reads a line of number signs as one comment', () => {
      expect(lexYaml(' #'.repeat(MANY / 2)).kinds).toEqual(['', 'c', ''])
    })

    it('reads every quoted value of a line of them', () => {
      expect(count(`a: ${'"b" '.repeat(MANY / 4)}`, 's')).toBe(MANY / 4)
    })
  })
})
