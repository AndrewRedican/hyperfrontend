import type { ReadmeCardBlock, ReadmeLinkBlock } from './readme-cards'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PRODUCTS, productHref } from './products'
import {
  absolute,
  BLOCK_WIDTH,
  cardFile,
  columnShare,
  README_MEDIA_DIR,
  README_THEMES,
  readmeBlocks,
  renderBlock,
  writeBlocks,
} from './readme-cards'

const WORKSPACE_ROOT = resolve(process.cwd(), '../..')
const README = readFileSync(join(WORKSPACE_ROOT, 'README.md'), 'utf8')

const cardBlocks = () => readmeBlocks().filter((block): block is ReadmeCardBlock => block.kind === 'cards')
const linkBlocks = () => readmeBlocks().filter((block): block is ReadmeLinkBlock => block.kind === 'links')
const cards = () => cardBlocks().flatMap((block) => block.rows.flat())

describe('readme cards', () => {
  it('README.md lays out every block as the declarations do', () => {
    // why: a product page going live, a renamed route or new card copy changes a block; run `npm run readme-media -- --readme` to rewrite it
    expect(writeBlocks(README)).toBe(README)
  })

  it('every card has its image under assets/media/readme in both themes', () => {
    const files = cards().flatMap((card) => README_THEMES.map((theme) => cardFile(card.name, theme)))
    expect(files.filter((file) => !existsSync(join(WORKSPACE_ROOT, README_MEDIA_DIR, file)))).toEqual([])
  })

  it('assets/media/readme holds no image that no card shows', () => {
    const shown = new Set(cards().flatMap((card) => README_THEMES.map((theme) => cardFile(card.name, theme))))
    expect(readdirSync(join(WORKSPACE_ROOT, README_MEDIA_DIR)).filter((file) => !shown.has(file))).toEqual([])
  })

  it('every row fills the block width, so the cards sit edge to edge', () => {
    const widths = cardBlocks().flatMap((block) => block.rows.map((row) => row.reduce((sum, card) => sum + card.width, 0)))
    expect(widths.every((width) => width === BLOCK_WIDTH)).toBe(true)
  })

  it('each product pitch opens its product page', () => {
    const products = cardBlocks().find((block) => block.id === 'products')
    expect(products?.rows.map((row) => row[0].href)).toEqual(PRODUCTS.map((product) => absolute(productHref(product))))
  })

  it('shows each card in the reader theme, the light drawing when no preference matches', () => {
    const [hero] = cardBlocks()
    expect(renderBlock(hero)).toMatch(
      /<source media="\(prefers-color-scheme: dark\)" srcset="[^"]+\/hero\.dark\.webp"><img [^>]*src="[^"]+\/hero\.light\.webp"/
    )
  })

  it('writes every link list as Markdown links to absolute addresses', () => {
    const links = linkBlocks().flatMap((block) => block.links)
    expect(links.map((link) => /^https:\/\//.test(link.href))).toEqual(links.map(() => true))
  })

  it('writes a width as a share of the README column', () => {
    expect(columnShare(BLOCK_WIDTH)).toBe('99.2840%')
  })
})
