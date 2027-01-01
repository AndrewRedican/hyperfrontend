import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PRODUCTS, productHref } from './products'
import { absolute, BLOCK_WIDTH, columnShare, README_MEDIA_DIR, readmeBlocks, writeBlocks } from './readme-cards'

const WORKSPACE_ROOT = resolve(process.cwd(), '../..')
const README = readFileSync(join(WORKSPACE_ROOT, 'README.md'), 'utf8')

describe('readme cards', () => {
  it('README.md lays out every block as the declarations do', () => {
    // why: a product page going live, a renamed route or new card copy changes a block; run `npm run readme-media -- --readme` to rewrite it
    expect(writeBlocks(README)).toBe(README)
  })

  it('every card has its image under assets/media/readme', () => {
    const cards = readmeBlocks().flatMap((block) => block.rows.flat())
    const missing = cards.filter((card) => !existsSync(join(WORKSPACE_ROOT, README_MEDIA_DIR, `${card.name}.webp`)))
    expect(missing.map((card) => card.name)).toEqual([])
  })

  it('every row fills the block width, so the cards sit edge to edge', () => {
    const widths = readmeBlocks().flatMap((block) => block.rows.map((row) => row.reduce((sum, card) => sum + card.width, 0)))
    expect(widths.every((width) => width === BLOCK_WIDTH)).toBe(true)
  })

  it('each product pitch opens its product page', () => {
    const products = readmeBlocks().find((block) => block.id === 'products')
    expect(products?.rows.map((row) => row[0].href)).toEqual(PRODUCTS.map((product) => absolute(productHref(product))))
  })

  it('writes a width as a share of the README column', () => {
    expect(columnShare(BLOCK_WIDTH)).toBe('99.2840%')
  })
})
