/**
 * Rehype passes that make rendered markdown addressable as served: every heading carries the id
 * its section is linked by, and every link to a page of the site is written in its canonical form.
 *
 * @module lib/rehype-discoverable
 */

import { canonicalHref } from './canonical-href'
import { createHeadingSlugger } from './slug'

/** The subset of a hast node these passes read and write. */
export interface HastNode {
  /** Node type: `'element'` for a tag, `'text'` for text */
  type: string
  /** Tag name, present on elements */
  tagName?: string
  /** Attributes, present on elements */
  properties?: Record<string, unknown>
  /** Child nodes, absent on leaves */
  children?: HastNode[]
  /** The text, present on text nodes */
  value?: string
}

/** Heading elements, each of which a section can be linked by. */
const HEADINGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']

/**
 * The text a node renders, with its markup flattened away: what a reader sees, and what the
 * browser reports as the element's text content.
 *
 * @param node - The node to read
 * @returns Its text content
 */
function textOf(node: HastNode): string {
  if (node.type === 'text') return node.value ?? ''
  return (node.children ?? []).map(textOf).join('')
}

/**
 * Visit every element beneath a node, in document order.
 *
 * @param node - The node whose subtree is walked
 * @param visit - Called with each element
 */
function eachElement(node: HastNode, visit: (element: HastNode) => void): void {
  for (const child of node.children ?? []) {
    if (child.type !== 'element') continue
    visit(child)
    eachElement(child, visit)
  }
}

/**
 * Rehype plugin that gives every heading the id its section is linked by.
 *
 * The id is the site's one slug of the heading's text, numbered through the whole document the
 * way the document index, the search index and the published Markdown number it, so `#usage`
 * names the first section called Usage and `#usage-1` the second. Written into the HTML rather
 * than attached once the page has loaded, the anchor exists for a crawler, for a reader without
 * scripts, and for a deep link followed before hydration.
 *
 * @returns The tree transformer
 * @example
 * ```typescript
 * remark().use(remarkRehype).use(rehypeHeadingIds).use(rehypeStringify).process('## Usage\n\n## Usage')
 * // '<h2 id="usage">Usage</h2>\n<h2 id="usage-1">Usage</h2>'
 * ```
 */
export function rehypeHeadingIds(): (tree: HastNode) => void {
  return (tree) => {
    const slugger = createHeadingSlugger()
    eachElement(tree, (element) => {
      if (!HEADINGS.includes(element.tagName ?? '')) return
      element.properties = { ...element.properties, id: slugger(textOf(element)) }
    })
  }
}

/**
 * Rehype plugin that writes every link to a page of the site in the form the page names canonical.
 *
 * Documents link to pages the way their authors wrote them: a route without its trailing slash,
 * or an absolute address on either host, because a package README is published to npm as it is.
 * Each is rewritten through {@link canonicalHref}, so the rendered page hands a crawler the one
 * address each page answers to.
 *
 * @returns The tree transformer
 * @example
 * ```typescript
 * remark().use(remarkRehype).use(rehypeCanonicalLinks).use(rehypeStringify).process('[Server](/docs/libraries/server)')
 * // '<p><a href="/docs/libraries/server/">Server</a></p>'
 * ```
 */
export function rehypeCanonicalLinks(): (tree: HastNode) => void {
  return (tree) => {
    eachElement(tree, (element) => {
      const href = element.properties?.['href']
      if (element.tagName !== 'a' || typeof href !== 'string') return
      element.properties = { ...element.properties, href: canonicalHref(href) }
    })
  }
}
