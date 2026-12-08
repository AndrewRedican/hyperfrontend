/**
 * The parts of a library README several rules read: the centred badge block it opens with and
 * the one-line description that follows it.
 *
 * @module rules/workspace/shared/readme
 */

import type { ReadBadge, ReadmeBadge } from '@hyperfrontend/package/readme/badges'
import { LIBRARY_BADGES, readBadge } from '@hyperfrontend/package/readme/badges'

/** A run of centred paragraphs. */
export interface CentredBlock {
  /** The lines of the block, joined. */
  readonly text: string
  /** The 1-based line the block opens on. */
  readonly startLine: number
  /** The 1-based line it closes on. */
  readonly endLine: number
}

/** A line of the README with its position. */
export interface ReadmeLine {
  /** The line, trimmed. */
  readonly text: string
  /** Its 1-based line number. */
  readonly line: number
}

/** An image of a text: a Markdown image's target, or an HTML `src` or the first candidate of a `srcset`. */
const IMAGE_SOURCES = /!\[[^\]]*\]\(([^)\s]+)[^)]*\)|(?:src|srcset)=["']([^"']+)["']/g

/**
 * The images a text shows, as their addresses are written.
 *
 * @param text - The text read for images
 * @returns Each image's address, in order
 */
export function imageSources(text: string): string[] {
  return [...text.matchAll(IMAGE_SOURCES)].map((match) => (match[1] ?? match[2] ?? '').trim().split(/[\s,]/)[0] ?? '')
}

/**
 * The badges a text shows: each of its images that is one of the library badges, with what it names.
 *
 * @param text - The text read for badges
 * @returns The badges, in order
 */
export function shownBadges(text: string): ReadBadge[] {
  return imageSources(text).flatMap((source) => readBadge(source) ?? [])
}

/** The badges a library README carries, in the order their absence is reported. */
export const REQUIRED_BADGES: readonly ReadmeBadge[] = LIBRARY_BADGES

/**
 * Whether a line opens a centred paragraph.
 *
 * @param line - The line, trimmed and lower-cased
 * @returns True for `<p align="center">`
 */
function opensCentred(line: string): boolean {
  return line.startsWith('<p') && line.includes('align="center"')
}

/**
 * The centred blocks of a README: each run of adjacent `<p align="center">` paragraphs.
 *
 * @param content - The README
 * @returns The blocks in order
 */
export function centredBlocks(content: string): CentredBlock[] {
  const lines = content.split(/\r?\n/)
  const blocks: CentredBlock[] = []
  let startLine = -1
  let collected: string[] = []
  lines.forEach((line, index) => {
    const trimmed = line.trim().toLowerCase()
    if (startLine === -1 && opensCentred(trimmed)) {
      startLine = index + 1
      collected = []
    }
    if (startLine === -1) return
    collected.push(line)
    if (!trimmed.includes('</p>') || (index + 1 < lines.length && opensCentred(lines[index + 1].trim().toLowerCase()))) return
    blocks.push({ text: collected.join('\n'), startLine, endLine: index + 1 })
    startLine = -1
  })
  return blocks
}

/**
 * The badge block of a README: the first centred block carrying a badge, else the first block.
 *
 * @param content - The README
 * @returns The block, or null when the README has no centred block
 */
export function badgeBlock(content: string): CentredBlock | null {
  const blocks = centredBlocks(content)
  return blocks.find((block) => shownBadges(block.text).length > 0) ?? blocks[0] ?? null
}

/**
 * The description a README opens with: the first prose line after the badge block, images and
 * HTML skipped, nothing when a heading comes first.
 *
 * @param content - The README
 * @param afterLine - The 1-based line the badge block closes on
 * @returns The line, or null
 */
export function shortDescription(content: string, afterLine: number): ReadmeLine | null {
  const lines = content.split(/\r?\n/)
  for (let index = afterLine; index < lines.length; index += 1) {
    const text = lines[index].trim()
    if (text === '' || text.startsWith('![') || text.startsWith('<')) continue
    return text.startsWith('#') ? null : { text, line: index + 1 }
  }
  return null
}
