import type { Kind } from './paint'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { describe, expect, it } from '@hyperfrontend/testing'
import { lexMarkdown } from './markdown'
import { paint } from './paint'

// why: a lexer that read the rest of a line again for every backtick or bracket before it would not return from this many characters before the spec file's time limit, so each case on hostile input asserts what was read and reads no clock
const MANY = 4_000_000

// note: How many runs of backticks, each one shorter than the one before it, fill a line of about that many characters.
const RUNS = 2_800

/**
 * Reads Markdown's source and writes it as lines, the way a file's page does.
 *
 * @param text - Markdown.
 * @returns Its lines of HTML.
 */
function painted(text: string): string[] {
  return paint(text, lexMarkdown(text))
}

/**
 * Counts the pieces of one kind a text is read into.
 *
 * @param text - Markdown.
 * @param kind - The kind to count.
 * @returns How many pieces are of that kind.
 */
function count(text: string, kind: Kind): number {
  return lexMarkdown(text).kinds.filter((each) => each === kind).length
}

describe('lexMarkdown', () => {
  it('reads a heading and a list item with code', () => {
    expect(painted('# Use\n- run `x`')).toEqual(['<span class="d"># Use</span>', '<span class="p">-</span> run <span class="s">`x`</span>'])
  })

  it('reads an empty text into no piece', () => {
    expect(lexMarkdown('')).toEqual({ kinds: [], ends: [] })
  })

  describe('headings', () => {
    it.each(['# One', '## Two', '###### Six', '#', '###'])('reads the line %s as a heading', (line) => {
      expect(painted(line)).toEqual([`<span class="d">${line}</span>`])
    })

    it('reads a heading indented by up to three spaces', () => {
      expect(painted('   # In')).toEqual(['   <span class="d"># In</span>'])
    })

    it.each([
      ['more than six number signs', '####### Seven'],
      ['no space after its number signs', '#no'],
      ['four spaces before its number sign', '    # Code'],
    ])('reads a line with %s as no heading', (_what, line) => {
      expect(painted(line)).toEqual([line])
    })
  })

  describe('fenced code', () => {
    it('reads the fences as punctuation and the lines between them as a text', () => {
      expect(painted('```ts\nconst a = 1\n# no heading\n```\nafter')).toEqual([
        '<span class="p">```ts</span>',
        '<span class="s">const a = 1</span>',
        '<span class="s"># no heading</span>',
        '<span class="p">```</span>',
        'after',
      ])
    })

    it('reads a fence of tildes, which a fence of backticks does not close', () => {
      expect(painted('~~~\n```\n~~~\ntext')).toEqual([
        '<span class="p">~~~</span>',
        '<span class="s">```</span>',
        '<span class="p">~~~</span>',
        'text',
      ])
    })

    it('closes a fence only with one at least as long', () => {
      expect(painted('````\n```\n`````\ntext')).toEqual([
        '<span class="p">````</span>',
        '<span class="s">```</span>',
        '<span class="p">`````</span>',
        'text',
      ])
    })

    it('closes a fence with one that only spaces follow', () => {
      expect(painted('```\ncode\n```  \ntext')).toEqual([
        '<span class="p">```</span>',
        '<span class="s">code</span>',
        '<span class="p">```  </span>',
        'text',
      ])
    })

    it('reads a fence that anything but spaces follows as a line of the code', () => {
      expect(painted('```\n``` js\n```')).toEqual([
        '<span class="p">```</span>',
        '<span class="s">``` js</span>',
        '<span class="p">```</span>',
      ])
    })

    it('keeps an empty line inside a fence in the code', () => {
      expect(painted('```\na\n\nb\n```')).toEqual([
        '<span class="p">```</span>',
        '<span class="s">a</span>',
        '',
        '<span class="s">b</span>',
        '<span class="p">```</span>',
      ])
    })

    it('reads code under a fence that is never closed to the end of the text', () => {
      expect(painted('```\n# open\n- item')).toEqual([
        '<span class="p">```</span>',
        '<span class="s"># open</span>',
        '<span class="s">- item</span>',
      ])
    })

    it('reads two backticks at the start of a line as no fence', () => {
      expect(painted('``a``\n# Use')).toEqual(['<span class="s">``a``</span>', '<span class="d"># Use</span>'])
    })
  })

  describe('lists and quotations', () => {
    it.each([
      ['-', '-'],
      ['*', '*'],
      ['+', '+'],
      ['1.', '1.'],
      ['12)', '12)'],
      ['>', '&gt;'],
    ])('reads the marker %s as punctuation', (marker, shown) => {
      expect(painted(`${marker} item`)).toEqual([`<span class="p">${shown}</span> item`])
    })

    it('reads the marker of a quotation that no space follows', () => {
      expect(painted('>quoted')).toEqual(['<span class="p">&gt;</span>quoted'])
    })

    it.each(['-no', '*no*', '+1', '3.no', '4)x', '1986', '4x', '1986.'])('reads no marker on the line %s', (line) => {
      expect(painted(line)).toEqual([line])
    })

    it('reads no heading after the marker of a quotation', () => {
      expect(painted('> # Use')).toEqual(['<span class="p">&gt;</span> # Use'])
    })
  })

  describe('code between backticks', () => {
    it('reads code between two backticks on a line', () => {
      expect(painted('run `npm test` twice')).toEqual(['run <span class="s">`npm test`</span> twice'])
    })

    it('closes code only with a run of backticks as long as the one that opened it', () => {
      expect(painted('a `` b ` c `` d')).toEqual(['a <span class="s">`` b ` c ``</span> d'])
    })

    it('reads a backtick that nothing closes on its line as nothing in particular', () => {
      expect(painted('a `b\nc` d')).toEqual(['a `b', 'c` d'])
    })

    it('looks for nothing to close a run of more than eight backticks', () => {
      expect(painted('a ````````` b ````````` c')).toEqual(['a ````````` b ````````` c'])
    })

    it('reads code between runs of eight backticks', () => {
      expect(painted('a ```````` b ```````` c')).toEqual(['a <span class="s">```````` b ````````</span> c'])
    })
  })

  describe('links', () => {
    it('reads the target of a link as a text', () => {
      expect(painted('see [docs](https://one.test/a) and [b](c)')).toEqual([
        'see [docs]<span class="s">(https://one.test/a)</span> and [b]<span class="s">(c)</span>',
      ])
    })

    it('reads a target that nothing closes on its line as nothing in particular, and looks for no other after it', () => {
      expect(painted('[a](b [c](d\n[e](f)')).toEqual(['[a](b [c](d', '[e]<span class="s">(f)</span>'])
    })

    it('reads a bracket that no parenthesis follows as nothing in particular', () => {
      expect(painted('[x] (y)')).toEqual(['[x] (y)'])
    })
  })

  describe('comments', () => {
    it('reads a comment to where it closes', () => {
      expect(painted('a <!-- b `c` --> `d`')).toEqual(['a <span class="c">&lt;!-- b `c` --&gt;</span> <span class="s">`d`</span>'])
    })

    it('reads a comment over the lines it spans, whatever they would otherwise be', () => {
      expect(painted('<!-- one\n# two\n```\nend --> `yes`')).toEqual([
        '<span class="c">&lt;!-- one</span>',
        '<span class="c"># two</span>',
        '<span class="c">```</span>',
        '<span class="c">end --&gt;</span> <span class="s">`yes`</span>',
      ])
    })

    it('reads a comment that is never closed to the end of the text', () => {
      expect(painted('a <!-- b\n- c')).toEqual(['a <span class="c">&lt;!-- b</span>', '<span class="c">- c</span>'])
    })
  })

  describe('on hostile input', () => {
    it('reads a line of backticks as one fence', () => {
      expect(lexMarkdown('`'.repeat(MANY))).toEqual({ kinds: ['', 'p', ''], ends: [0, MANY, MANY + 1] })
    })

    it('reads code between every two of a line of single backticks', () => {
      expect(count(`a${' `'.repeat(MANY / 2)}`, 's')).toBe(MANY / 4)
    })

    it('reads no code on a line of runs of nine backticks', () => {
      expect(count(`a${' `````````'.repeat(MANY / 10)}`, 's')).toBe(0)
    })

    it('reads no code on a line of runs of backticks that are each shorter than the one before, so that nothing closes any', () => {
      expect(count(`a ${from({ length: RUNS }, (_, index) => '`'.repeat(RUNS - index)).join(' ')}`, 's')).toBe(0)
    })

    it('reads no target on a line of link openings that nothing closes', () => {
      expect(count(`a${']('.repeat(MANY / 2)}`, 's')).toBe(0)
    })

    it('reads every target of a line of links', () => {
      expect(count('[a](b) '.repeat(MANY / 8), 's')).toBe(MANY / 8)
    })

    it('reads a line of comment openings as one comment', () => {
      expect(lexMarkdown('<!--'.repeat(MANY / 4))).toEqual({ kinds: ['', 'c', ''], ends: [0, MANY, MANY + 1] })
    })

    it('reads every line after a comment that is never closed as a comment', () => {
      expect(count('<!--\n'.repeat(MANY / 5), 'c')).toBe(MANY / 5)
    })

    it('reads a line of number signs as no heading', () => {
      expect(lexMarkdown('#'.repeat(MANY)).kinds).toEqual([''])
    })

    it('reads every line under a fence that is never closed as code', () => {
      expect(count(`\`\`\`\n${'x\n'.repeat(MANY / 2)}`, 's')).toBe(MANY / 2)
    })
  })
})
