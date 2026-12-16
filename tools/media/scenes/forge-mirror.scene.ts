import { mirrorStage } from '../src/mirror/stage'
import { defineScriptedScene } from '../src/scene/define-scene'
import { packageIdentity } from './lib/identity'

/** The package's hue and mark. */
const identity = packageIdentity('forge')

/**
 * The repository lives at home, and the other host holds a copy.
 *
 * The package's first claim is that your code no longer depends on somebody
 * else's host, so the frame shows one going away. A commit leaves the machine
 * on the left and lands in the history on your own host, and a copy of it
 * goes on to the one on the right. Then that host goes dark: its outline
 * empties and the wire to it is cut. Two more commits are pushed and land at
 * home as before, and their copies wait at the break. When the host answers
 * again the copies cross and both histories are the same. The loop ends on
 * the frame it starts from.
 *
 * Verified on 2026-12-15 against `libs/forge/src/service/pushes/record.ts`
 * (a recorded push asks for one run of the repository's push mirror),
 * `libs/forge/src/service/mirror/push.ts` (a run sends every ref the remote
 * lacks, and a failed run is tried again, ten attempts with the wait doubling
 * from 10 s to 10 min) and `libs/forge/src/service/commands` (the command is
 * `forge serve`). The outage here is shorter than those waits: the order of
 * events is the product's, the timing the scene's own.
 */
export default defineScriptedScene({
  slug: 'forge-mirror',
  asset: 'hero',
  outputs: ['gif', 'still'],
  profile: 'compact',
  hue: identity.hue,
  stage: mirrorStage,
  holdMs: 1_000,
  gif: { colours: 56, lossy: 60, maxBytes: 270_000 },
  stills: [{ name: 'poster', atMs: 4_350, format: 'webp', quality: 82, maxBytes: 40_000 }],
  config: {
    mark: identity.mark,
    source: 'git push',
    home: 'forge serve',
    mirror: 'github.com',
    pushes: [{ atMs: 300 }, { atMs: 2_450 }, { atMs: 3_500 }],
    outage: { fromMs: 1_950, untilMs: 4_900 },
  },
})
