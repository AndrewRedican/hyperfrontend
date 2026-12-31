/**
 * Prepares a product's ARCHITECTURE.md for its designed page: the title and lead the page sets itself, and each diagram swapped for the figure drawn in its place.
 *
 * @module lib/product-architecture
 */

import type { ProductId } from './products'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createHeadingSlugger, stripInlineMarkdown } from './slug'

/** Every figure a product architecture page draws in place of a diagram. */
export type ArchitectureFigureId =
  | 'workspace-lines'
  | 'workspace-affected-run'
  | 'forge-sockets'
  | 'features-handoff'
  | 'features-stack'
  | 'features-sealed'
  | 'features-shell-build'

/** Where one figure stands in its document. */
export interface FigureSlotSpec {
  /** The figure drawn there */
  figure: ArchitectureFigureId
  /** Anchor of the section whose diagram it replaces */
  section: string
  /** Whether the figure also takes the table right after the diagram, and draws its rows */
  table?: boolean
}

/**
 * The figure for each diagram of each product's document, in document order.
 * A diagram added, removed or moved to another section fails the page's build
 * until its figure is drawn or moved with it, so the site never shows a stock
 * diagram or a figure beside the wrong prose.
 */
export const PRODUCT_ARCHITECTURE_FIGURES: Record<ProductId, readonly FigureSlotSpec[]> = {
  workspace: [
    { figure: 'workspace-lines', section: 'system-overview' },
    { figure: 'workspace-affected-run', section: 'data-flow' },
  ],
  forge: [{ figure: 'forge-sockets', section: 'system-overview' }],
  features: [
    { figure: 'features-handoff', section: 'system-overview' },
    { figure: 'features-stack', section: 'the-runtime-stack', table: true },
    { figure: 'features-sealed', section: 'the-runtime-stack' },
    { figure: 'features-shell-build', section: 'shell-generation' },
  ],
}

/** One figure placed in the document. */
export interface PlacedFigure {
  /** Name of the slot the rendered document reserves for it */
  slot: string
  /** The figure */
  figure: ArchitectureFigureId
  /** The cells of the table it took, row by row without the header, as Markdown; empty when it took none */
  rows: string[][]
}

/** A product's architecture document, ready for its designed page. */
export interface ProductArchitectureDocument {
  /** The document's title, inline Markdown removed */
  title: string
  /** The paragraphs before the first section, as Markdown */
  lead: string[]
  /** Everything from the first section on, with each diagram replaced by its figure's slot */
  body: string
  /** The figures, in document order */
  figures: PlacedFigure[]
}

/** Opening and closing line of a fenced block. */
const FENCE = '```'

/**
 * The cells of one table row.
 *
 * @param line - A row as written, between its outer pipes
 * @returns Each cell's Markdown, trimmed
 */
function cellsOf(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())
}

/**
 * Split a product's architecture document into the header its page sets and
 * the body it renders, with each Mermaid diagram replaced by the slot of the
 * figure drawn for it.
 *
 * A figure that draws a table takes that table with its diagram. Every other
 * line passes through unchanged, so the page's prose, tables and code are the
 * document's own, except thematic breaks: the page spaces its sections itself.
 *
 * @param product - Whose document
 * @param markdown - The document
 * @returns The header and the body
 * @throws {Error} When the document has no title, or its diagrams do not match the figures drawn for them
 *
 * @example
 * ```typescript
 * designProductArchitecture('forge', markdown).figures
 * // [{ slot: 'figure-0', figure: 'forge-sockets', rows: [] }]
 * ```
 */
export function designProductArchitecture(product: ProductId, markdown: string): ProductArchitectureDocument {
  const specs = PRODUCT_ARCHITECTURE_FIGURES[product]
  const lines = markdown.split('\n')
  const slugger = createHeadingSlugger()
  const lead: string[] = []
  const body: string[] = []
  const figures: PlacedFigure[] = []
  let title: string | null = null
  let section: string | null = null
  let paragraph: string[] = []

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const trimmed = line.trim()

    if (section === null) {
      if (trimmed.startsWith('# ')) {
        title = stripInlineMarkdown(trimmed.slice(2))
        continue
      }
      if (!trimmed.startsWith('## ')) {
        if (trimmed === '' || trimmed === '---') {
          if (paragraph.length) lead.push(paragraph.join('\n'))
          paragraph = []
        } else paragraph.push(line)
        continue
      }
      if (paragraph.length) lead.push(paragraph.join('\n'))
    }

    if (trimmed.startsWith('#')) {
      const level = trimmed.indexOf(' ')
      const anchor = slugger(stripInlineMarkdown(trimmed.slice(level + 1)))
      if (level === 2) section = anchor
      body.push(line)
      continue
    }

    if (trimmed === '---') continue

    if (trimmed.startsWith(FENCE)) {
      const close = lines.findIndex((candidate, at) => at > index && candidate.trim() === FENCE)
      if (close < 0) throw createError(`the ${product} architecture has a code block that never closes`)

      if (trimmed === `${FENCE}mermaid`) {
        const spec = specs[figures.length]
        if (!spec || spec.section !== section) {
          throw createError(
            `the ${product} architecture has a diagram in #${section} where ${spec ? `#${spec.section} expects ${spec.figure}` : 'no figure is drawn'}`
          )
        }
        const slot = `figure-${figures.length}`
        body.push(`<div data-readme-slot="${slot}"></div>`)
        index = close
        const rows: string[][] = []
        if (spec.table) {
          let at = close + 1
          while (lines[at]?.trim() === '') at++
          const table: string[] = []
          while (lines[at]?.trim().startsWith('|')) table.push(lines[at++])
          if (table.length < 3) throw createError(`the ${product} architecture has no table after the diagram ${spec.figure} draws`)
          rows.push(...table.slice(2).map(cellsOf))
          index = at - 1
        }
        figures.push({ slot, figure: spec.figure, rows })
        continue
      }

      body.push(...lines.slice(index, close + 1))
      index = close
      continue
    }

    body.push(line)
  }

  if (title === null) throw createError(`the ${product} architecture has no title`)
  if (figures.length !== specs.length) {
    throw createError(`the ${product} architecture has ${figures.length} diagrams where ${specs.length} figures are drawn`)
  }
  return { title, lead, body: body.join('\n'), figures }
}
