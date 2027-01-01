import type { ProductId } from './products'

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
 * What the site's own card shows, for a reader who cannot see it: its words,
 * then its picture. The words are the card's own, set by
 * `tools/media/scenes/site-card.scene.ts`; a spec holds the two together.
 */
export const SITE_CARD_ALT =
  'hyperfrontend: Build on your own terms. Open-source TypeScript tooling to build, host and compose your code: Workspace for monorepos, Forge for Git hosting and Features for micro-frontends. Beside it, the brand cube with a face in each one’s colour.'

/**
 * The card a page is shared with when nothing nearer covers it: the claim the
 * home page opens with, the three solutions, and the brand cube, drawn by the
 * media recorder and copied into the site with the rest of `assets/media`.
 */
export const SITE_CARD: SocialCard = { url: '/media/card-site/card.dark.png', ...SOCIAL_CARD_SIZE, alt: SITE_CARD_ALT }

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

/**
 * What each solution's card shows, for a reader who cannot see it: its words,
 * then its picture. The words are the card's own, set by
 * `tools/media/scenes/solution-cards.scene.ts`; a spec holds the two together.
 */
export const SOLUTION_CARD_ALT: Readonly<Record<ProductId, string>> = {
  workspace:
    'Workspace, monorepos: Run what a change affects. Release from commits. Beside it, hf affected -t test over five projects: core changed, and the tests of api, web and cli run while types stays dark.',
  forge:
    'Forge, Git hosting: Host your Git yourself. Mirror it where you need it. Beside it, one forge serve process wired to Git clients, readers and people on one side, and mirrors, backups and webhooks on the other.',
  features:
    'Features, micro-frontends: Compose apps that deploy independently. Beside it, one host page with a React app and a Svelte app seated in it, each on its own origin and joined to the host by its own channel.',
}

/**
 * The card a solution's page is shared with: its claim, its install command
 * and the picture of how it works, drawn by the media recorder in the
 * solution's hue and copied into the site with the rest of `assets/media`.
 *
 * @param id - Which of the three solutions the card is drawn for
 * @returns The card, at the size it is drawn
 * @example
 * ```typescript
 * solutionCard('forge').url
 * // '/media/card-solution-forge/card.dark.png'
 * ```
 */
export function solutionCard(id: ProductId): SocialCard {
  return { url: `/media/card-solution-${id}/card.dark.png`, ...SOCIAL_CARD_SIZE, alt: SOLUTION_CARD_ALT[id] }
}
