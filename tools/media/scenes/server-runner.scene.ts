import { runnerStage } from '../src/runner/stage'
import { defineScriptedScene } from '../src/scene/define-scene'
import { articleProfile } from './lib/article'
import { packageIdentity } from './lib/identity'

/** The package's hue. */
const identity = packageIdentity('server')

/**
 * The life of a `@hyperfrontend/server` process under `runService`, and the
 * timeouts of its stop.
 *
 * The timeouts are drawn by order alone, never by value: what an operator
 * gets wrong is which must fit inside which, and a value drawn here would go
 * stale the day a default changed.
 */
export default defineScriptedScene({
  slug: 'server-runner',
  asset: 'figure',
  outputs: ['still'],
  profile: articleProfile(400),
  hue: identity.hue,
  stage: runnerStage,
  // why: the outline is the figure's edge, so the dark and light variants clear the image around it as the portable one does
  themeOverrides: { dark: { transparent: true }, light: { transparent: true } },
  stills: [{ name: 'figure', atMs: 0, format: 'webp', quality: 84, maxBytes: 120_000 }],
  config: {
    checks: ['release', 'immutable', 'environment'],
    checksCaption: 'Deployment checks',
    start: 'start()',
    started: 'started',
    running: 'running',
    causes: 'signal, disconnect or fault',
    stopping: 'stopping',
    exits: { boot: '78', start: '1', clean: '0' },
    exitCaption: 'Exit',
    stopNote: 'the stop begins: new connections are refused',
    bars: [
      { name: 'graceMs', note: 'requests in flight finish', share: 0.42 },
      { name: 'stopTimeoutMs', note: 'close() settles', share: 0.64 },
      { name: 'flush', note: 'output written out', from: 0.64, share: 0.88 },
      { name: 'supervisor', note: 'kill timeout, longer than all of these', share: 1, outside: true },
    ],
  },
})
