import type { ProductId } from './products'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { designProductArchitecture, PRODUCT_ARCHITECTURE_FIGURES } from './product-architecture'
import { PRODUCTS } from './products'

const ROOT = resolve(process.cwd(), '../..')

/**
 * A product's architecture document as the repository holds it.
 *
 * @param product - Whose document
 * @returns Its markdown
 */
function documentOf(product: ProductId): string {
  return readFileSync(join(ROOT, 'libs', product, 'ARCHITECTURE.md'), 'utf-8')
}

const DIAGRAM = ['```mermaid', 'flowchart LR', '  A --> B', '```'].join('\n')

/**
 * A small document with a diagram in the given section.
 *
 * @param section - The heading the diagram sits under
 * @returns The document
 */
function withDiagramIn(section: string): string {
  return ['# Architecture', '', 'How it works.', '', `## ${section}`, '', DIAGRAM, ''].join('\n')
}

describe('designProductArchitecture on the real documents', () => {
  it.each(PRODUCTS.map((product) => product.id))('draws every figure of %s, in order', (product) => {
    expect(designProductArchitecture(product, documentOf(product)).figures.map((placed) => placed.figure)).toEqual(
      PRODUCT_ARCHITECTURE_FIGURES[product].map((spec) => spec.figure)
    )
  })

  it.each(PRODUCTS.map((product) => product.id))('leaves no diagram in the body of %s', (product) => {
    expect(designProductArchitecture(product, documentOf(product)).body).not.toContain('```mermaid')
  })

  it.each(PRODUCTS.map((product) => product.id))('reserves a slot in the body of %s for each figure', (product) => {
    const document = designProductArchitecture(product, documentOf(product))
    expect(document.figures.filter((placed) => !document.body.includes(`<div data-readme-slot="${placed.slot}"></div>`))).toEqual([])
  })

  it('hands the runtime stack figure one package link per layer', () => {
    const stack = designProductArchitecture('features', documentOf('features')).figures.find((placed) => placed.figure === 'features-stack')
    expect(stack?.rows.map(([link]) => /^\[`(@hyperfrontend\/[a-z-]+)`\]/.exec(link ?? '')?.[1])).toEqual([
      '@hyperfrontend/features',
      '@hyperfrontend/nexus',
      '@hyperfrontend/network-protocol',
      '@hyperfrontend/cryptography',
    ])
  })

  it('takes the runtime stack table out of the body, so the page does not repeat it', () => {
    expect(designProductArchitecture('features', documentOf('features')).body).not.toContain('| Package ')
  })
})

describe('designProductArchitecture', () => {
  it('sets the title and every paragraph before the first section apart from the body', () => {
    const markdown = ['# Architecture', '', 'First.', '', 'Second', 'line.', '', '---', '', '## System Overview', '', DIAGRAM].join('\n')
    const document = designProductArchitecture('forge', markdown)
    expect({ title: document.title, lead: document.lead }).toEqual({ title: 'Architecture', lead: ['First.', 'Second\nline.'] })
  })

  it('drops thematic breaks from the body and keeps the lines of a code block', () => {
    const markdown = [withDiagramIn('System Overview'), '---', '', '```yaml', '---', 'key: value', '```', ''].join('\n')
    expect(designProductArchitecture('forge', markdown).body).toBe(
      ['## System Overview', '', '<div data-readme-slot="figure-0"></div>', '', '', '```yaml', '---', 'key: value', '```', ''].join('\n')
    )
  })

  it('refuses a diagram in a section no figure is drawn for', () => {
    expect(() => designProductArchitecture('forge', withDiagramIn('Data Flow'))).toThrow('#system-overview expects forge-sockets')
  })

  it('refuses a document with more diagrams than figures', () => {
    expect(() => designProductArchitecture('forge', [withDiagramIn('System Overview'), DIAGRAM].join('\n'))).toThrow(
      'where no figure is drawn'
    )
  })

  it('refuses a document with fewer diagrams than figures', () => {
    expect(() => designProductArchitecture('forge', ['# Architecture', '', '## System Overview', ''].join('\n'))).toThrow(
      'has 0 diagrams where 1 figures are drawn'
    )
  })

  it('refuses a document without a title', () => {
    expect(() => designProductArchitecture('forge', withDiagramIn('System Overview').replace('# Architecture\n', ''))).toThrow(
      'has no title'
    )
  })

  it('refuses a figure that takes a table when no table follows its diagram', () => {
    const markdown = [
      '# Architecture',
      '',
      '## System overview',
      '',
      DIAGRAM,
      '',
      '## The runtime stack',
      '',
      DIAGRAM,
      '',
      'No table.',
    ].join('\n')
    expect(() => designProductArchitecture('features', markdown)).toThrow('no table after the diagram features-stack draws')
  })
})
