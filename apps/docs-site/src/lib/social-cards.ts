/** The scope every package name carries, which a package's media is named without. */
const SCOPE = '@hyperfrontend/'

/**
 * The frame a link preview is shown in, which every card of the site's own is
 * drawn at: the size Open Graph consumers ask for, and the ratio they crop
 * every other image to.
 */
export const SOCIAL_CARD_SIZE = { width: 1200, height: 630 } as const

/** Where the build writes each article's card, below `public/`. */
export const ARTICLE_CARDS_DIR = 'cards/articles'

/** An image a page is shared with, as a link preview reads it. */
export interface SocialCard {
  /** Site-relative URL of the image */
  url: string
  /** Width in pixels */
  width: number
  /** Height in pixels */
  height: number
  /** What the image shows, for a reader who cannot see it */
  alt: string
}

/**
 * The card a package's pages are shared with: its identity, drawn by the
 * media recorder from the same mark, tagline and runtimes as its readme
 * banner, and copied into the site with the rest of `assets/media`.
 *
 * @param packageName - The package's registry name, with its scope
 * @param description - What the package is for, as its manifest says it
 * @returns The card, at the size it is drawn
 * @example
 * ```typescript
 * packageCard('@hyperfrontend/nexus', 'Contract-validated messaging.').url
 * // '/media/card-nexus/card.dark.png'
 * ```
 */
export function packageCard(packageName: string, description: string): SocialCard {
  const name = packageName.startsWith(SCOPE) ? packageName.slice(SCOPE.length) : packageName
  return { url: `/media/card-${name}/card.dark.png`, ...SOCIAL_CARD_SIZE, alt: `${packageName}: ${description}` }
}

/**
 * The card an article is shared with: its hero image, fitted whole into the
 * preview frame by the build, over a blurred spread of itself.
 *
 * @param slug - The article's address segment, which names its card file
 * @param heroAlt - What the hero image shows, which the card shows too
 * @returns The card, at the size the build writes it
 * @example
 * ```typescript
 * articleCard('microfrontends-from-first-principles', 'Two stick figures …').url
 * // '/cards/articles/microfrontends-from-first-principles.jpg'
 * ```
 */
export function articleCard(slug: string, heroAlt: string): SocialCard {
  return { url: `/${ARTICLE_CARDS_DIR}/${slug}.jpg`, ...SOCIAL_CARD_SIZE, alt: heroAlt }
}
