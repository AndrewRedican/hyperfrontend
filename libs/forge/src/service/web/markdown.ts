import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { escapeHtml } from './html'

/** How a column of a README's table is aligned. */
export type ReadmeAlign = 'left' | 'right' | 'center' | null

/**
 * A node of a README's tree, as the consumer's parser answers it: the members of an mdast node the renderer reads. A tree whose nodes
 * hold more members, their positions for one, is assignable to it.
 */
export interface ReadmeNode {
  /** The kind, named as mdast names it: `root`, `heading`, `paragraph`, `text`, `link` and the rest. */
  readonly kind: string
  /** The children, in source order; absent on a leaf. */
  readonly children?: readonly ReadmeNode[]
  /** The text of a text, inline code, code or HTML node. */
  readonly value?: string
  /** The level of a heading, 1 to 6. */
  readonly depth?: number
  /** The target of a link, an image or a definition. */
  readonly url?: string
  /** The alternative text of an image. */
  readonly alt?: string
  /** Whether a list is numbered. */
  readonly ordered?: boolean
  /** The first number of a numbered list. */
  readonly start?: number
  /** The state of a task list item's checkbox. */
  readonly checked?: boolean
  /** The label of a reference, a definition or a footnote, normalised. */
  readonly identifier?: string
  /** The alignment of each column of a table. */
  readonly align?: readonly ReadmeAlign[]
}

/** The parser a render worker is served with: Markdown in, its tree out. It may throw, spin or allocate; the worker's bounds hold it. */
export type ReadmeParser = (source: string) => ReadmeNode

/** A link or an image whose target is a path in the repository, which only the page can write: it knows the revision and the directory. */
export interface ReadmeTarget {
  /** The target as the README wrote it. */
  readonly target: string
  /** `a` for a link, written as a file's page; `img` for an image, written as the file's bytes. */
  readonly as: 'a' | 'img'
  /** The element's content, already escaped: a link's text, or an image's alternative text. */
  readonly inner: string
}

/** One part of a rendered README: HTML as it is, or a target the page resolves. */
export type ReadmePart = string | ReadmeTarget

/** A README as the worker answers it, the same at whatever revision and directory it is viewed. */
export interface RenderedReadme {
  /** The parts, in order. */
  readonly parts: readonly ReadmePart[]
  /** Whether the README held HTML, which is not shown. */
  readonly html: boolean
}

/** What a node writes into. */
interface Sink {
  /** The parts written so far. */
  readonly parts: ReadmePart[]
  /** Whether a relative target is written as its text alone: inside an element whose own target the page resolves. */
  readonly flat: boolean
}

/** What one rendering keeps as it goes. */
interface Rendering {
  /** The nodes met. */
  nodes: number
  /** Whether an HTML node was met. */
  html: boolean
  /** The target of each definition, by its label; the first of a label wins. */
  readonly definitions: Map<string, string>
}

/** Writes one node. */
type Renderer = (node: ReadmeNode, sink: Sink, rendering: Rendering) => void

/** The deepest tree rendered. */
export const README_MOST_DEPTH = 64

/** The most nodes rendered. */
export const README_MOST_NODES = 100000

/** The most bytes of rendered parts answered. */
export const README_MOST_BYTES = 1048576

// note: The tag of each heading level; any other level writes the heading's children alone.
const HEADINGS = /*#__PURE__*/ createMap<unknown, string>([
  [1, 'h1'],
  [2, 'h2'],
  [3, 'h3'],
  [4, 'h4'],
  [5, 'h5'],
  [6, 'h6'],
])

// note: The class of each alignment: the pages' policy allows no style attribute.
const ALIGNMENTS = /*#__PURE__*/ createMap<unknown, string>([
  ['left', 'a-l'],
  ['center', 'a-c'],
  ['right', 'a-r'],
])

// note: The schemes a link may leave the instance by.
const SCHEMES: readonly string[] = /*#__PURE__*/ freeze(['https:', 'http:', 'mailto:'])

const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/
const IMAGE = /\.(?:png|jpg|jpeg|gif|webp)$/i

/**
 * Reads a member as text.
 *
 * @param value - A member of a node, of any type.
 * @returns The member, or the empty text when it is no string.
 */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/**
 * Reads a node's children.
 *
 * @param node - Any node.
 * @returns The children, or none for a leaf.
 */
function childrenOf(node: ReadmeNode): readonly ReadmeNode[] {
  return isArray(node.children) ? node.children : []
}

/**
 * Tells how a target is written: `absolute` for `https:`, `http:` and `mailto:`, `fragment` for a place in the page, `relative` for a
 * path in the repository, and `none` for any other scheme and for no target at all.
 *
 * @param target - The target of a link or an image.
 * @returns The way it is written.
 */
function targetKind(target: unknown): 'absolute' | 'fragment' | 'relative' | 'none' {
  if (typeof target !== 'string' || target === '') return 'none'
  if (target.startsWith('#')) return 'fragment'
  const scheme = SCHEME.exec(target)
  if (scheme === null) return 'relative'
  return SCHEMES.includes(scheme[0].toLowerCase()) ? 'absolute' : 'none'
}

/**
 * Walks a tree before it is rendered: counts its nodes, measures its depth and reads its definitions. A tree past either bound throws.
 *
 * @param node - The node to walk.
 * @param depth - How deep it sits, the root at 1.
 * @param rendering - The count and the definitions.
 */
function survey(node: ReadmeNode, depth: number, rendering: Rendering): void {
  rendering.nodes += 1
  if (depth > README_MOST_DEPTH || rendering.nodes > README_MOST_NODES) throw createError('readme-past-its-bounds')
  if (node.kind === 'definition' && typeof node.identifier === 'string' && !rendering.definitions.has(node.identifier))
    rendering.definitions.set(node.identifier, textOf(node.url))
  for (const child of childrenOf(node)) survey(child, depth + 1, rendering)
}

/**
 * Writes a node's children, in order.
 *
 * @param node - The parent.
 * @param sink - What is written into.
 * @param rendering - The rendering's state.
 */
function each(node: ReadmeNode, sink: Sink, rendering: Rendering): void {
  for (const child of childrenOf(node)) render(child, sink, rendering)
}

/**
 * Builds the renderer of an element that wraps its children.
 *
 * @param tag - The element's name.
 * @returns A renderer that writes the opening tag, the children and the closing tag.
 */
function wrapped(tag: string): Renderer {
  return (node, sink, rendering) => {
    sink.parts.push(`<${tag}>`)
    each(node, sink, rendering)
    sink.parts.push(`</${tag}>`)
  }
}

/**
 * Writes a link. An absolute target and a fragment are written as they are, the absolute one telling browsers and crawlers to carry
 * nothing over; a path in the repository becomes a part the page resolves; any other target leaves the content alone.
 *
 * @param target - The link's target, a reference's through its definition.
 * @param content - Writes the link's content into a sink.
 * @param sink - What is written into.
 */
function linked(target: unknown, content: (into: Sink) => void, sink: Sink): void {
  const kind = targetKind(target)
  if (kind === 'absolute' || kind === 'fragment') {
    sink.parts.push(`<a href="${escapeHtml(target as string)}"${kind === 'absolute' ? ' rel="nofollow noopener noreferrer"' : ''}>`)
    content(sink)
    sink.parts.push('</a>')
  } else if (kind === 'relative' && !sink.flat) {
    const inner: Sink = { parts: [], flat: true }
    content(inner)
    sink.parts.push(freeze({ target: target as string, as: 'a', inner: inner.parts.join('') }))
  } else {
    content(sink)
  }
}

/**
 * Writes an image. Only a picture in the repository is loaded, as a part the page resolves, so a reader's browser contacts nobody but
 * the instance; any other image is a link to its target that reads its alternative text.
 *
 * @param target - The image's target, a reference's through its definition.
 * @param alt - The alternative text.
 * @param sink - What is written into.
 */
function pictured(target: unknown, alt: string, sink: Sink): void {
  if (targetKind(target) !== 'relative' || !IMAGE.test((target as string).split(/[?#]/)[0] as string)) {
    linked(target, (into) => into.parts.push(alt), sink)
  } else {
    sink.parts.push(sink.flat ? alt : freeze({ target: target as string, as: 'img', inner: alt }))
  }
}

// note: The renderer of each kind; a kind without one writes its children, or its escaped value.
const RENDERERS = /*#__PURE__*/ createMap<string, Renderer>([
  ['root', each],
  ['paragraph', /*#__PURE__*/ wrapped('p')],
  ['blockquote', /*#__PURE__*/ wrapped('blockquote')],
  ['emphasis', /*#__PURE__*/ wrapped('em')],
  ['strong', /*#__PURE__*/ wrapped('strong')],
  ['delete', /*#__PURE__*/ wrapped('del')],
  ['break', (_node, sink) => void sink.parts.push('<br>')],
  ['thematicBreak', (_node, sink) => void sink.parts.push('<hr>')],
  ['text', (node, sink) => void sink.parts.push(escapeHtml(textOf(node.value)))],
  ['inlineCode', (node, sink) => void sink.parts.push(`<code>${escapeHtml(textOf(node.value))}</code>`)],
  ['code', (node, sink) => void sink.parts.push(`<pre><code>${escapeHtml(textOf(node.value))}</code></pre>`)],
  [
    'heading',
    (node, sink, rendering) => {
      const tag = HEADINGS.get(node.depth)
      if (tag === undefined) each(node, sink, rendering)
      else wrapped(tag)(node, sink, rendering)
    },
  ],
  [
    'list',
    (node, sink, rendering) => {
      const tag = node.ordered === true ? 'ol' : 'ul'
      sink.parts.push(tag === 'ol' && isSafeInteger(node.start) ? `<ol start="${node.start}">` : `<${tag}>`)
      each(node, sink, rendering)
      sink.parts.push(`</${tag}>`)
    },
  ],
  [
    'listItem',
    (node, sink, rendering) => {
      sink.parts.push(
        typeof node.checked === 'boolean'
          ? `<li class="task"><span class="box${node.checked ? ' done' : ''}" role="img" aria-label="${node.checked ? 'Done' : 'Not done'}"></span>`
          : '<li>'
      )
      each(node, sink, rendering)
      sink.parts.push('</li>')
    },
  ],
  [
    'table',
    (node, sink, rendering) => {
      const align: readonly unknown[] = isArray(node.align) ? node.align : []
      sink.parts.push('<table>')
      childrenOf(node).forEach((row, index) => {
        sink.parts.push('<tr>')
        childrenOf(row).forEach((cell, column) => {
          const tag = index === 0 ? 'th' : 'td'
          const side = ALIGNMENTS.get(align[column])
          sink.parts.push(side === undefined ? `<${tag}>` : `<${tag} class="${side}">`)
          each(cell, sink, rendering)
          sink.parts.push(`</${tag}>`)
        })
        sink.parts.push('</tr>')
      })
      sink.parts.push('</table>')
    },
  ],
  ['link', (node, sink, rendering) => linked(node.url, (into) => each(node, into, rendering), sink)],
  [
    'linkReference',
    (node, sink, rendering) => linked(rendering.definitions.get(textOf(node.identifier)), (into) => each(node, into, rendering), sink),
  ],
  ['image', (node, sink) => pictured(node.url, escapeHtml(textOf(node.alt)), sink)],
  [
    'imageReference',
    (node, sink, rendering) => pictured(rendering.definitions.get(textOf(node.identifier)), escapeHtml(textOf(node.alt)), sink),
  ],
  [
    'html',
    (_node, _sink, rendering) => {
      rendering.html = true
    },
  ],
  ['definition', () => undefined],
  ['footnoteReference', (node, sink) => void sink.parts.push(escapeHtml(`[^${textOf(node.identifier)}]`))],
  [
    'footnoteDefinition',
    (node, sink, rendering) => {
      sink.parts.push(`<p>${escapeHtml(`[^${textOf(node.identifier)}]`)}`)
      for (const child of childrenOf(node)) {
        sink.parts.push(' ')
        // why: a paragraph cannot hold a paragraph, so a footnote's own paragraphs are written as their content
        if (child.kind === 'paragraph') each(child, sink, rendering)
        else render(child, sink, rendering)
      }
      sink.parts.push('</p>')
    },
  ],
])

/**
 * Writes one node by its kind.
 *
 * @param node - What is written.
 * @param sink - What is written into.
 * @param rendering - The rendering's state.
 */
function render(node: ReadmeNode, sink: Sink, rendering: Rendering): void {
  const renderer = RENDERERS.get(node.kind)
  if (renderer !== undefined) renderer(node, sink, rendering)
  else if (isArray(node.children)) each(node, sink, rendering)
  else sink.parts.push(escapeHtml(textOf(node.value)))
}

/**
 * Measures a part as it crosses to the service.
 *
 * @param part - HTML, or a target the page resolves.
 * @returns Its bytes as UTF-8.
 */
function bytesOf(part: ReadmePart): number {
  return typeof part === 'string' ? Buffer.byteLength(part) : Buffer.byteLength(part.target) + Buffer.byteLength(part.inner)
}

/**
 * Renders a README's tree to parts, on the render worker: HTML that escapes every text, and for each link or image whose target is a path
 * in the repository a part the page resolves, so the answer is the same at every revision and directory the README is viewed at. HTML in
 * the README is dropped and said to be there. Nothing is loaded from another host: an image elsewhere is a link.
 *
 * @param root - The tree the parser answered.
 * @returns The parts, adjoining HTML joined, and whether the README held HTML.
 * @throws {Error} For a tree deeper than 64 or of more than 100,000 nodes, for parts of more than 1,048,576 bytes, and for a tree that is
 * no tree. The worker answers each as a give-up.
 *
 * @example A relative link is left for the page to resolve
 * ```typescript
 * renderReadme({
 *   kind: 'root',
 *   children: [{ kind: 'paragraph', children: [{ kind: 'link', url: 'docs/guide.md', children: [{ kind: 'text', value: 'Guide' }] }] }],
 * })
 * // => { parts: ['<p>', { target: 'docs/guide.md', as: 'a', inner: 'Guide' }, '</p>'], html: false }
 * ```
 */
export function renderReadme(root: ReadmeNode): RenderedReadme {
  const rendering: Rendering = { nodes: 0, html: false, definitions: createMap<string, string>() }
  survey(root, 1, rendering)
  const sink: Sink = { parts: [], flat: false }
  render(root, sink, rendering)
  const parts: ReadmePart[] = []
  let bytes = 0
  for (const part of sink.parts) {
    bytes += bytesOf(part)
    const last = parts.length - 1
    if (typeof part === 'string' && typeof parts[last] === 'string') parts[last] = `${parts[last]}${part}`
    else parts.push(part)
  }
  if (bytes > README_MOST_BYTES) throw createError('readme-past-its-bounds')
  return freeze({ parts: freeze(parts), html: rendering.html })
}
