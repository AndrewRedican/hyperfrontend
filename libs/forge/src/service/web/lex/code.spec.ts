import { describe, expect, it } from '@hyperfrontend/testing'
import { lexCode } from './code'
import { paint } from './paint'

// why: a lexer that read the rest of the text again for every quote, backtick or slash before it would not return from this many characters before the spec file's time limit, so each case on hostile input asserts what was read and reads no clock
const MANY = 4_000_000

/**
 * Reads a source and writes it as lines, the way a file's page does.
 *
 * @param text - TypeScript or JavaScript.
 * @returns Its lines of HTML.
 */
function painted(text: string): string[] {
  return paint(text, lexCode(text))
}

/**
 * Counts the pieces of one kind a source is read into.
 *
 * @param text - TypeScript or JavaScript.
 * @param kind - The kind to count.
 * @returns How many pieces are of that kind.
 */
function count(text: string, kind: string): number {
  return lexCode(text).kinds.filter((each) => each === kind).length
}

describe('lexCode', () => {
  describe('names and keywords', () => {
    it('reads a keyword, a number and a comment out of a declaration', () => {
      expect(painted('const n = 1 // one')).toEqual([
        '<span class="k">const</span> n = <span class="n">1</span> <span class="c">// one</span>',
      ])
    })

    it('reads every keyword of a line and leaves the names it calls alone', () => {
      expect(painted('export default async () => await go(typeof x)')).toEqual([
        '<span class="k">export</span> <span class="k">default</span> <span class="k">async</span> () =&gt; <span class="k">await</span> go(<span class="k">typeof</span> x)',
      ])
    })

    it.each(['function', 'class', 'interface', 'type', 'enum', 'namespace'])('reads the name after %s as the one declared', (declarer) => {
      expect(painted(`${declarer} widget`)).toEqual([`<span class="k">${declarer}</span> <span class="d">widget</span>`])
    })

    it('reads no declared name once punctuation has followed the keyword', () => {
      expect(painted('function (a) {}')).toEqual(['<span class="k">function</span> (a) {}'])
    })

    it('reads a keyword after a declaring keyword as a keyword', () => {
      expect(painted('class extends Base')).toEqual([
        '<span class="k">class</span> <span class="k">extends</span> <span class="d">Base</span>',
      ])
    })

    it('reads a name that starts with a capital as a declared one', () => {
      expect(painted('new Map<string, Widget>()')).toEqual([
        '<span class="k">new</span> <span class="d">Map</span>&lt;string, <span class="d">Widget</span>&gt;()',
      ])
    })

    it('leaves a name in lower case alone', () => {
      expect(painted('let total = count')).toEqual(['<span class="k">let</span> total = count'])
    })

    it('reads a name with letters past ASCII, a dollar sign and an underscore as one name', () => {
      expect(painted('var café_$1')).toEqual(['<span class="k">var</span> café_$1'])
    })

    it('reads no keyword in a name that only starts with one', () => {
      expect(painted('constant newer')).toEqual(['constant newer'])
    })

    it('reads a keyword after a full stop as the name of a member', () => {
      expect(painted('entry.type.new')).toEqual(['entry.type.new'])
    })

    it('reads a keyword again once the member after a full stop is over', () => {
      expect(painted('a.of of')).toEqual(['a.of <span class="k">of</span>'])
    })

    it.each(['true', 'false', 'null', 'undefined', 'NaN', 'Infinity'])('reads %s as a value', (literal) => {
      expect(painted(`x = ${literal}`)).toEqual([`x = <span class="n">${literal}</span>`])
    })
  })

  describe('numbers', () => {
    it.each(['42', '0xff', '1_000', '1.5e3', '.5', '10n', '0b1010'])('reads %s as one number', (number) => {
      expect(painted(`x = ${number};`)).toEqual([`x = <span class="n">${number}</span>;`])
    })

    it('reads a full stop that no digit follows as no number', () => {
      expect(painted('a.b')).toEqual(['a.b'])
    })
  })

  describe('quoted texts', () => {
    it('reads a text between double quotes', () => {
      expect(painted('a = "one two"')).toEqual(['a = <span class="s">&quot;one two&quot;</span>'])
    })

    it('reads a text between single quotes, with the double quote it holds', () => {
      expect(painted(`a = 'say "x"'`)).toEqual(['a = <span class="s">&#39;say &quot;x&quot;&#39;</span>'])
    })

    it('reads a quote after a backslash as part of the text', () => {
      expect(painted('"a\\"b" + c')).toEqual(['<span class="s">&quot;a\\&quot;b&quot;</span> + c'])
    })

    it('ends a text that is never closed at the end of its line', () => {
      expect(painted('a = "one\nconst b')).toEqual(['a = <span class="s">&quot;one</span>', '<span class="k">const</span> b'])
    })

    it('reads no keyword and no comment inside a text', () => {
      expect(painted(`'const // x'`)).toEqual(['<span class="s">&#39;const // x&#39;</span>'])
    })
  })

  describe('templates', () => {
    it('reads a template as a text', () => {
      expect(painted('a = `one two`')).toEqual(['a = <span class="s">`one two`</span>'])
    })

    it('reads what a template interpolates as code', () => {
      expect(painted('`a ${new Map()} b`')).toEqual([
        '<span class="s">`a ${</span><span class="k">new</span> <span class="d">Map</span>()<span class="s">} b`</span>',
      ])
    })

    it('reads a template inside what a template interpolates', () => {
      expect(painted('`a ${`b ${c}`} d`')).toEqual(['<span class="s">`a ${`b ${</span>c<span class="s">}`} d`</span>'])
    })

    it('closes an interpolation only with the bracket that matches the one that opened it', () => {
      expect(painted('`${ { a: { b } } } c`')).toEqual(['<span class="s">`${</span> { a: { b } } <span class="s">} c`</span>'])
    })

    it('reads a template over two lines as a text on each', () => {
      expect(painted('`a\nb`')).toEqual(['<span class="s">`a</span>', '<span class="s">b`</span>'])
    })

    it('reads a template that is never closed to the end of the text', () => {
      expect(painted('`a\nconst b')).toEqual(['<span class="s">`a</span>', '<span class="s">const b</span>'])
    })

    it('reads a backtick after a backslash as part of the template', () => {
      expect(painted('`a\\`b` + c')).toEqual(['<span class="s">`a\\`b`</span> + c'])
    })

    it('reads a dollar sign that no bracket follows as part of the template', () => {
      expect(painted('`$5 $` + c')).toEqual(['<span class="s">`$5 $`</span> + c'])
    })

    it('reads a closing bracket outside any template as punctuation', () => {
      expect(painted('{ a } `b`')).toEqual(['{ a } <span class="s">`b`</span>'])
    })
  })

  describe('comments', () => {
    it('reads a comment to the end of its line', () => {
      expect(painted('a // b "c"\nd')).toEqual(['a <span class="c">// b &quot;c&quot;</span>', 'd'])
    })

    it('reads a block comment to where it closes', () => {
      expect(painted('a /* b */ c')).toEqual(['a <span class="c">/* b */</span> c'])
    })

    it('reads a block comment over two lines as a comment on each', () => {
      expect(painted('/** a\n * b */\nc')).toEqual(['<span class="c">/** a</span>', '<span class="c"> * b */</span>', 'c'])
    })

    it('reads a block comment that is never closed to the end of the text', () => {
      expect(painted('a /* b\nconst c')).toEqual(['a <span class="c">/* b</span>', '<span class="c">const c</span>'])
    })
  })

  describe('regular expressions', () => {
    it('reads a regular expression after an equals sign, with its flags', () => {
      expect(painted('const r = /a+b/gi;')).toEqual(['<span class="k">const</span> r = <span class="s">/a+b/gi</span>;'])
    })

    it('reads a slash inside a class or after a backslash as part of the expression', () => {
      expect(painted('r = /a\\/b[/\\]]c/.test(x)')).toEqual(['r = <span class="s">/a\\/b[/\\]]c/</span>.test(x)'])
    })

    it('reads a regular expression after an opening parenthesis', () => {
      expect(painted('x.replace(/a/g, y)')).toEqual(['x.replace(<span class="s">/a/g</span>, y)'])
    })

    it('reads a regular expression after a keyword', () => {
      expect(painted('return /a/.test(x)')).toEqual(['<span class="k">return</span> <span class="s">/a/</span>.test(x)'])
    })

    it.each([
      ['a name', 'a / b / c', 'a / b / c'],
      ['a number', '1 / 2 / b', '<span class="n">1</span> / <span class="n">2</span> / b'],
      ['a closing parenthesis', '(a) / 2 / b', '(a) / <span class="n">2</span> / b'],
      ['a closing square bracket', 'a[0] / 2 / b', 'a[<span class="n">0</span>] / <span class="n">2</span> / b'],
      ['a closing curly bracket', '} / 2 / b', '} / <span class="n">2</span> / b'],
      ['a quoted text', '"a" / 2 / b', '<span class="s">&quot;a&quot;</span> / <span class="n">2</span> / b'],
      ['a template', '`a` / 2 / b', '<span class="s">`a`</span> / <span class="n">2</span> / b'],
      ['a regular expression', '/a/ / 2 / b', '<span class="s">/a/</span> / <span class="n">2</span> / b'],
    ])('reads a slash after %s as a division', (_what, source, line) => {
      expect(painted(source)).toEqual([line])
    })

    it('reads a slash that nothing closes on its line as punctuation', () => {
      expect(painted('a = / b\nc = /d/')).toEqual(['a = / b', 'c = <span class="s">/d/</span>'])
    })

    it('reads no regular expression later on a line where a slash closed none', () => {
      expect(painted('a = /[b/ c / d\ne = /f/')).toEqual(['a = /[b/ c / d', 'e = <span class="s">/f/</span>'])
    })

    it('reads a slash that nothing closes before the text ends as punctuation', () => {
      expect(painted('a = /b')).toEqual(['a = /b'])
    })
  })

  describe('text that is no program', () => {
    it('cuts prose into pieces without failing', () => {
      expect(painted(`It's "fine" }} ]] )) — 3 of 4`)).toEqual([
        '<span class="d">It</span><span class="s">&#39;s &quot;fine&quot; }} ]] )) — 3 of 4</span>',
      ])
    })

    it('reads an empty text into no piece', () => {
      expect(lexCode('')).toEqual({ kinds: [], ends: [] })
    })
  })

  describe('on hostile input', () => {
    it('reads a text of quotes as quoted texts end to end', () => {
      expect(lexCode('"'.repeat(MANY))).toEqual({ kinds: ['', 's'], ends: [0, MANY] })
    })

    it('ends an unclosed quoted text on every line of a text of them', () => {
      expect(count('"a\n'.repeat(MANY / 4), 's')).toBe(MANY / 4)
    })

    it('reads a quote and the backslashes after it as one quoted text', () => {
      expect(lexCode(`"${'\\'.repeat(MANY)}`)).toEqual({ kinds: ['', 's'], ends: [0, MANY + 1] })
    })

    it('reads a text of backticks as templates end to end', () => {
      expect(lexCode('`'.repeat(MANY))).toEqual({ kinds: ['', 's'], ends: [0, MANY] })
    })

    it('reads a text of templates that each open an interpolation as templates end to end', () => {
      expect(lexCode('`${'.repeat(MANY / 4))).toEqual({ kinds: ['', 's'], ends: [0, (MANY / 4) * 3] })
    })

    it('reads a template of empty interpolations as one text', () => {
      expect(lexCode(`\`${'${}'.repeat(MANY / 4)}`)).toEqual({ kinds: ['', 's'], ends: [0, (MANY / 4) * 3 + 1] })
    })

    it('reads a text of opening brackets into no piece', () => {
      expect(lexCode('[{('.repeat(MANY / 4))).toEqual({ kinds: [], ends: [] })
    })

    it('reads a text of closing brackets into no piece', () => {
      expect(lexCode('}'.repeat(MANY))).toEqual({ kinds: [], ends: [] })
    })

    it('reads a text of comment openings, none of them closed, as one comment', () => {
      expect(lexCode('/* '.repeat(MANY / 4))).toEqual({ kinds: ['', 'c'], ends: [0, (MANY / 4) * 3] })
    })

    it('reads no regular expression on a line of slashes whose first opens a class that never closes', () => {
      expect(count(`=${'/['.repeat(MANY / 2)}`, 's')).toBe(0)
    })

    it('reads no regular expression on any line of a text of unclosed ones', () => {
      expect(count('=/[\n'.repeat(MANY / 4), 's')).toBe(0)
    })
  })
})
