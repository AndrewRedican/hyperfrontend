import { boundsStage } from '../src/bounds/stage'
import { defineScriptedScene } from '../src/scene/define-scene'
import { articleProfile } from './lib/article'
import { packageIdentity } from './lib/identity'

/** The package's hue. */
const identity = packageIdentity('server')

/**
 * The limits a `@hyperfrontend/server` service puts on one exchange, each
 * under the stretch it waits on.
 *
 * The limits are drawn by option name alone, never by value: what an operator
 * needs is which wait each one bounds, and a value drawn here would go stale
 * the day a default changed.
 */
export default defineScriptedScene({
  slug: 'server-bounds',
  asset: 'figure',
  outputs: ['still'],
  profile: articleProfile(448),
  hue: identity.hue,
  stage: boundsStage,
  // why: the outline is the figure's edge, so the dark and light variants clear the image around it as the portable one does
  themeOverrides: { dark: { transparent: true }, light: { transparent: true } },
  stills: [{ name: 'figure', atMs: 0, format: 'webp', quality: 84, maxBytes: 120_000 }],
  config: {
    phases: [
      { label: 'head', share: 0.8 },
      { label: 'body', share: 1.3 },
      { label: 'steps', share: 1 },
      { label: 'response', share: 1.4 },
      { label: 'idle', share: 1 },
    ],
    rows: [
      { name: 'headersTimeoutMs', note: 'the header block arrives', from: 0, to: 0 },
      { name: 'requestTimeoutMs', note: 'the whole request arrives', from: 1, to: 1, route: true },
      { name: 'readIdleTimeoutMs', note: 'each pause while the client sends', from: 1, to: 1, pause: true, route: true },
      { name: 'timeoutMs', note: 'the route returns its answer', from: 1, to: 2, route: true },
      { name: 'streamIdleTimeoutMs', note: 'each pause of your stream', from: 3, to: 3, pause: true, route: true },
      { name: 'writeIdleTimeoutMs', note: 'each wait for the client to read', from: 3, to: 3, pause: true },
      { name: 'keepAliveTimeoutMs', note: 'the next request begins', from: 4, to: 4 },
    ],
    routeTag: 'route',
    legend: ['the whole stretch', 'each pause in it', 'a route can set its own'],
  },
})
