import type { MediaProfile } from '../src/models/profile'
import type { SiteSolution } from '../src/models/site-card'
import { defineScriptedScene } from '../src/scene/define-scene'
import { siteCardStage } from '../src/site-card/stage'
import { brandCube, solutionCube } from './lib/cube'
import { packageIdentity, workspaceIdentity } from './lib/identity'

/**
 * The frame a link preview is shown in: 1200 by 630, the size Open Graph
 * consumers ask for. The card keeps its words and its cube clear of the strip
 * a 2:1 preview trims from the top and the bottom, so the one image serves
 * both the Open Graph and the X card.
 */
const CARD_PROFILE: MediaProfile = {
  id: 'card',
  intent: 'the image a shared link to a page of the site with no card of its own is previewed with',
  width: 1200,
  height: 630,
  scale: 2,
  fps: 4,
}

/** The workspace's own mark, set beside the site's name, as on every card. */
const site = workspaceIdentity()

/**
 * The three solutions, in the order every surface presents them, named and
 * described as their own cards name and describe them.
 */
const SOLUTIONS: readonly SiteSolution[] = [
  { id: 'workspace', name: 'Workspace', descriptor: 'Monorepos', packageName: '@hyperfrontend/workspace' },
  { id: 'forge', name: 'Forge', descriptor: 'Git hosting', packageName: '@hyperfrontend/forge' },
  { id: 'features', name: 'Features', descriptor: 'Micro-frontends', packageName: '@hyperfrontend/features' },
].map(({ packageName, ...solution }) => ({ ...solution, hue: packageIdentity(packageName).hue, cube: solutionCube(solution.id) }))

/**
 * The card every page without one of its own is shared with: the claim the
 * home page opens with, what the project is, its three solutions, and the
 * brand cube with a plate for each.
 *
 * Only the dark variant is recorded, as with the other cards: it is drawn on
 * the documentation site's own dark ground so it reads as a page of that site
 * in a feed or a chat window of either theme.
 */
export default defineScriptedScene({
  slug: 'card-site',
  asset: 'card',
  outputs: ['still'],
  profile: CARD_PROFILE,
  themes: ['dark'],
  hue: site.hue,
  stage: siteCardStage,
  // why: PNG keeps the type crisp on the flat ground; a preview is fetched before it is shown, so the budget keeps it quick to fetch
  stills: [{ name: 'card', atMs: 0, format: 'png', width: 1200, maxBytes: 300_000 }],
  config: {
    site: 'hyperfrontend',
    siteMark: site.mark,
    // why: the home page's proposition, UMBRELLA.proposition in apps/docs-site/src/lib/products.ts; a docs-site spec holds the two together
    headline: 'Build on your own terms.',
    lead: 'Open-source TypeScript tooling to build, host and compose your code.',
    solutions: SOLUTIONS,
    cube: brandCube(),
  },
})
