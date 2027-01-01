/**
 * The image cards the repository's root README is built from, and the README
 * blocks that lay them out.
 *
 * GitHub renders a README in a column 838px wide and keeps only a few
 * attributes on images, so the README's designed parts are images: each card
 * is a picture of text, drawn from the site's own sources by
 * `scripts/readme-media.tsx`. This module declares every card once, with the
 * words it shows, the address it opens and the alternative text that carries
 * both when the image does not load. The generator draws from it and writes
 * the README's blocks from it, and a spec fails when the README drifts.
 *
 * @module lib/readme-cards
 */

import type { DemoManifestEntry } from './demo-manifest'
import type { ProductId } from './products'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { STATIONS } from '../components/products/workspace/workspace-content'
import { DEMO_MANIFEST, demoHref } from './demo-manifest'
import { PRODUCT_PITCHES } from './product-pitch'
import { getProduct, PRODUCTS, productHref, UMBRELLA } from './products'
import { ADDRESSES, filePage, MAIN, newIssuePage, written } from './repository'
import { SITE_URL } from './site'

/** Width of GitHub's README column on a desktop, in CSS pixels. */
export const README_COLUMN = 838

/** Width every block is drawn at: the column less 6px, so rounding never wraps a row. */
export const BLOCK_WIDTH = 832

/** Workspace path of the committed cards. */
export const README_MEDIA_DIR = 'assets/media/readme'

/**
 * Where the README loads a card from: the committed file on the main branch, served as itself.
 * @param name - The card's file name without extension
 * @returns The address of the card's WebP file
 */
export function cardSource(name: string): string {
  const path = `${README_MEDIA_DIR}/${name}.webp`
  return written(ADDRESSES.raw({ revision: MAIN, path }), `the raw file ${path}`)
}

/** Identifier of a README block: the stretch of the README between one pair of markers. */
export type ReadmeBlockId = 'hero' | 'products' | 'start' | 'involve'

/** One card: an image in a block, and the address it opens. */
export interface ReadmeCard {
  /** File name without extension, under {@link README_MEDIA_DIR} */
  name: string
  /** Drawn width in CSS pixels; the README sets it as a share of {@link README_COLUMN} */
  width: number
  /** Drawn height in CSS pixels */
  height: number
  /** Absolute address the card opens */
  href: string
  /** What the card says and where it leads, for a reader who cannot see it */
  alt: string
}

/** One block: rows of cards that sit edge to edge and read as one piece. */
export interface ReadmeBlock {
  /** Which block */
  id: ReadmeBlockId
  /** Rows, top to bottom; each row's widths add up to {@link BLOCK_WIDTH} */
  rows: readonly (readonly ReadmeCard[])[]
}

/** A product in a few words, as its product page names it. */
export const PRODUCT_DESCRIPTORS: Record<ProductId, string> = {
  workspace: 'Monorepos',
  forge: 'Git hosting',
  features: 'Micro-frontends',
}

/** Width of a product's pitch card; its proof card takes the rest of the row. */
export const PITCH_WIDTH = 496

/** Height of a product row. */
export const PRODUCT_ROW_HEIGHT = 262

/** Height of the hero card. */
export const HERO_HEIGHT = 392

/** Height of an entry or community tile. */
export const TILE_HEIGHT = 118

/** What a product's proof card shows: something running that backs the product, and where it opens. */
export interface ProductProof {
  /** What the card shows, in words, for the alternative text */
  detail: string
  /** The card's heading */
  title: string
  /** The card's link label */
  go: string
  /** Where it opens */
  href: string
}

/** The demo the Features proof card shows: its picture is a still of this demo. */
export const PROOF_DEMO = requireDemo('koi-pond')

/**
 * A demo of the manifest, by slug.
 * @param slug - The demo's route segment in the manifest
 * @returns The manifest entry with that slug
 * @throws {Error} When the manifest has no such demo
 */
function requireDemo(slug: string): DemoManifestEntry {
  const demo = DEMO_MANIFEST.find((entry) => entry.slug === slug)
  if (demo === undefined) throw createError(`The demo manifest has no ${slug}`)
  return demo
}

/**
 * An absolute address for a site route or a URL.
 * @param href - Site-relative route or absolute URL
 * @returns The absolute address, with a trailing slash on a site route
 */
export function absolute(href: string): string {
  if (/^https?:\/\//.test(href)) return href
  const [path, fragment] = href.split('#')
  const slashed = path.endsWith('/') ? path : `${path}/`
  return `${SITE_URL}${slashed}${fragment === undefined ? '' : `#${fragment}`}`
}

/**
 * The address a reader would type for a URL: no scheme, no trailing slash.
 * @param href - Absolute URL
 * @returns The host and path
 */
export function address(href: string): string {
  return href.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
}

/**
 * The proof a product's card shows.
 *
 * Workspace opens the repository's own runs, Forge opens this repository on
 * the running Forge instance, and Features opens the koi pond, whose apps are each in a different framework.
 * @param id - Which product's card
 * @returns The card's heading, link label, description and address
 */
export function productProof(id: ProductId): ProductProof {
  const { evidence } = getProduct(id)
  if (id === 'workspace') {
    const runs = evidence[1]
    return {
      detail: STATIONS.map((station) => `${station.name}: ${station.command}.`).join(' '),
      title: 'Every package here ships through it',
      go: 'The runs on main',
      href: absolute(runs.href),
    }
  }
  if (id === 'forge') {
    const [instance, mirror] = evidence
    return { detail: mirror.proves, title: `${instance.label} serves this repository`, go: 'Open the mirror', href: absolute(mirror.href) }
  }
  return {
    detail: `${PROOF_DEMO.title}: ${PROOF_DEMO.summary}`,
    title: `${PROOF_DEMO.frameworks.length} frameworks, one pond, live`,
    go: 'Open the demo',
    href: absolute(demoHref(PROOF_DEMO)),
  }
}

/** An entry or community tile. */
export interface ReadmeTile {
  /** File name without extension */
  name: string
  /** Which line icon it carries */
  icon: 'docs' | 'guides' | 'libraries' | 'demos' | 'question' | 'idea' | 'bug' | 'contribute'
  /** What it opens, in a word */
  label: string
  /** What the reader finds there, in a few words */
  note: string
  /** Hue of its glow and icon, in degrees */
  hue: number
  /** Where it opens */
  href: string
}

/** The four ways into the documentation. */
export const ENTRY_TILES: readonly ReadmeTile[] = [
  { name: 'start-docs', icon: 'docs', label: 'Documentation', note: 'Concepts and every API', hue: 217, href: absolute('/docs') },
  { name: 'start-guides', icon: 'guides', label: 'Guides', note: 'Tested, step by step', hue: 262, href: absolute('/docs/guides') },
  {
    name: 'start-libraries',
    icon: 'libraries',
    label: 'Libraries',
    note: 'Take one part on its own',
    hue: 190,
    href: absolute(UMBRELLA.librariesRoute),
  },
  { name: 'start-demos', icon: 'demos', label: 'Demos', note: 'Live in your browser', hue: 160, href: absolute('/demos') },
]

/** The four ways to take part. */
export const INVOLVE_TILES: readonly ReadmeTile[] = [
  { name: 'involve-question', icon: 'question', label: 'Ask', note: 'Write to the project', hue: 217, href: absolute('/support') },
  { name: 'involve-idea', icon: 'idea', label: 'Suggest', note: 'A feature or a guide', hue: 45, href: newIssuePage() },
  {
    name: 'involve-bug',
    icon: 'bug',
    label: 'Report',
    note: 'Something that is wrong',
    hue: 0,
    href: newIssuePage({ template: 'bug_report.md' }),
  },
  {
    name: 'involve-contribute',
    icon: 'contribute',
    label: 'Contribute',
    note: 'Set up and send a change',
    hue: 150,
    href: filePage('CONTRIBUTING.md'),
  },
]

/**
 * The first sentence of the umbrella tagline, the line the hero shows under the proposition.
 * @returns The sentence, with its full stop
 */
export function heroLine(): string {
  return `${UMBRELLA.tagline.split('. ')[0].replace(/\.$/, '')}.`
}

/**
 * A row of tiles that fills a block's width.
 * @param tiles - The tiles, left to right
 * @returns The row's cards
 */
function tileRow(tiles: readonly ReadmeTile[]): ReadmeCard[] {
  return tiles.map((tile) => ({
    name: tile.name,
    width: BLOCK_WIDTH / tiles.length,
    height: TILE_HEIGHT,
    href: tile.href,
    alt: `${tile.label}: ${tile.note.charAt(0).toLowerCase()}${tile.note.slice(1)}`,
  }))
}

/**
 * Every block of the README, in reading order.
 * @returns The hero, the product rows, the entry tiles and the community tiles
 * @example
 * ```typescript
 * readmeBlocks().map((block) => block.id) // ['hero', 'products', 'start', 'involve']
 * ```
 */
export function readmeBlocks(): ReadmeBlock[] {
  const hero: ReadmeCard = {
    name: 'hero',
    width: BLOCK_WIDTH,
    height: HERO_HEIGHT,
    href: SITE_URL,
    alt: `${UMBRELLA.name}. ${UMBRELLA.proposition} ${heroLine()} The ${UMBRELLA.name} cube, one product on each face: ${PRODUCTS.map(
      (product) => `${product.name} (${PRODUCT_DESCRIPTORS[product.id]})`
    ).join(', ')}.`,
  }
  const products = PRODUCTS.map((product): ReadmeCard[] => {
    const pitch = PRODUCT_PITCHES[product.id]
    const proof = productProof(product.id)
    return [
      {
        name: `${product.id}-pitch`,
        width: PITCH_WIDTH,
        height: PRODUCT_ROW_HEIGHT,
        href: absolute(productHref(product)),
        alt: `${product.name} (${PRODUCT_DESCRIPTORS[product.id]}). No more “${pitch.pain}” ${pitch.fix} Its model: ${pitch.model.join(', ')}. Why ${product.name}.`,
      },
      {
        name: `${product.id}-proof`,
        width: BLOCK_WIDTH - PITCH_WIDTH,
        height: PRODUCT_ROW_HEIGHT,
        href: proof.href,
        alt: `Running now: ${proof.title}. ${proof.detail} ${proof.go}.`,
      },
    ]
  })
  return [
    { id: 'hero', rows: [[hero]] },
    { id: 'products', rows: products },
    { id: 'start', rows: [tileRow(ENTRY_TILES)] },
    { id: 'involve', rows: [tileRow(INVOLVE_TILES)] },
  ]
}

/**
 * A card's width as a share of the README column, the form GitHub keeps and scales.
 * @param width - Drawn width in CSS pixels
 * @returns A percentage, to four decimals
 */
export function columnShare(width: number): string {
  return `${((width / README_COLUMN) * 100).toFixed(4)}%`
}

/**
 * Escapes text for an HTML attribute.
 * @param text - Any text
 * @returns The text with `&`, `"`, `<` and `>` escaped
 */
function attribute(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * A block as README HTML: one centred paragraph, rows joined by line breaks,
 * and no whitespace between images, so the cards sit edge to edge.
 * `align="top"` drops the gap a line box leaves under an inline image.
 * @param block - The rows of cards to lay out
 * @returns The paragraph
 */
export function renderBlock(block: ReadmeBlock): string {
  const rows = block.rows.map((row) =>
    row
      .map(
        (card) =>
          `<a href="${attribute(card.href)}"><img align="top" width="${columnShare(card.width)}" src="${cardSource(card.name)}" alt="${attribute(card.alt)}"></a>`
      )
      .join('')
  )
  return `<p align="center">${rows.join('<br>')}</p>`
}

/**
 * The markers a block sits between in the README.
 * @param id - Which block's markers
 * @returns Its opening and closing comments
 */
export function blockMarkers(id: ReadmeBlockId): readonly [string, string] {
  const name = id.toUpperCase()
  return [`<!-- README-CARDS:${name}:START -->`, `<!-- README-CARDS:${name}:END -->`]
}

/**
 * The README with every block rewritten between its markers.
 * @param readme - The README's current text
 * @returns The README as the declarations lay it out
 * @throws {Error} When a block's markers are missing
 */
export function writeBlocks(readme: string): string {
  return readmeBlocks().reduce((text, block) => {
    const [start, end] = blockMarkers(block.id)
    const from = text.indexOf(start)
    const to = text.indexOf(end)
    if (from < 0 || to < from) throw createError(`README.md has no ${start} … ${end} pair`)
    return `${text.slice(0, from + start.length)}\n${renderBlock(block)}\n${text.slice(to)}`
  }, readme)
}
