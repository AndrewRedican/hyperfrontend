import type { MediaProfile } from '../src/models/profile'
import { cardStage } from '../src/card/stage'
import { defineScriptedScene } from '../src/scene/define-scene'
import { packageIdentity, workspaceIdentity } from './lib/identity'
import { SCOPE, workspaceLibraries } from './lib/libraries'
import { runtimeFacets, TAGLINES } from './lib/package-lines'

/**
 * The frame a link preview is shown in: 1200 by 630, the size Open Graph
 * consumers ask for and the ratio they crop every other image to.
 */
const CARD_PROFILE: MediaProfile = {
  id: 'card',
  intent: 'the image a shared link to a package page is previewed with',
  width: 1200,
  height: 630,
  scale: 2,
  fps: 4,
}

/** The workspace's own mark, set beside the site's name on every card. */
const site = workspaceIdentity()

/**
 * One link card per package in the workspace, drawn from the same identity
 * file, manifests, project configurations and taglines as its readme banner.
 * A withheld package gets one too, because the documentation site may give
 * it pages and a page of a package is shared with that package's card.
 *
 * Only the dark variant is recorded: a card is shown in feeds and chat
 * windows of every theme, and it is drawn on the documentation site's own
 * dark ground so it reads as a page of that site wherever it lands.
 */
export default workspaceLibraries().map((library) => {
  const entry = packageIdentity(library.manifest.name)
  return defineScriptedScene({
    slug: `card-${library.shortName}`,
    asset: 'card',
    outputs: ['still'],
    profile: CARD_PROFILE,
    themes: ['dark'],
    hue: entry.hue,
    stage: cardStage,
    // why: PNG keeps the type crisp on the flat ground; a preview is fetched before it is shown, so the budget keeps it quick to fetch
    stills: [{ name: 'card', atMs: 0, format: 'png', width: 1200, maxBytes: 300_000 }],
    config: {
      site: 'hyperfrontend',
      siteMark: site.mark,
      prefix: SCOPE,
      name: library.shortName,
      tagline: TAGLINES[library.manifest.name] ?? library.manifest.description ?? '',
      mark: entry.mark,
      facets: runtimeFacets(library.project.metadata?.compatibility?.environments ?? {}),
    },
  })
})
