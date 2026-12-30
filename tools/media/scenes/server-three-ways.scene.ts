import { defineScriptedScene } from '../src/scene/define-scene'
import { waysStage } from '../src/ways/stage'
import { articleProfile } from './lib/article'
import { packageIdentity } from './lib/identity'

/** The package's hue. */
const identity = packageIdentity('server')

/**
 * The three ways `@hyperfrontend/server` answers a request, each built
 * on the last: a file handler, a static server, a service.
 *
 * Drawn as three equal columns, each with a row for what it adds, joined by
 * a brace and a plus sign: "everything the way before does, and these" is the
 * shape of the figure rather than a sentence under it.
 */
export default defineScriptedScene({
  slug: 'server-three-ways',
  asset: 'figure',
  outputs: ['still'],
  profile: articleProfile(306),
  hue: identity.hue,
  stage: waysStage,
  // why: the outline is the figure's edge, so the dark and light variants clear the image around it as the portable one does, and the page shows through instead of a second box
  themeOverrides: { dark: { transparent: true }, light: { transparent: true } },
  stills: [{ name: 'figure', atMs: 0, format: 'webp', quality: 84, maxBytes: 120_000 }],
  config: {
    ways: [
      { name: 'File handler', glyph: 'file', adds: ['one root folder', 'no symlinks', 'content type', 'directory index'] },
      {
        name: 'Static server',
        glyph: 'files',
        adds: ['GET and HEAD only', 'compression', 'header rules', 'hidden dotfiles', 'conditional requests'],
      },
      {
        name: 'Service',
        glyph: 'exchange',
        adds: ['async steps', 'router', 'body limits', 'streams', 'events', 'graceful stop'],
      },
    ],
  },
})
