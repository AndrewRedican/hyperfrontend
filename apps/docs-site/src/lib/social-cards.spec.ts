import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { imageFacts } from './image-facts'
import { PRODUCTS } from './products'
import { SOCIAL_CARD_SIZE, solutionCard } from './social-cards'

/** Where the media recorder writes, and `copy-media` copies from into `public/media`. */
const ASSETS = resolve(process.cwd(), '../../assets')

/** The scene that draws the solution cards, whose words the alternative text repeats. */
const SCENE = readFileSync(resolve(process.cwd(), '../../tools/media/scenes/solution-cards.scene.ts'), 'utf-8')

/** The headline the scene sets on each solution's card, by the solution's id. */
const HEADLINES: ReadonlyMap<string, string> = new Map(
  [...SCENE.matchAll(/id: '(\w+)',\s*name: [\s\S]*?headline: '([^']+)'/g)].map((match) => [match[1], match[2]])
)

/**
 * What the site would serve for a card: its format and size, or null when no file is recorded.
 *
 * @param url - The card's site-relative URL
 * @returns The image's facts, or null
 */
function servedCard(url: string): ReturnType<typeof imageFacts> {
  const file = resolve(ASSETS, url.replace(/^\/media\//, 'media/'))
  return existsSync(file) ? imageFacts(readFileSync(file)) : null
}

describe('solution cards', () => {
  it.each(PRODUCTS.map((product) => [product.id]))('has a recorded %s card at the size its metadata states', (id) => {
    expect(servedCard(solutionCard(id).url)).toEqual({ format: 'png', width: SOCIAL_CARD_SIZE.width, height: SOCIAL_CARD_SIZE.height })
  })

  it.each(PRODUCTS.map((product) => [product.id]))('describes the %s card in the words the card sets', (id) => {
    expect(solutionCard(id).alt).toContain(HEADLINES.get(id) ?? `no headline for ${id} in the scene`)
  })
})
