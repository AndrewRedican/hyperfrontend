#!/usr/bin/env node
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { logger } from '@hyperfrontend/logging'
import { getAllArticles } from '../src/lib/articles'
import { ARTICLE_CARDS_DIR, SOCIAL_CARD_SIZE, articleCard } from '../src/lib/social-cards'

logger.setLogLevel('log')

const WORKSPACE_ROOT = resolve(__dirname, '../../..')
const PUBLIC_DIR = resolve(__dirname, '../public')

/** How far the spread of the hero behind the card is blurred, as a Gaussian sigma in pixels. */
const SPREAD_BLUR = 36

/**
 * Where a site-relative image is read from: `/media/` is copied in from the
 * workspace's `assets/media` at build time, so it is read at its source and
 * the cards do not depend on the copy having run first.
 *
 * @param url - Site-relative URL of the image
 * @returns Absolute path of the file
 */
function sourceOf(url: string): string {
  return url.startsWith('/media/') ? join(WORKSPACE_ROOT, 'assets', url) : join(PUBLIC_DIR, url)
}

/**
 * Fit an article's hero whole into the frame a link preview is shown in.
 *
 * A hero is drawn at whatever shape the article needs, from a banner more than
 * three times as wide as it is tall to one only half as wide again. Cropping
 * either to the preview's ratio cuts off a title or a figure, so the hero is
 * kept whole and the rest of the frame is filled with a blurred spread of the
 * hero itself, which continues its colours rather than boxing it in.
 *
 * @param hero - Absolute path of the hero image
 * @param target - Absolute path the card is written to
 */
async function drawCard(hero: string, target: string): Promise<void> {
  const { width, height } = SOCIAL_CARD_SIZE
  const spread = await sharp(hero).resize(width, height, { fit: 'cover' }).blur(SPREAD_BLUR).toBuffer()
  const whole = await sharp(hero).resize(width, height, { fit: 'inside' }).toBuffer()
  await sharp(spread)
    .composite([{ input: whole, gravity: 'center' }])
    .jpeg({ quality: 86, mozjpeg: true })
    .toFile(target)
}

/**
 * Write every article's link card under `public/`, from its hero image.
 *
 * The cards are derived, never committed: each is drawn again on every build
 * from the hero the article names, so a card cannot fall behind its hero. An
 * article that names no hero gets no card, and the metadata check fails it.
 */
async function generateArticleCards(): Promise<void> {
  const dir = join(PUBLIC_DIR, ARTICLE_CARDS_DIR)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const articles = getAllArticles().filter((article) => article.heroImage !== '')
  for (const article of articles) {
    await drawCard(sourceOf(article.heroImage), join(PUBLIC_DIR, articleCard(article.slug, article.heroAlt).url))
  }
  logger.log(`🖼️  Drew ${articles.length} article card(s) into public/${ARTICLE_CARDS_DIR}`)
}

if (require.main === module) {
  generateArticleCards().catch((error: unknown) => {
    logger.error(error)
    process.exit(1)
  })
}

export { generateArticleCards }
