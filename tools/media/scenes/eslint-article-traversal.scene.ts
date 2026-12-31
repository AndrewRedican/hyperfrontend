import { defineScriptedScene } from '../src/scene/define-scene'
import { traversalStage } from '../src/traversal/stage'
import { articleProfile } from './lib/article'
import { workspaceIdentity } from './lib/identity'

/** The workspace's hue. */
const identity = workspaceIdentity()

/**
 * "One traversal, many rules", from "I Replaced ESLint. The First Attempt
 * Worked. I Threw It Away."
 *
 * The second engine's whole design in one picture: configuration chooses the
 * rules a file needs and only those load; the file is parsed once; one walk
 * of the tree hands every node to the rules listening for its kind; reports
 * and fixes come out, and a fix that changes the text goes round again, at
 * most ten times. The note under the walk keeps the figure honest about the
 * three rules that still ask for control flow.
 */
export default defineScriptedScene({
  slug: 'eslint-article-traversal',
  asset: 'figure',
  outputs: ['still'],
  profile: articleProfile(352),
  hue: identity.hue,
  stage: traversalStage,
  stills: [{ name: 'figure', atMs: 0, format: 'webp', quality: 84, maxBytes: 120_000 }],
  config: {
    config: { title: 'Configuration', note: 'for this file' },
    rules: { title: 'Enabled rules', note: 'loaded only when selected' },
    selects: 'selects',
    source: { title: 'Source', note: 'one file' },
    parser: { title: 'Parser', note: 'per language' },
    traversal: { title: 'One traversal', note: 'scope and control flow on request' },
    kinds: [
      { kind: 'CallExpression', listeners: 3 },
      { kind: 'ImportDeclaration', listeners: 2 },
      { kind: 'Identifier', listeners: 1 },
    ],
    output: { title: 'Reports', note: 'and fixes' },
    loop: 'fixed text is parsed again, at most ten passes',
  },
})
