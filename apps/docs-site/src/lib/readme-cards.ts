/**
 * The image cards the repository's root README is built from, and the README
 * blocks that lay them out.
 *
 * GitHub renders a README in a column 838px wide and keeps only a few
 * attributes on images, so the README's designed parts are images: each card
 * is a picture of text, drawn from the site's own sources by
 * `scripts/readme-media.tsx` once for each of GitHub's themes. This module
 * declares every card once, with the words it shows, the address it opens and
 * the alternative text that carries both when the image does not load. It
 * declares the README's plain link lists too. The generator draws from it and
 * writes the README's blocks from it, and a spec fails when the README drifts.
 *
 * Only the hero and the three solutions are cards. A card is scaled with the
 * column, so on a phone its words are drawn at under half their size; the
 * ways in and the ways to take part are text, which GitHub sets legibly at
 * any width and in either theme.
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

/** GitHub's two themes; every card is drawn for each. */
export type ReadmeTheme = 'dark' | 'light'

/** The themes a card is drawn in, the one GitHub shows when no preference matches last. */
export const README_THEMES: readonly ReadmeTheme[] = ['dark', 'light']

/**
 * A card's file name in one theme.
 * @param name - The card's name, as {@link ReadmeCard.name}
 * @param theme - Which theme's drawing
 * @returns The file name under {@link README_MEDIA_DIR}
 */
export function cardFile(name: string, theme: ReadmeTheme): string {
  return `${name}.${theme}.webp`
}

/**
 * Where the README loads a card from: the committed file on the main branch, served as itself.
 * @param name - The card's name, as {@link ReadmeCard.name}
 * @param theme - Which theme's drawing
 * @returns The address of the card's WebP file
 */
export function cardSource(name: string, theme: ReadmeTheme): string {
  const path = `${README_MEDIA_DIR}/${cardFile(name, theme)}`
  return written(ADDRESSES.raw({ revision: MAIN, path }), `the raw file ${path}`)
}

/** Identifier of a README block: the stretch of the README between one pair of markers. */
export type ReadmeBlockId = 'hero' | 'products' | 'start' | 'involve'

/** One card: an image in a block, and the address it opens. */
export interface ReadmeCard {
  /** The card's name; each theme's file is {@link cardFile} of it */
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

/** A block of cards: rows, each a unit of cards that sit edge to edge, with a paragraph's space between rows. */
export interface ReadmeCardBlock {
  /** Which block */
  id: ReadmeBlockId
  /** Tells the block apart from a {@link ReadmeLinkBlock} */
  kind: 'cards'
  /** Rows, top to bottom; each row's widths add up to {@link BLOCK_WIDTH} */
  rows: readonly (readonly ReadmeCard[])[]
}

/** One entry of a link list: where it opens, named, and what the reader finds there. */
export interface ReadmeLink {
  /** The link's text */
  label: string
  /** What the reader finds there, in a few words, lowercase */
  note: string
  /** Absolute address it opens */
  href: string
}

/** A block of plain links, written as a Markdown list. */
export interface ReadmeLinkBlock {
  /** Which block */
  id: ReadmeBlockId
  /** Tells the block apart from a {@link ReadmeCardBlock} */
  kind: 'links'
  /** The entries, top to bottom */
  links: readonly ReadmeLink[]
}

/** One block of the README: cards or plain links. */
export type ReadmeBlock = ReadmeCardBlock | ReadmeLinkBlock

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

/** What a product's proof card shows: something running that backs the product, and where it opens. */
export interface ProductProof {
  /** What the card shows, in words, for the alternative text */
  detail: string
  /** The card's caption */
  title: string
  /** Where it opens, in words, for the alternative text */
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

/** The four ways into the documentation. */
export const ENTRY_LINKS: readonly ReadmeLink[] = [
  { label: 'Documentation', note: 'concepts and every API', href: absolute('/docs') },
  { label: 'Guides', note: 'tested, step by step', href: absolute('/docs/guides') },
  { label: 'Libraries', note: 'take one part on its own', href: absolute(UMBRELLA.librariesRoute) },
  { label: 'Demos', note: 'live in your browser', href: absolute('/demos') },
]

/** The four ways to take part. */
export const INVOLVE_LINKS: readonly ReadmeLink[] = [
  { label: 'Ask a question', note: 'write to the project', href: absolute('/support') },
  { label: 'Suggest an idea', note: 'a feature or a guide', href: newIssuePage() },
  { label: 'Report a bug', note: 'something that is wrong', href: newIssuePage({ template: 'bug_report.md' }) },
  { label: 'Contribute', note: 'set up and send a change', href: filePage('CONTRIBUTING.md') },
]

/**
 * The first sentence of the umbrella tagline, the line the hero shows under the proposition.
 * @returns The sentence, with its full stop
 */
export function heroLine(): string {
  return `${UMBRELLA.tagline.split('. ')[0].replace(/\.$/, '')}.`
}

/**
 * Every block of the README, in reading order.
 * @returns The hero, the product rows, the ways in and the ways to take part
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
    alt: `${UMBRELLA.name}. ${UMBRELLA.proposition} ${heroLine()} The ${UMBRELLA.name} cube, one solution on each face: ${PRODUCTS.map(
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
        alt: `${product.name} (${PRODUCT_DESCRIPTORS[product.id]}). No more “${pitch.pain}” ${pitch.fix} Its model: ${pitch.model.join(', ')}.`,
      },
      {
        name: `${product.id}-proof`,
        width: BLOCK_WIDTH - PITCH_WIDTH,
        height: PRODUCT_ROW_HEIGHT,
        href: proof.href,
        alt: `${proof.title}. ${proof.detail} ${proof.go}.`,
      },
    ]
  })
  return [
    { id: 'hero', kind: 'cards', rows: [[hero]] },
    { id: 'products', kind: 'cards', rows: products },
    { id: 'start', kind: 'links', links: ENTRY_LINKS },
    { id: 'involve', kind: 'links', links: INVOLVE_LINKS },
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
 * A card as README HTML: a link around a picture that GitHub shows in the
 * reader's theme, the light drawing being the one shown when no preference matches.
 * `align="top"` drops the gap a line box leaves under an inline image.
 * @param card - The card to lay out, with its address and alternative text
 * @returns The linked picture
 */
function renderCard(card: ReadmeCard): string {
  const img = `<img align="top" width="${columnShare(card.width)}" src="${cardSource(card.name, 'light')}" alt="${attribute(card.alt)}">`
  return `<a href="${attribute(card.href)}"><picture><source media="(prefers-color-scheme: dark)" srcset="${cardSource(card.name, 'dark')}">${img}</picture></a>`
}

/**
 * A block as README text. Cards: one centred paragraph a row, with no
 * whitespace between a row's images, so they sit edge to edge, and a
 * paragraph's space between rows. Links: a Markdown list.
 * @param block - The block to lay out
 * @returns The block's text
 */
export function renderBlock(block: ReadmeBlock): string {
  if (block.kind === 'links') return block.links.map((link) => `- [${link.label}](${link.href}): ${link.note}`).join('\n')
  return block.rows.map((row) => `<p align="center">${row.map(renderCard).join('')}</p>`).join('\n')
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
    // why: Markdown sets a list apart from the comments around it with blank lines, and the formatter keeps them
    const gap = block.kind === 'links' ? '\n\n' : '\n'
    return `${text.slice(0, from + start.length)}${gap}${renderBlock(block)}${gap}${text.slice(to)}`
  }, readme)
}
