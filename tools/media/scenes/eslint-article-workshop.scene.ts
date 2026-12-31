import { defineScriptedScene } from '../src/scene/define-scene'
import { workshopStage } from '../src/workshop/stage'
import { articleProfile } from './lib/article'
import { workspaceIdentity } from './lib/identity'

/** The workspace's hue. */
const identity = workspaceIdentity()

/**
 * "Ownership without simplification", from "I Replaced ESLint. The First
 * Attempt Worked. I Threw It Away."
 *
 * The first attempt in one picture: the reconstructed machine is the
 * engineer's now, and it fills the workshop to the roof; the plaque that
 * would say so is tiny and blank; the small mechanism on the bench is where
 * the second attempt starts. Its keys repeat the opening image's, access that
 * came along with the machine.
 */
export default defineScriptedScene({
  slug: 'eslint-article-workshop',
  asset: 'figure',
  outputs: ['still'],
  profile: articleProfile(440),
  hue: identity.hue,
  stage: workshopStage,
  stills: [{ name: 'figure', atMs: 0, format: 'webp', quality: 84, maxBytes: 120_000 }],
  config: {
    modules: [
      { x: 312, y: 130, w: 48, h: 44 },
      { x: 306, y: 180, w: 60, h: 50 },
      { x: 300, y: 236, w: 72, h: 58, key: true },
      { x: 300, y: 300, w: 72, h: 70 },
      { x: 396, y: 120, w: 88, h: 74 },
      { x: 388, y: 200, w: 104, h: 84, key: true },
      { x: 380, y: 290, w: 120, h: 80 },
      { x: 524, y: 112, w: 80, h: 52 },
      { x: 516, y: 170, w: 88, h: 64 },
      { x: 508, y: 240, w: 50, h: 70, key: true },
      { x: 564, y: 240, w: 48, h: 70 },
      { x: 508, y: 316, w: 104, h: 54 },
      { x: 636, y: 140, w: 60, h: 30 },
      { x: 628, y: 176, w: 76, h: 48 },
      { x: 620, y: 230, w: 92, h: 64 },
      { x: 620, y: 300, w: 92, h: 70, key: true },
    ],
  },
})
