import rehypeStringify from 'rehype-stringify'
import { remark } from 'remark'
import remarkRehype from 'remark-rehype'
import { describe, expect, it } from 'vitest'
import { rehypeCanonicalLinks, rehypeHeadingIds } from './rehype-discoverable'
import { extractMarkdownSections } from './slug'

/**
 * Render markdown through one of the passes.
 *
 * @param markdown - The document to render
 * @param pass - The pass under test
 * @returns The HTML
 */
async function render(markdown: string, pass: typeof rehypeHeadingIds): Promise<string> {
  return String(await remark().use(remarkRehype).use(pass).use(rehypeStringify).process(markdown))
}

describe('rehypeHeadingIds', () => {
  it('numbers repeated headings through the document', async () => {
    expect(await render('## Usage\n\n### Usage\n\n## Usage', rehypeHeadingIds)).toBe(
      '<h2 id="usage">Usage</h2>\n<h3 id="usage-1">Usage</h3>\n<h2 id="usage-2">Usage</h2>'
    )
  })

  it('gives each section the anchor the document index links it by', async () => {
    const markdown = '# Title\n\n## The `<iframe>` &amp; you\n\n### [Linked](/x) **bold**\n\n## Title'
    const html = await render(markdown, rehypeHeadingIds)
    const rendered = [...html.matchAll(/<h[23] id="([^"]+)"/g)].map((match) => match[1])
    expect(rendered).toEqual(extractMarkdownSections(markdown).map((section) => section.anchor))
  })
})

describe('rehypeCanonicalLinks', () => {
  it('writes a link to a page in its trailing-slash form', async () => {
    expect(await render('[Server](/docs/libraries/server#store)', rehypeCanonicalLinks)).toBe(
      '<p><a href="/docs/libraries/server/#store">Server</a></p>'
    )
  })

  it('makes an absolute link to the site site-relative', async () => {
    expect(await render('[Guides](https://hyperfrontend.dev/docs/guides)', rehypeCanonicalLinks)).toBe(
      '<p><a href="/docs/guides/">Guides</a></p>'
    )
  })

  it('leaves a link elsewhere as written', async () => {
    expect(await render('[Repo](https://github.com/x)', rehypeCanonicalLinks)).toBe('<p><a href="https://github.com/x">Repo</a></p>')
  })
})
