import type { MediaProfile } from '../src/models/profile'
import type { SolutionModel } from '../src/models/solution-card'
import { defineScriptedScene } from '../src/scene/define-scene'
import { solutionCardStage } from '../src/solution-card/stage'
import { solutionCube } from './lib/cube'
import { packageIdentity, workspaceIdentity } from './lib/identity'

/**
 * The frame a link preview is shown in: 1200 by 630, the size Open Graph
 * consumers ask for and the ratio they crop every other image to. The card
 * keeps its words and its model clear of the strip a 2:1 preview trims from
 * the top and the bottom, so the one image serves both.
 */
const CARD_PROFILE: MediaProfile = {
  id: 'card',
  intent: 'the image a shared link to a solution page is previewed with',
  width: 1200,
  height: 630,
  scale: 2,
  fps: 4,
}

/** The workspace's own mark, set beside the site's name on every card. */
const site = workspaceIdentity()

/** One solution's card, in the words and the picture it is shared with. */
interface SolutionCard {
  /** The solution's id, which names its plate of the cube and its card's slug. */
  id: 'workspace' | 'forge' | 'features'
  /** Its display name. */
  name: string
  /** What kind of thing it is, in a word or two, as the site's pages call it. */
  descriptor: string
  /** The npm package a reader installs it by, whose hue and mark it wears. */
  packageName: string
  /** The command that installs it, exactly as its page gives it. */
  install: string
  /**
   * The claim the card makes. It is written for a thumbnail rather than lifted
   * from the page: the page's proposition is the link's title and description
   * already, so the image says the same thing in fewer, larger words.
   */
  headline: string
  /** How it works, drawn the way its page draws it. */
  model: SolutionModel
}

/**
 * Workspace: the affected run its page opens with. One file in `core`
 * changes; the change reaches `api`, `web` and `cli`, whose tests run, and
 * stops at a type-only import, so `types` stays dark.
 */
const WORKSPACE_MODEL: SolutionModel = {
  width: 480,
  height: 440,
  caption: 'hf affected -t test',
  footnote: '3 of 5 test tasks run, each says why',
  frames: [],
  links: [
    { from: 'core', to: 'types', tone: 'dim', dashed: true },
    { from: 'types', to: 'cli', tone: 'plain' },
    { from: 'core', to: 'cli', tone: 'lit', dashed: true },
    { from: 'core', to: 'api', tone: 'lit' },
    { from: 'api', to: 'web', tone: 'lit' },
  ],
  nodes: [
    { id: 'types', label: 'types', x: 80, y: 130, width: 130, tone: 'dim', note: 'test' },
    { id: 'cli', label: 'cli', x: 400, y: 130, width: 130, tone: 'lit', note: 'test' },
    { id: 'core', label: 'core', x: 80, y: 300, width: 130, tone: 'plain', note: 'changed', flag: true },
    { id: 'api', label: 'api', x: 240, y: 300, width: 130, tone: 'lit', note: 'test' },
    { id: 'web', label: 'web', x: 400, y: 300, width: 130, tone: 'lit', note: 'test' },
  ],
}

/**
 * Forge: the anatomy its page draws. One process in the middle, who it serves
 * on one side, what it sends on at the other, every wire meeting it.
 */
const FORGE_MODEL: SolutionModel = {
  width: 480,
  height: 440,
  footnote: 'one Node.js process, one disk',
  frames: [],
  links: ['clients', 'readers', 'people', 'mirrors', 'backups', 'webhooks'].map((id) => ({
    from: id,
    to: 'forge',
    tone: 'lit' as const,
    dashed: true,
  })),
  nodes: [
    { id: 'clients', label: 'git clients', x: 62, y: 90, width: 132, tone: 'plain' },
    { id: 'readers', label: 'readers', x: 62, y: 210, width: 132, tone: 'plain' },
    { id: 'people', label: 'people', x: 62, y: 330, width: 132, tone: 'plain' },
    { id: 'forge', label: 'forge serve', x: 240, y: 210, width: 176, height: 92, tone: 'core', mark: true },
    { id: 'mirrors', label: 'mirrors', x: 418, y: 90, width: 132, tone: 'plain' },
    { id: 'backups', label: 'backups', x: 418, y: 210, width: 132, tone: 'plain' },
    { id: 'webhooks', label: 'webhooks', x: 418, y: 330, width: 132, tone: 'plain' },
  ],
}

/**
 * Features: one host page with two features seated in it, each on its own
 * origin and in its own framework, each talking to the host over one channel.
 */
const FEATURES_MODEL: SolutionModel = {
  width: 480,
  height: 440,
  footnote: 'one typed, supervised channel each',
  frames: [{ label: 'one host page', x: 0, y: 20, width: 480, height: 380 }],
  links: [
    { from: 'host', to: 'react', tone: 'lit' },
    { from: 'host', to: 'svelte', tone: 'lit' },
  ],
  nodes: [
    { id: 'host', label: 'host', x: 240, y: 130, width: 150, tone: 'core', mark: true },
    { id: 'react', label: 'React app', x: 125, y: 300, width: 190, height: 120, tone: 'lit', note: 'its own origin' },
    { id: 'svelte', label: 'Svelte app', x: 355, y: 300, width: 190, height: 120, tone: 'lit', note: 'its own origin' },
  ],
}

/** The three solutions, in the order every surface presents them. */
const CARDS: readonly SolutionCard[] = [
  {
    id: 'workspace',
    name: 'Workspace',
    descriptor: 'Monorepos',
    packageName: '@hyperfrontend/workspace',
    install: 'npm install --save-dev @hyperfrontend/workspace',
    headline: 'Run what a change affects. Release from commits.',
    model: WORKSPACE_MODEL,
  },
  {
    id: 'forge',
    name: 'Forge',
    descriptor: 'Git hosting',
    packageName: '@hyperfrontend/forge',
    install: 'npm install @hyperfrontend/forge',
    headline: 'Host your Git yourself. Mirror it where you need it.',
    model: FORGE_MODEL,
  },
  {
    id: 'features',
    name: 'Features',
    descriptor: 'Micro-frontends',
    packageName: '@hyperfrontend/features',
    install: 'npm install @hyperfrontend/features',
    headline: 'Compose apps that deploy independently.',
    model: FEATURES_MODEL,
  },
]

/**
 * One link card per solution page, drawn from the same identity file and cube
 * model as the site, in the words and the picture that page leads with.
 *
 * Only the dark variant is recorded, as with the package cards: a card is
 * shown in feeds and chat windows of every theme, and it is drawn on the
 * documentation site's own dark ground so it reads as a page of that site
 * wherever it lands.
 */
export default CARDS.map((card) => {
  const entry = packageIdentity(card.packageName)
  return defineScriptedScene({
    slug: `card-solution-${card.id}`,
    asset: 'card',
    outputs: ['still'],
    profile: CARD_PROFILE,
    themes: ['dark'],
    hue: entry.hue,
    stage: solutionCardStage,
    // why: PNG keeps the type crisp on the flat ground; a preview is fetched before it is shown, so the budget keeps it quick to fetch
    stills: [{ name: 'card', atMs: 0, format: 'png', width: 1200, maxBytes: 300_000 }],
    config: {
      site: 'hyperfrontend',
      siteMark: site.mark,
      hue: entry.hue,
      name: card.name,
      descriptor: card.descriptor,
      headline: card.headline,
      install: card.install,
      mark: entry.mark,
      cube: solutionCube(card.id),
      model: card.model,
    },
  })
})
