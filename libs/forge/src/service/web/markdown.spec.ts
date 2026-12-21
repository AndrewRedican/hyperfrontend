import type { ReadmeNode } from './markdown'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { describe, expect, it } from '@hyperfrontend/testing'
import { README_MOST_BYTES, README_MOST_DEPTH, README_MOST_NODES, renderReadme } from './markdown'

// note: Markup that would run a script if a page ever wrote it as markup.
const HOSTILE = '<img src=x onerror=alert(1)>'

/**
 * Builds a leaf that holds text.
 *
 * @param value - What it holds.
 * @returns A node of the kind `text`.
 */
function text(value: string): ReadmeNode {
  return { kind: 'text', value }
}

/**
 * Builds a root over some nodes.
 *
 * @param children - The nodes below the root.
 * @returns The tree.
 */
function root(...children: ReadmeNode[]): ReadmeNode {
  return { kind: 'root', children }
}

/**
 * Renders some nodes below a root and reads the parts.
 *
 * @param children - The nodes below the root.
 * @returns The rendered parts.
 */
function parts(...children: ReadmeNode[]): readonly unknown[] {
  return renderReadme(root(...children)).parts
}

/**
 * Builds a chain of nodes, each the only child of the one above.
 *
 * @param depth - How many nodes the chain holds.
 * @returns The top of the chain.
 */
function chain(depth: number): ReadmeNode {
  let node: ReadmeNode = text('deep')
  for (let level = 1; level < depth; level++) node = { kind: 'emphasis', children: [node] }
  return node
}

describe('renderReadme', () => {
  it.each([
    ['a paragraph', { kind: 'paragraph', children: [text('a')] }, '<p>a</p>'],
    ['a quotation', { kind: 'blockquote', children: [text('a')] }, '<blockquote>a</blockquote>'],
    ['emphasis', { kind: 'emphasis', children: [text('a')] }, '<em>a</em>'],
    ['strong text', { kind: 'strong', children: [text('a')] }, '<strong>a</strong>'],
    ['deleted text', { kind: 'delete', children: [text('a')] }, '<del>a</del>'],
    ['a break', { kind: 'break' }, '<br>'],
    ['a thematic break', { kind: 'thematicBreak' }, '<hr>'],
    ['inline code', { kind: 'inlineCode', value: '<b>' }, '<code>&lt;b&gt;</code>'],
    ['a code block, its language ignored', { kind: 'code', value: 'a && b', lang: 'ts' }, '<pre><code>a &amp;&amp; b</code></pre>'],
    ['a heading by its depth', { kind: 'heading', depth: 3, children: [text('a')] }, '<h3>a</h3>'],
    ['a heading of no level as its children', { kind: 'heading', depth: 7, children: [text('a')] }, 'a'],
    ['a heading whose depth is no number as its children', { kind: 'heading', depth: '1 onclick=x', children: [text('a')] }, 'a'],
    ['a bulleted list', { kind: 'list', children: [{ kind: 'listItem', children: [text('a')] }] }, '<ul><li>a</li></ul>'],
    [
      'a numbered list from its start',
      { kind: 'list', ordered: true, start: 4, children: [{ kind: 'listItem', children: [text('a')] }] },
      '<ol start="4"><li>a</li></ol>',
    ],
    ['a numbered list without a start', { kind: 'list', ordered: true, children: [] }, '<ol></ol>'],
    ['a bulleted list whose start is ignored', { kind: 'list', start: 4, children: [] }, '<ul></ul>'],
    ['a numbered list whose start is no integer', { kind: 'list', ordered: true, start: '4"', children: [] }, '<ol></ol>'],
    [
      'a done task with a box that says so',
      { kind: 'listItem', checked: true, children: [text('a')] },
      '<li class="task"><span class="box done" role="img" aria-label="Done"></span>a</li>',
    ],
    [
      'an open task with a box that says so',
      { kind: 'listItem', checked: false, children: [text('a')] },
      '<li class="task"><span class="box" role="img" aria-label="Not done"></span>a</li>',
    ],
    [
      'an item that is no task, as a parser marks it, as an ordinary item',
      { kind: 'listItem', checked: null, children: [text('a')] },
      '<li>a</li>',
    ],
    ['an item whose state is no boolean as an ordinary item', { kind: 'listItem', checked: 'x', children: [text('a')] }, '<li>a</li>'],
    ['a footnote reference as text', { kind: 'footnoteReference', identifier: '1<' }, '[^1&lt;]'],
    ['a definition as nothing', { kind: 'definition', identifier: 'a', url: 'https://example.com' }, ''],
    ['an unknown kind with children as its children', { kind: 'directive', children: [text('a')] }, 'a'],
    ['an unknown kind without children as its escaped value', { kind: 'yaml', value: '<a>' }, '&lt;a&gt;'],
    ['an unknown kind with neither as nothing', { kind: 'mystery' }, ''],
    ['a text whose value is no string as nothing', { kind: 'text', value: 7 }, ''],
  ])('writes %s', (_name, node, html) => {
    expect(parts(node as unknown as ReadmeNode).join('')).toBe(html)
  })

  it('escapes every text', () => {
    expect(parts(text(`<script>&"'`))).toEqual(['&lt;script&gt;&amp;&quot;&#39;'])
  })

  it('writes a task list as a list whose items each start with their box', () => {
    expect(
      parts({
        kind: 'list',
        children: [
          { kind: 'listItem', checked: true, children: [{ kind: 'paragraph', children: [text('ship')] }] },
          { kind: 'listItem', checked: false, children: [{ kind: 'paragraph', children: [text('rest')] }] },
          { kind: 'listItem', children: [{ kind: 'paragraph', children: [text('note')] }] },
        ],
      })
    ).toEqual([
      '<ul><li class="task"><span class="box done" role="img" aria-label="Done"></span><p>ship</p></li>' +
        '<li class="task"><span class="box" role="img" aria-label="Not done"></span><p>rest</p></li>' +
        '<li><p>note</p></li></ul>',
    ])
  })

  it('writes markup as text wherever a README holds it as text', () => {
    // note: A node as a parser answers one, with a member the renderer never reads.
    const fenced = { kind: 'code', value: HOSTILE, lang: HOSTILE }
    const rendered = renderReadme(
      root(
        text(HOSTILE),
        { kind: 'inlineCode', value: HOSTILE },
        fenced,
        { kind: 'footnoteReference', identifier: HOSTILE },
        { kind: 'footnoteDefinition', identifier: HOSTILE, children: [] },
        { kind: 'yaml', value: HOSTILE },
        { kind: 'image', url: 'https://example.com/a.png', alt: HOSTILE },
        { kind: 'image', url: 'logo.png', alt: HOSTILE },
        { kind: 'link', url: 'docs/guide.md', children: [text(HOSTILE)] }
      )
    )
    const written = rendered.parts.map((part) => (typeof part === 'string' ? part : part.inner)).join('')
    expect({ raw: written.includes('<img'), escaped: written.split('&lt;img src=x onerror=alert(1)&gt;').length - 1 }).toEqual({
      raw: false,
      escaped: 9,
    })
  })

  it('writes a footnote definition as one paragraph that starts with its label', () => {
    expect(
      parts({
        kind: 'footnoteDefinition',
        identifier: 'n',
        children: [
          { kind: 'paragraph', children: [text('first')] },
          { kind: 'code', value: 'x' },
        ],
      })
    ).toEqual(['<p>[^n] first <pre><code>x</code></pre></p>'])
  })

  it('writes a table with a header row and a class per aligned column', () => {
    const row = (...cells: string[]): ReadmeNode => ({
      kind: 'tableRow',
      children: cells.map((cell) => ({ kind: 'tableCell', children: [text(cell)] })),
    })
    expect(
      parts({ kind: 'table', align: ['left', 'center', 'right', null], children: [row('a', 'b', 'c', 'd'), row('1', '2', '3', '4')] })
    ).toEqual([
      '<table><tr><th class="a-l">a</th><th class="a-c">b</th><th class="a-r">c</th><th>d</th></tr>' +
        '<tr><td class="a-l">1</td><td class="a-c">2</td><td class="a-r">3</td><td>4</td></tr></table>',
    ])
  })

  it('writes a table without alignments', () => {
    expect(parts({ kind: 'table', children: [{ kind: 'tableRow', children: [{ kind: 'tableCell', children: [text('a')] }] }] })).toEqual([
      '<table><tr><th>a</th></tr></table>',
    ])
  })

  it.each([
    ['https', 'https://example.com/a?b=1&c=2', '<a href="https://example.com/a?b=1&amp;c=2" rel="nofollow noopener noreferrer">t</a>'],
    ['http in any case', 'HTTP://example.com', '<a href="HTTP://example.com" rel="nofollow noopener noreferrer">t</a>'],
    ['mailto', 'mailto:a@example.com', '<a href="mailto:a@example.com" rel="nofollow noopener noreferrer">t</a>'],
    ['a fragment', '#usage', '<a href="#usage">t</a>'],
    [
      'an address with a quote, which stays inside its attribute',
      'https://example.com/"onmouseover="alert(1)',
      '<a href="https://example.com/&quot;onmouseover=&quot;alert(1)" rel="nofollow noopener noreferrer">t</a>',
    ],
    ['a fragment with markup, which stays inside its attribute', '#"><script>', '<a href="#&quot;&gt;&lt;script&gt;">t</a>'],
  ])('writes a link to %s as a link', (_name, url, html) => {
    expect(parts({ kind: 'link', url, children: [text('t')] })).toEqual([html])
  })

  it.each([
    ['a script scheme', 'javascript:alert(1)'],
    ['a script scheme in capitals', 'JAVASCRIPT:alert(1)'],
    ['a script scheme in mixed case', 'JaVaScRiPt:alert(1)'],
    ['a script scheme with no script after it', 'javascript:'],
    ['another script scheme', 'vbscript:msgbox(1)'],
    ['a data scheme', 'data:text/html,x'],
    ['a file scheme', 'file:///etc/passwd'],
    ['no target', ''],
    ['a target that is no string', 7],
  ])('writes a link to %s as its text alone', (_name, url) => {
    expect(parts({ kind: 'link', url, children: [text('t')] } as unknown as ReadmeNode)).toEqual(['t'])
  })

  it.each([
    ['a reference whose definition is a script', { kind: 'linkReference', identifier: 'run', children: [text('t')] }, ['t']],
    ['a picture whose target is a script', { kind: 'image', url: 'javascript:alert(1)', alt: 'alt' }, ['alt']],
    ['a picture reference whose definition is a script', { kind: 'imageReference', identifier: 'run', alt: 'alt' }, ['alt']],
    [
      'a link to a script around a picture',
      { kind: 'link', url: 'javascript:alert(1)', children: [{ kind: 'image', url: 'logo.png', alt: 'alt' }] },
      [{ target: 'logo.png', as: 'img', inner: 'alt' }],
    ],
  ])('writes %s without an address', (_name, node, expected) => {
    expect(parts({ kind: 'definition', identifier: 'run', url: 'javascript:alert(1)' }, node)).toEqual(expected)
  })

  it.each([
    ['behind a space', ' javascript:alert(1)'],
    ['broken by a tab', 'java\tscript:alert(1)'],
    ['broken by a line end', 'java\nscript:alert(1)'],
  ])('leaves a script scheme %s to the page as a path in the repository, never as an address', (_name, url) => {
    expect(parts({ kind: 'link', url, children: [text('t')] })).toEqual([{ target: url, as: 'a', inner: 't' }])
  })

  it('leaves a relative link for the page to resolve, its content escaped', () => {
    expect(parts({ kind: 'link', url: '../docs/a b.md#top', children: [{ kind: 'strong', children: [text('<t>')] }] })).toEqual([
      { target: '../docs/a b.md#top', as: 'a', inner: '<strong>&lt;t&gt;</strong>' },
    ])
  })

  it('writes a reference through its definition, wherever the definition sits', () => {
    expect(
      parts(
        { kind: 'linkReference', identifier: 'docs', children: [text('t')] },
        { kind: 'blockquote', children: [{ kind: 'definition', identifier: 'docs', url: 'https://example.com' }] }
      )
    ).toEqual(['<a href="https://example.com" rel="nofollow noopener noreferrer">t</a><blockquote></blockquote>'])
  })

  it('takes the first definition of a label', () => {
    expect(
      parts(
        { kind: 'definition', identifier: 'a', url: '#first' },
        { kind: 'definition', identifier: 'a', url: '#second' },
        { kind: 'linkReference', identifier: 'a', children: [text('t')] }
      )
    ).toEqual(['<a href="#first">t</a>'])
  })

  it.each([
    ['a label nothing defines', { kind: 'linkReference', identifier: 'gone', children: [text('t')] }],
    ['no label', { kind: 'linkReference', children: [text('t')] }],
    ['a definition without a target', { kind: 'linkReference', identifier: 'bare', children: [text('t')] }],
  ])('writes a reference with %s as its text alone', (_name, node) => {
    expect(parts({ kind: 'definition', identifier: 'bare' }, { kind: 'definition', url: '#unlabelled' }, node)).toEqual(['t'])
  })

  it.each(['logo.png', 'a/b.JPG', 'c.jpeg', 'd.gif', 'e.webp?raw=1'])('leaves the relative picture %s for the page to resolve', (url) => {
    expect(parts({ kind: 'image', url, alt: 'A "logo"' })).toEqual([{ target: url, as: 'img', inner: 'A &quot;logo&quot;' }])
  })

  it.each([
    [
      'a picture on another host',
      'https://example.com/a.png',
      ['<a href="https://example.com/a.png" rel="nofollow noopener noreferrer">alt</a>'],
    ],
    ['a relative file that is no picture', 'diagram.svg', [{ target: 'diagram.svg', as: 'a', inner: 'alt' }]],
    ['a picture of a scheme nobody serves', 'data:image/png;base64,AAAA', ['alt']],
  ])('writes %s as a link that reads its alternative text', (_name, url, expected) => {
    expect(parts({ kind: 'image', url, alt: 'alt' })).toEqual(expected)
  })

  it('writes an image reference through its definition', () => {
    expect(
      parts({ kind: 'definition', identifier: 'logo', url: 'logo.png' }, { kind: 'imageReference', identifier: 'logo', alt: 'Logo' })
    ).toEqual([{ target: 'logo.png', as: 'img', inner: 'Logo' }])
  })

  it('writes an image without alternative text or a defined target as nothing', () => {
    expect(parts({ kind: 'imageReference' })).toEqual([''])
  })

  it('writes a relative picture and a relative link inside a relative link as their text', () => {
    expect(
      parts({
        kind: 'link',
        url: 'docs/guide.md',
        children: [
          { kind: 'image', url: 'badge.png', alt: 'badge' },
          { kind: 'link', url: 'other.md', children: [text(' other')] },
        ],
      })
    ).toEqual([{ target: 'docs/guide.md', as: 'a', inner: 'badge other' }])
  })

  it('keeps a relative picture inside an absolute link as a part', () => {
    expect(parts({ kind: 'link', url: 'https://example.com', children: [{ kind: 'image', url: 'badge.png', alt: 'badge' }] })).toEqual([
      '<a href="https://example.com" rel="nofollow noopener noreferrer">',
      { target: 'badge.png', as: 'img', inner: 'badge' },
      '</a>',
    ])
  })

  it('drops HTML and says it was there', () => {
    expect(renderReadme(root({ kind: 'html', value: '<script>alert(1)</script>' }, text('a')))).toEqual({ parts: ['a'], html: true })
  })

  it('says a README without HTML holds none', () => {
    expect(renderReadme(root(text('a'))).html).toBe(false)
  })

  it.each([
    [
      'around the words of a paragraph',
      { kind: 'paragraph', children: [{ kind: 'html', value: '<b onclick="alert(1)">' }, text('a'), { kind: 'html', value: '</b>' }] },
      '<p>a</p>',
    ],
    ['in a list item', { kind: 'listItem', children: [{ kind: 'html', value: HOSTILE }, text('a')] }, '<li>a</li>'],
    [
      'in a cell of a table',
      {
        kind: 'table',
        children: [
          {
            kind: 'tableRow',
            children: [{ kind: 'tableCell', children: [{ kind: 'html', value: '<iframe src="https://example.com">' }] }],
          },
        ],
      },
      '<table><tr><th></th></tr></table>',
    ],
    [
      'in the text of a link',
      { kind: 'link', url: '#usage', children: [{ kind: 'html', value: '<svg onload="alert(1)">' }, text('t')] },
      '<a href="#usage">t</a>',
    ],
    [
      'in a quotation',
      { kind: 'blockquote', children: [{ kind: 'html', value: '<style>*{display:none}</style>' }] },
      '<blockquote></blockquote>',
    ],
    [
      'in a footnote',
      { kind: 'footnoteDefinition', identifier: 'n', children: [{ kind: 'html', value: '<script src="//example.com/x.js"></script>' }] },
      '<p>[^n] </p>',
    ],
    ['that is a comment', { kind: 'html', value: '<!-- a note -->' }, ''],
  ])('writes nothing of HTML %s', (_name, node, html) => {
    expect(parts(node as unknown as ReadmeNode).join('')).toBe(html)
  })

  it('says a README holds HTML however deep the HTML sits', () => {
    expect(
      renderReadme(
        root({
          kind: 'list',
          children: [{ kind: 'listItem', children: [{ kind: 'paragraph', children: [{ kind: 'html', value: '<b>' }] }] }],
        })
      ).html
    ).toBe(true)
  })

  it('joins adjoining HTML into one part', () => {
    expect(parts(text('a'), { kind: 'break' }, text('b'))).toEqual(['a<br>b'])
  })

  it('renders a tree as deep as the bound', () => {
    expect(renderReadme({ kind: 'root', children: [chain(README_MOST_DEPTH - 1)] }).parts).toHaveLength(1)
  })

  it('gives up on a tree deeper than the bound', () => {
    expect(() => renderReadme({ kind: 'root', children: [chain(README_MOST_DEPTH)] })).toThrow('readme-past-its-bounds')
  })

  it('renders a tree of as many nodes as the bound', () => {
    expect(renderReadme({ kind: 'root', children: from({ length: README_MOST_NODES - 1 }, () => ({ kind: 'break' })) }).parts).toHaveLength(
      1
    )
  })

  it('gives up on a tree of more nodes than the bound', () => {
    expect(() => renderReadme({ kind: 'root', children: from({ length: README_MOST_NODES }, () => ({ kind: 'break' })) })).toThrow(
      'readme-past-its-bounds'
    )
  })

  it('answers parts of exactly the bound', () => {
    expect(renderReadme(root(text('a'.repeat(README_MOST_BYTES)))).parts).toHaveLength(1)
  })

  it('gives up on parts past the bound, a target and its content counted', () => {
    expect(() => renderReadme(root(text('a'.repeat(README_MOST_BYTES - 4)), { kind: 'link', url: 'a.md', children: [text('b')] }))).toThrow(
      'readme-past-its-bounds'
    )
  })

  it('throws for a tree that is no tree', () => {
    expect(() => renderReadme(null as unknown as ReadmeNode)).toThrow(TypeError)
  })
})
