import { displayModesStage } from '../src/display-modes/stage'
import { defineScriptedScene } from '../src/scene/define-scene'
import { articleProfile } from './lib/article'
import { packageIdentity } from './lib/identity'

/** The package's hue. */
const identity = packageIdentity('features')

/**
 * The four display modes of `@hyperfrontend/features`, side by side: where the
 * feature appears in each, and who owns its size.
 *
 * The two iframe modes are grouped apart from the two window modes, because
 * that split decides the rest: only a frame in the host's page has its size
 * reported by the host, takes a sandbox and delegated permissions, and
 * survives a cross-origin isolated feature origin.
 *
 * Verified against `libs/features/src/host/display-modes/` (the four mounts)
 * and `libs/features/src/host/sizing.ts` (the host-measured viewport, iframe
 * modes only).
 */
export default defineScriptedScene({
  slug: 'feature-display-modes',
  asset: 'figure',
  outputs: ['still'],
  profile: articleProfile(278),
  hue: identity.hue,
  stage: displayModesStage,
  // why: the outline is the figure's edge, so the dark and light variants clear the image around it as the portable one does, and the page shows through instead of a second box
  themeOverrides: { dark: { transparent: true }, light: { transparent: true } },
  stills: [{ name: 'figure', atMs: 0, format: 'webp', quality: 84, maxBytes: 120_000 }],
  config: {
    groups: [
      { name: 'An iframe in your page', span: 2 },
      { name: 'A window of its own', span: 2 },
    ],
    modes: [
      { name: 'embedded', sketch: 'inline', label: 'In your container', note: 'the host reports its size' },
      { name: 'dialog', sketch: 'pane', label: 'Over your page', note: 'the feature draws its box' },
      { name: 'popup', sketch: 'window', label: 'In its own window', note: 'the browser owns its size' },
      { name: 'standalone', sketch: 'tab', label: 'In a new tab', note: 'nothing to coordinate' },
    ],
  },
})
