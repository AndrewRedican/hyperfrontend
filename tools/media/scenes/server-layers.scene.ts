import { layersStage } from '../src/layers/stage'
import { defineScriptedScene } from '../src/scene/define-scene'
import { articleProfile } from './lib/article'
import { packageIdentity } from './lib/identity'

/** The package's hue. */
const identity = packageIdentity('server')

/**
 * The system overview of `@hyperfrontend/server`'s architecture page: the
 * three layers of a service, one inside the next.
 *
 * It borrows the package animation's shapes, so a reader who has watched the
 * animation meets the same process, the same panes and the same empty and
 * filled rings, now still and labelled with what each layer adds.
 */
export default defineScriptedScene({
  slug: 'server-layers',
  asset: 'figure',
  outputs: ['still'],
  profile: articleProfile(400),
  hue: identity.hue,
  stage: layersStage,
  stills: [{ name: 'figure', atMs: 0, format: 'webp', quality: 84, maxBytes: 120_000 }],
  config: {
    runner: { name: 'The runner', api: 'runService' },
    listener: { name: 'The listener', api: 'startService' },
    steps: ['health', 'cors', 'router'],
    stepsCaption: 'Steps',
    bootChecks: ['release', 'environment'],
    bootCaption: 'checked at boot',
    exitCodes: [
      { code: '0', note: 'asked to stop', tone: 'success' },
      { code: '78', note: 'bad deployment', tone: 'warning' },
      { code: '1', note: 'anything else', tone: 'danger' },
    ],
    exitCaption: 'Exit code',
    refusalNote: 'refused before any step',
    boundNote: 'every wait has a limit',
    schedules: 'schedules',
    request: 'request',
    response: 'response',
  },
})
