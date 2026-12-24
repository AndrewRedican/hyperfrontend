import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { describe, expect, it } from '@hyperfrontend/testing'
import { DIFF_SHOWN_LINES, diffView } from './diff'
import { note } from './parts'

const LONGER = note('This diff is longer than what is shown: 10,000 lines or 1,048,576 bytes.')

// note: What Git writes above the first hunk of a file that changed: all four lines only repeat which file it is.
const HEAD = ['diff --git a/a.txt b/a.txt', 'index 83baae6..1c2f9d0 100644', '--- a/a.txt', '+++ b/a.txt']

// note: What Git writes above the hunk of a file that is new, and of one that is gone.
const ADDED = ['diff --git a/a.txt b/a.txt', 'new file mode 100644', 'index 0000000..1c2f9d0', '--- /dev/null', '+++ b/a.txt']
const DELETED = ['diff --git a/a.txt b/a.txt', 'deleted file mode 100644', 'index 83baae6..0000000', '--- a/a.txt', '+++ /dev/null']

// note: A diff of two files, each with one hunk.
const TWO = [
  ...HEAD,
  '@@ -1 +1 @@',
  '-old',
  '+new',
  'diff --git a/b.txt b/b.txt',
  'index 1c2f9d0..83baae6 100644',
  '--- a/b.txt',
  '+++ b/b.txt',
  '@@ -1 +1,2 @@',
  ' same',
  '+more',
]

/**
 * Writes a diff of the lines given, each ended by a line feed as `diff-tree` ends them.
 *
 * @param lines - The lines of the diff.
 * @returns The sections as HTML.
 */
function shown(...lines: string[]): string {
  return diffView({ text: lines.map((line) => `${line}\n`).join(''), cut: false })
}

/**
 * Reads the lines each section of a diff shows, as they are written.
 *
 * @param html - The sections.
 * @returns What is inside the `pre` of each file, in the order of the files.
 */
function parts(html: string): string[] {
  return from(html.matchAll(/<pre class="diff">(.*?)<\/pre>/g), (match) => match[1] as string)
}

/**
 * Reads what the heading of each section of a diff says.
 *
 * @param html - The sections.
 * @returns Per file its path as it is written, then the lines added and the lines removed.
 */
function headings(html: string): string[] {
  return from(
    html.matchAll(
      /<summary><span>([^<]*)<\/span><span class="counts"><span class="plus">([^<]*)<\/span> <span class="minus">([^<]*)<\/span><\/span><\/summary>/g
    ),
    (match) => `${match[1]} ${match[2]} ${match[3]}`
  )
}

/**
 * Writes the text of a diff that adds one file, as `diff-tree` writes it.
 *
 * @param count - How many lines the text has: a line that names the file, the start of its one hunk, and a line added for each of the rest.
 * @returns The diff, which ends with a line feed.
 */
function textOf(count: number): string {
  const added = from({ length: count - 2 }, (_, index) => `+line ${index + 1}`)
  return ['diff --git a/a.txt b/a.txt', `@@ -0,0 +1,${count - 2} @@`, ...added].map((line) => `${line}\n`).join('')
}

describe('diffView', () => {
  it('says that nothing changed for a diff without a file', () => {
    expect(diffView({ text: '', cut: false })).toBe(note('Nothing changed.'))
  })

  it('writes a file as a section that opens and closes: its path, how many lines it added and removed, and its lines', () => {
    expect(shown(...HEAD, '@@ -1,2 +1,2 @@', ' same', '-old', '+new')).toBe(
      '<details class="diff-file" open><summary><span>a.txt</span><span class="counts"><span class="plus">+1</span> <span class="minus">−1</span></span></summary><pre class="diff"><span class="hunk">@@ -1,2 +1,2 @@</span><span> same</span><span class="del">-old</span><span class="add">+new</span></pre></details>'
    )
  })

  describe('the lines above the first hunk of a file', () => {
    it('leaves out the ones that only repeat which file it is', () => {
      expect(parts(shown(...HEAD, '@@ -1 +1 @@', '+new'))).toEqual(['<span class="hunk">@@ -1 +1 @@</span><span class="add">+new</span>'])
    })

    it('keeps what they say of a new file', () => {
      expect(parts(shown(...ADDED, '@@ -0,0 +1 @@', '+new'))).toEqual([
        '<span class="meta">new file mode 100644</span><span class="hunk">@@ -0,0 +1 @@</span><span class="add">+new</span>',
      ])
    })

    it('keeps what they say of a deleted file', () => {
      expect(parts(shown(...DELETED, '@@ -1 +0,0 @@', '-old'))).toEqual([
        '<span class="meta">deleted file mode 100644</span><span class="hunk">@@ -1 +0,0 @@</span><span class="del">-old</span>',
      ])
    })

    it('keeps what they say of a file whose mode changed', () => {
      expect(parts(shown('diff --git a/run.sh b/run.sh', 'old mode 100644', 'new mode 100755'))).toEqual([
        '<span class="meta">old mode 100644</span><span class="meta">new mode 100755</span>',
      ])
    })

    it('keeps that a file is binary', () => {
      expect(
        parts(shown('diff --git a/logo.png b/logo.png', 'index 83baae6..1c2f9d0 100644', 'Binary files a/logo.png and b/logo.png differ'))
      ).toEqual(['<span class="meta">Binary files a/logo.png and b/logo.png differ</span>'])
    })

    it('counts none of them as a line added or removed', () => {
      expect(headings(shown(...DELETED, '@@ -1 +0,0 @@', '-old'))).toEqual(['a.txt +0 −1'])
    })
  })

  describe('the lines of a hunk', () => {
    it.each([
      ['a line added', '+new', '<span class="add">+new</span>'],
      ['a line removed', '-old', '<span class="del">-old</span>'],
      ['a line that did not change', ' same', '<span> same</span>'],
      ['a removed line whose text starts with two dashes', '--- a rule', '<span class="del">--- a rule</span>'],
      ['an added line whose text starts with two pluses', '+++ b/a.txt', '<span class="add">+++ b/a.txt</span>'],
      [
        'what Git says of a file without a last line feed',
        '\\ No newline at end of file',
        '<span class="meta">\\ No newline at end of file</span>',
      ],
      ['the start of another hunk', '@@ -9 +9 @@', '<span class="hunk">@@ -9 +9 @@</span>'],
    ])('marks %s', (_what, line, marked) => {
      expect(parts(shown(...HEAD, '@@ -1 +1 @@', line))).toEqual([`<span class="hunk">@@ -1 +1 @@</span>${marked}`])
    })

    it('counts the lines added and the lines removed, one whose text starts with two dashes among them', () => {
      expect(headings(shown(...HEAD, '@@ -1,3 +1,2 @@', '--- a rule', '-old', ' same', '+new', '\\ No newline at end of file'))).toEqual([
        'a.txt +1 −2',
      ])
    })

    it('escapes every line', () => {
      expect(parts(shown(...HEAD, '@@ -1 +1 @@ if (a < b)', ' "same" & more', '+<script>alert(1)</script>'))).toEqual([
        '<span class="hunk">@@ -1 +1 @@ if (a &lt; b)</span><span> &quot;same&quot; &amp; more</span><span class="add">+&lt;script&gt;alert(1)&lt;/script&gt;</span>',
      ])
    })
  })

  describe('a diff of several files', () => {
    it('writes a section for each file, under its own path and with its own counts', () => {
      expect(headings(shown(...TWO))).toEqual(['a.txt +1 −1', 'b.txt +1 −0'])
    })

    it('leaves out the lines that repeat a later file as it does those of the first, whatever they start with', () => {
      expect(parts(shown(...TWO))).toEqual([
        '<span class="hunk">@@ -1 +1 @@</span><span class="del">-old</span><span class="add">+new</span>',
        '<span class="hunk">@@ -1 +1,2 @@</span><span> same</span><span class="add">+more</span>',
      ])
    })

    it('opens the first twenty-five files and leaves the ones after them closed', () => {
      const many = from({ length: 26 }, (_, index) => [`diff --git a/f${index} b/f${index}`, '@@ -0,0 +1 @@', '+new']).flat()
      expect(from(shown(...many).matchAll(/<details class="diff-file"( open)?>/g), (match) => match[1] ?? ' closed').join('')).toBe(
        `${' open'.repeat(25)} closed`
      )
    })
  })

  describe('the path of a file', () => {
    it.each([
      ['in a directory, with a space in its name', 'docs/first steps.md', 'docs/first steps.md'],
      ['whose name holds a letter no ASCII has', 'résumé.md', 'résumé.md'],
      ['whose name holds what HTML cannot', 'a<b>&c.txt', 'a&lt;b&gt;&amp;c.txt'],
      ['whose name reads as the start of the other side', 'x b/x', 'x b/x'],
    ])('names a file %s', (_what, name, written) => {
      expect(shown(`diff --git a/${name} b/${name}`, '@@ -0,0 +1 @@', '+new')).toContain(`<summary><span>${written}</span>`)
    })

    // note: The first lines Git 2 writes for such names with path quoting off, copied from its output.
    it.each([
      ['a quote', String.raw`"a/say \"hi\".txt" "b/say \"hi\".txt"`, 'say &quot;hi&quot;.txt'],
      ['a backslash', String.raw`"a/back\\slash" "b/back\\slash"`, 'back\\slash'],
      ['a tab and a control character', String.raw`"a/tab\tand\001bell" "b/tab\tand\001bell"`, 'tab\tand\u0001bell'],
      ['a letter no ASCII has beside a byte Git writes in octal', String.raw`"a/café \177" "b/café \177"`, 'café \u007f'],
      ['a letter no ASCII has that Git writes in octal', String.raw`"a/caf\303\251" "b/caf\303\251"`, 'café'],
      ['an escape Git does not write', String.raw`"a/odd\q" "b/odd\q"`, 'oddq'],
    ])('names a file whose name holds %s, which Git writes between quotes', (_what, names, written) => {
      expect(shown(`diff --git ${names}`, '@@ -0,0 +1 @@', '+new')).toContain(`<summary><span>${written}</span>`)
    })
  })

  it('shows nothing of what stands above the first file', () => {
    expect(shown('c'.repeat(40), ...HEAD, '@@ -1 +1 @@', '+new')).toBe(shown(...HEAD, '@@ -1 +1 @@', '+new'))
  })

  it('reads a diff whose lines end in a carriage return and a line feed as it reads any other', () => {
    expect(diffView({ text: [...HEAD, '@@ -1 +1 @@', '+new', ''].join('\r\n'), cut: false })).toBe(shown(...HEAD, '@@ -1 +1 @@', '+new'))
  })

  it('reads a diff that was cut inside its last line as far as it goes', () => {
    expect(parts(diffView({ text: [...HEAD, '@@ -1 +1,2 @@', '+new', '+cut he'].join('\n'), cut: true }))).toEqual([
      '<span class="hunk">@@ -1 +1,2 @@</span><span class="add">+new</span><span class="add">+cut he</span>',
    ])
  })

  describe('a long diff', () => {
    it('opens a file of four hundred lines', () => {
      expect(diffView({ text: textOf(401), cut: false })).toContain('<details class="diff-file" open>')
    })

    it('leaves a file of one line more closed until it is asked for', () => {
      expect(diffView({ text: textOf(402), cut: false })).toContain('<details class="diff-file"><summary>')
    })

    it('shows every line of a diff of as many lines as it shows', () => {
      expect(diffView({ text: textOf(DIFF_SHOWN_LINES), cut: false })).toContain(
        `<span class="add">+line ${DIFF_SHOWN_LINES - 2}</span></pre>`
      )
    })

    it('says nothing of more of a diff of as many lines as it shows', () => {
      expect(diffView({ text: textOf(DIFF_SHOWN_LINES), cut: false })).not.toContain('longer than what is shown')
    })

    it('leaves out the lines past the most it shows', () => {
      expect(headings(diffView({ text: textOf(DIFF_SHOWN_LINES + 1), cut: false }))).toEqual([`a.txt +${DIFF_SHOWN_LINES - 2} −0`])
    })

    it('says after the files that a diff of more lines is longer than what is shown', () => {
      const view = diffView({ text: textOf(DIFF_SHOWN_LINES + 1), cut: false })
      expect(view.slice(view.lastIndexOf('</pre>'))).toBe(`</pre></details>${LONGER}`)
    })

    it('says after the files that a diff cut at its most bytes is longer than what is shown', () => {
      expect(diffView({ text: textOf(4), cut: true })).toBe(`${diffView({ text: textOf(4), cut: false })}${LONGER}`)
    })
  })
})
