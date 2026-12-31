import type { MediaProfile } from '../src/models/profile'
import { bannerStage } from '../src/banner/stage'
import { defineScriptedScene } from '../src/scene/define-scene'
import { packageIdentity } from './lib/identity'
import { publishableLibraries, SCOPE } from './lib/libraries'
import { runtimeFacets, TAGLINES } from './lib/package-lines'

/**
 * The strip a banner is composed for: the width of a readme column, at a
 * height that holds a name, a line and a row of pills without crowding them.
 */
const BANNER_PROFILE: MediaProfile = {
  id: 'banner',
  intent: 'the top of a package readme, at the width npm and GitHub render it',
  width: 640,
  height: 180,
  scale: 2,
  fps: 4,
}

/**
 * How long the light behind the tile takes to come back round.
 *
 * Long enough that a reader who glances at the strip sees a still image, and
 * only one who lingers notices the ground breathing.
 */
const LOOP_MS = 12_000

/**
 * One banner per publishable package, drawn from the workspace's own identity
 * file, manifests and project configurations.
 *
 * A banner is a slow loop rather than a still: the ground behind the tile
 * drifts once round its path and joins itself, at a pace that reads as
 * stillness to a glance. The portable one tops the readme npm renders; the two
 * themed ones are there for any surface that knows its own theme.
 */
export default publishableLibraries().map((library) => {
  const entry = packageIdentity(library.manifest.name)
  return defineScriptedScene({
    slug: `banner-${library.shortName}`,
    asset: 'banner',
    outputs: ['gif'],
    profile: BANNER_PROFILE,
    hue: entry.hue,
    stage: bannerStage,
    gif: { colours: 64, lossy: 60, maxBytes: 500_000 },
    config: {
      prefix: SCOPE,
      name: library.shortName,
      tagline: TAGLINES[library.manifest.name] ?? library.manifest.description ?? '',
      mark: entry.mark,
      facets: runtimeFacets(library.project.metadata?.compatibility?.environments ?? {}),
      loopMs: LOOP_MS,
    },
  })
})
