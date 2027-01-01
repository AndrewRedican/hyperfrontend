/**
 * Reads the root architecture document into the parts its page lays out, so the page and its Markdown say the same words.
 *
 * @module lib/architecture-page
 */

import type { ProductId } from './products'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { PRODUCTS } from './products'
import { createHeadingSlugger, stripInlineMarkdown } from './slug'

/** Anchor of the section that maps the products and the focused libraries. */
export const PRODUCTS_ANCHOR = 'solutions-and-libraries'

/** Anchor of the section that separates belonging to a product from importing a package. */
export const BELONGING_ANCHOR = 'belonging-is-not-importing'

/** Anchor of the design principles. */
export const PRINCIPLES_ANCHOR = 'design-principles'

/** Anchor of the further reading. */
export const READING_ANCHOR = 'further-reading'

/** A heading of the document, as the page addresses it. */
export interface ArchitectureHeading {
  /** Heading text, inline Markdown removed */
  title: string
  /** Anchor the rendered page gives it */
  anchor: string
}

/** One product's architecture, as its subsection states it. */
export interface ProductArchitecture extends ArchitectureHeading {
  /** The subsection's paragraph, as Markdown */
  body: string
}

/** One design principle. */
export interface Principle {
  /** The principle, in a few words */
  title: string
  /** What it means, as Markdown */
  body: string
}

/** One further reading entry. */
export interface ReadingEntry {
  /** Link text */
  label: string
  /** Where it leads */
  href: string
  /** Why to read it */
  description: string
}

/** A package the ecosystem map names, and where its overview is. */
export interface MapPackage {
  /** npm package name */
  name: string
  /** The package overview, as the document links it */
  href: string
}

/** One row of the ecosystem map: a product, or the focused libraries. */
export interface MapRow {
  /** The row's label */
  label: string
  /** Where the label links */
  href: string
  /** The packages the row names, in the order it names them */
  packages: MapPackage[]
}

/** The products section: the map, the paragraphs around it and each product's subsection. */
export interface ProductsSection extends ArchitectureHeading {
  /** Paragraph before the table, as Markdown */
  intro: string
  /** Paragraph after the table, about the focused libraries, as Markdown */
  libraries: string
  /** Each product's subsection */
  entries: Record<ProductId, ProductArchitecture>
  /** The table's rows: one per product, in product order, then the focused libraries */
  map: MapRow[]
}

/** The section that tells belonging apart from importing. */
export interface BelongingSection extends ArchitectureHeading {
  /** Its paragraphs, as Markdown */
  paragraphs: string[]
}

/** The design principles section. */
export interface PrinciplesSection extends ArchitectureHeading {
  /** The principles, in order */
  items: Principle[]
}

/** The further reading section. */
export interface ReadingSection extends ArchitectureHeading {
  /** The entries, in order */
  items: ReadingEntry[]
}

/** The root architecture document, divided into what its page draws. */
export interface ArchitecturePage {
  /** Document title */
  title: string
  /** Opening paragraph, as Markdown */
  lead: string
  /** The products section */
  products: ProductsSection
  /** The belonging section */
  belonging: BelongingSection
  /** The design principles */
  principles: PrinciplesSection
  /** The further reading */
  reading: ReadingSection
}

/** A heading and the lines under it, up to the next heading of any level. */
interface Block extends ArchitectureHeading {
  /** Heading level */
  level: number
  /** Lines under the heading */
  lines: string[]
}

/**
 * Divide a document at its headings, giving each the anchor the page renders.
 *
 * @param markdown - The document
 * @returns Blocks in document order; the first holds any lines above the first heading
 */
function blocksOf(markdown: string): Block[] {
  const slugger = createHeadingSlugger()
  const blocks: Block[] = [{ title: '', anchor: '', level: 0, lines: [] }]

  for (const line of markdown.split('\n')) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      const title = stripInlineMarkdown(heading[2])
      blocks.push({ title, anchor: slugger(title), level: heading[1].length, lines: [] })
    } else {
      blocks[blocks.length - 1].lines.push(line)
    }
  }

  return blocks
}

/**
 * The paragraphs among some lines, tables and lists left out.
 *
 * @param lines - Lines of one block
 * @returns Each paragraph as one Markdown string
 */
function paragraphsOf(lines: readonly string[]): string[] {
  const paragraphs: string[] = []
  let current: string[] = []

  for (const line of [...lines, '']) {
    if (line.trim() === '' || line.startsWith('|') || line.startsWith('- ') || /^\d+\. /.test(line)) {
      if (current.length > 0) paragraphs.push(current.join(' '))
      current = []
    } else {
      current.push(line.trim())
    }
  }

  return paragraphs
}

/**
 * The block a section's anchor names.
 *
 * @param blocks - Every block
 * @param anchor - The heading slug that names the section
 * @returns The block
 * @throws {Error} When the document has no such section, so a renamed heading fails the build rather than drop a section
 */
function section(blocks: readonly Block[], anchor: string): Block {
  const block = blocks.find((candidate) => candidate.level === 2 && candidate.anchor === anchor)
  if (!block) throw createError(`ARCHITECTURE.md has no section #${anchor}`)
  return block
}

/**
 * A paragraph a section must have.
 *
 * @param paragraphs - Every paragraph the section holds, in order
 * @param index - Its zero-based position
 * @param anchor - The section, for the error
 * @returns The paragraph at that position, as Markdown
 * @throws {Error} When the section is shorter than the page needs
 */
function paragraph(paragraphs: readonly string[], index: number, anchor: string): string {
  const found = paragraphs[index]
  if (found === undefined) throw createError(`ARCHITECTURE.md #${anchor} needs a paragraph ${index + 1}`)
  return found
}

/**
 * Read the ecosystem map out of the products section's table.
 *
 * @param lines - The products section's lines
 * @returns Its rows, in document order
 *
 * @example
 * ```typescript
 * mapRows(['| [Forge](/docs/libraries/forge/) | [`@hyperfrontend/forge`](/docs/libraries/forge/) | [`@hyperfrontend/server`](/docs/libraries/server/) |'])
 * // [{ label: 'Forge', href: '/docs/libraries/forge/', packages: [{ name: '@hyperfrontend/forge', … }, { name: '@hyperfrontend/server', … }] }]
 * ```
 */
export function mapRows(lines: readonly string[]): MapRow[] {
  return lines
    .filter((line) => line.startsWith('| ['))
    .map((line) => {
      const label = /^\| \[([^\]]+)\]\(([^)]+)\)/.exec(line)
      return {
        label: label?.[1] ?? '',
        href: label?.[2] ?? '',
        packages: [...line.matchAll(/\[`(@hyperfrontend\/[a-z-]+)`\]\(([^)]+)\)/g)].map((match) => ({ name: match[1], href: match[2] })),
      }
    })
}

/**
 * Each product's subsection under the products section.
 *
 * @param blocks - Every block
 * @param products - The products section
 * @returns The subsections, keyed by product
 * @throws {Error} When a product has no subsection
 */
function productEntries(blocks: readonly Block[], products: Block): Record<ProductId, ProductArchitecture> {
  const start = blocks.indexOf(products) + 1
  const end = blocks.findIndex((block, index) => index >= start && block.level <= 2)
  const subsections = blocks.slice(start, end === -1 ? blocks.length : end)
  const entries: Partial<Record<ProductId, ProductArchitecture>> = {}

  for (const product of PRODUCTS) {
    const block = subsections.find((candidate) => candidate.level === 3 && candidate.title === product.name)
    if (!block) throw createError(`ARCHITECTURE.md #${products.anchor} has no subsection for ${product.name}`)
    entries[product.id] = { title: block.title, anchor: block.anchor, body: paragraph(paragraphsOf(block.lines), 0, block.anchor) }
  }

  return entries as Record<ProductId, ProductArchitecture>
}

/**
 * Divide the root architecture document into the parts its page draws.
 *
 * @param markdown - The document, with the site's link rewriting applied
 * @returns The parts
 * @throws {Error} When a part the page draws is missing, so the build fails instead of publishing a page with a hole
 *
 * @example
 * ```typescript
 * const page = parseArchitecture(getRootArchitecture() ?? '')
 * page.principles.items[0].title // 'Every package stands alone'
 * ```
 */
export function parseArchitecture(markdown: string): ArchitecturePage {
  const blocks = blocksOf(markdown)
  const titleBlock = blocks.find((block) => block.level === 1)
  if (!titleBlock) throw createError('ARCHITECTURE.md has no title')

  const products = section(blocks, PRODUCTS_ANCHOR)
  const productParagraphs = paragraphsOf(products.lines)
  const belonging = section(blocks, BELONGING_ANCHOR)
  const principles = section(blocks, PRINCIPLES_ANCHOR)
  const reading = section(blocks, READING_ANCHOR)

  return {
    title: titleBlock.title,
    lead: paragraph(paragraphsOf(titleBlock.lines), 0, 'title'),
    products: {
      title: products.title,
      anchor: products.anchor,
      intro: paragraph(productParagraphs, 0, products.anchor),
      libraries: paragraph(productParagraphs, 1, products.anchor),
      entries: productEntries(blocks, products),
      map: mapRows(products.lines),
    },
    belonging: { title: belonging.title, anchor: belonging.anchor, paragraphs: paragraphsOf(belonging.lines) },
    principles: {
      title: principles.title,
      anchor: principles.anchor,
      items: principles.lines.flatMap((line) => {
        const item = /^\d+\. \*\*(.+?)\.?\*\* (.+)$/.exec(line)
        return item ? [{ title: item[1], body: item[2] }] : []
      }),
    },
    reading: {
      title: reading.title,
      anchor: reading.anchor,
      items: reading.lines.flatMap((line) => {
        const item = /^- \[([^\]]+)\]\(([^)]+)\): (.+)$/.exec(line)
        return item ? [{ label: item[1], href: item[2], description: item[3] }] : []
      }),
    },
  }
}
