/**
 * Why a developer would reach for each product: the pain it ends, the fix in
 * a line, the model behind it, the guide that proves it in minutes, and a set
 * of real situations for product pages, the README or campaigns to draw on.
 *
 * @module lib/product-pitch
 */

import type { ProductId } from './products'

/** Which way the model's parts talk: a pipeline, or two sides of one conversation. */
export type ModelFlow = 'one-way' | 'two-way'

/** One real situation a product resolves, told as the pain and then the way out. */
export interface Situation {
  /** Stable identifier: product pages look situations up by it, so renaming one breaks them */
  id: string
  /** What hurts, in the reader's own terms */
  pain: string
  /** How the product ends it, in one sentence */
  resolution: string
  /**
   * The documentation that backs the resolution, or null when nothing yet
   * does. A situation without backing is kept as a lead, never published.
   */
  backedBy: string | null
}

/** A product's pitch: the headline pair, its model, its proving guide and its situations. */
export interface ProductPitch {
  /** The pain, as few words as it takes to wince */
  pain: string
  /** The fix, as few words as it takes to want it */
  fix: string
  /** The product's shape in three parts, the product itself in the middle */
  model: readonly [string, string, string]
  /** How the model's parts talk */
  flow: ModelFlow
  /** Slug of the guide that takes a reader from the pain to the fix */
  guide: string
  /** Real situations, each told as pain and way out */
  situations: readonly Situation[]
}

/** A pain one of the focused libraries ends, and the guide that ends it. */
export interface FocusedPain {
  /** The pain, in a few words a reader recognises */
  pain: string
  /** Slug of the guide that ends it */
  guide: string
}

/** Each product's pitch. */
export const PRODUCT_PITCHES: Record<ProductId, ProductPitch> = {
  workspace: {
    pain: 'Every test, for a one-line change.',
    fix: 'Only what the change reaches. And why.',
    model: ['your change', 'import graph', 'affected tasks'],
    flow: 'one-way',
    guide: 'set-up-a-monorepo-and-test-only-what-changed',
    situations: [
      {
        id: 'everything-reruns',
        pain: 'A one-line change in a shared helper, and CI runs every test again.',
        resolution: 'hf follows imports file by file and runs only the tasks the change reaches.',
        backedBy: '/docs/libraries/workspace',
      },
      {
        id: 'unexplained-skip',
        pain: 'CI skipped a test and nobody can say why.',
        resolution: 'Every task a change selects or skips carries the rule and the file behind the decision.',
        backedBy: '/docs/libraries/workspace',
      },
      {
        id: 'type-only-import',
        pain: 'A type changes and the whole suite reruns for it.',
        resolution: 'A type-only import reaches neither the test nor the lint target.',
        backedBy: '/docs/libraries/workspace/architecture',
      },
      {
        id: 'release-ritual',
        pain: 'Release day: bump versions by hand, pin the dependents, write the changelog, hope they agree.',
        resolution: 'The version flow reads conventional commits, pins dependents, writes the changelog and commits the bump.',
        backedBy: '/docs/guides/release-libraries-from-their-commits',
      },
      {
        id: 'six-tools',
        pain: 'A task runner, changesets, a linter, a test runner, commit checks and hooks: six configurations that must agree.',
        resolution: 'Targets named once in hf.json cover the tasks, the releases, the scaffolding and the Git hooks.',
        backedBy: '/docs/guides/from-an-empty-folder-to-a-released-package',
      },
      {
        id: 'works-here-breaks-there',
        pain: 'The package passes in the repository and breaks for whoever installs it.',
        resolution: 'An e2e check runs against the packed tarball, the way a consumer installs it.',
        backedBy: '/docs/libraries/workspace',
      },
      {
        id: 'silent-hooks',
        pain: 'A Git hook skips a check and nobody notices.',
        resolution: 'Hooks are typed steps in one hooks.config.ts, and a skip is never silent.',
        backedBy: '/docs/libraries/workspace',
      },
      {
        id: 'plugin-systems',
        pain: 'Extending the build tool means learning its plugin system.',
        resolution: 'Your own executors and generators are a TypeScript function and a schema, loaded from source.',
        backedBy: '/docs/guides/add-your-own-executor-and-generator',
      },
    ],
  },
  forge: {
    pain: 'Your host goes down. Your work stops.',
    fix: 'Serve it yourself. Mirror it where you need it.',
    // why: mirrors run both ways, following another host or pushing to one, and git.hyperfrontend.dev follows GitHub, so a one-way push arrow would claim more than the live instance does
    model: ['git clients', 'your server', 'other hosts'],
    flow: 'two-way',
    guide: 'mirror-a-repository-with-github',
    situations: [
      {
        id: 'only-copy',
        pain: 'The only complete copy of your code is on a host somebody else runs.',
        resolution: 'Forge serves your repositories from your own server to any Git client over HTTP.',
        backedBy: '/docs/libraries/forge',
      },
      {
        id: 'outage-lockout',
        pain: 'An outage, a locked account or a change of terms stops your work.',
        resolution: 'Push to your own host; Forge keeps the mirror in step and retries while the other side is down.',
        backedBy: '/docs/guides/mirror-a-repository-with-github',
      },
      {
        id: 'platform-weight',
        pain: 'Self-hosting usually means a whole platform, with its own database server and upgrade routine.',
        resolution: 'Forge is one Node.js process on one disk: no database server and no container platform.',
        backedBy: '/docs/libraries/forge',
      },
      {
        id: 'untested-backups',
        pain: 'A restore that half works, discovered on the day you need it.',
        resolution: 'A restore checks every object, bundle and ref against the backup, and runs whole or not at all.',
        backedBy: '/docs/libraries/forge/architecture',
      },
      {
        id: 'host-in-the-script',
        pain: 'Your release script spells out one host’s links and API.',
        resolution: 'The host becomes a value your tool is handed, with links and pull requests on GitHub, GitLab and Forgejo.',
        backedBy: '/docs/guides/make-a-tool-work-with-any-git-host',
      },
      {
        id: 'migration-weekend',
        pain: 'Moving hosts sounds like a migration weekend.',
        resolution: 'Start beside what you have: let Forge follow the repository, and push to it when you are ready.',
        backedBy: '/docs/libraries/forge',
      },
      {
        id: 'unverified-webhooks',
        pain: 'Webhook deliveries you cannot tell from forgeries.',
        resolution: 'One call verifies and reads a delivery from GitHub, GitLab, Forgejo or Forge into the same event.',
        backedBy: '/docs/guides/receive-your-git-hosts-webhooks-safely',
      },
    ],
  },
  features: {
    pain: 'One release. Every team waits.',
    fix: 'Each app ships alone. One contract joins them.',
    model: ['host page', 'typed contract', 'any framework'],
    flow: 'two-way',
    guide: 'compose-independent-features',
    // why: ported from the microfrontend-era landing carousel; each claim was rechecked against the features, nexus and network-protocol documentation on 1 January 2027, and reworded where the implementation says something narrower
    situations: [
      {
        id: 'blocked-on-platform',
        pain: 'Teams in different timezones, sprints and priorities. Someone is always waiting on someone else.',
        resolution: 'Each team ships on its own schedule; the contract is all they share.',
        backedBy: '/docs/libraries/features',
      },
      {
        id: 'stuck-upgrade',
        pain: 'You want to upgrade React, but another team is still on 17 and nobody touches it until Q3.',
        resolution: 'Each feature carries its own stack, so each team upgrades when it suits them.',
        backedBy: '/docs/libraries/features',
      },
      {
        id: 'legacy-rewrite',
        pain: 'Rewriting a legacy app burns months reverse-engineering forgotten behaviour.',
        resolution: 'Turn the old app into a feature as it is, and migrate when it actually matters.',
        backedBy: '/docs/libraries/features',
      },
      {
        id: 'postmessage-wrappers',
        pain: 'Everybody hand-rolls a postMessage wrapper. None are compatible, and half fail silently.',
        resolution: 'A contract both sides enforce: a send outside it throws, and a payload that fails its schema is dropped.',
        backedBy: '/docs/libraries/features/architecture',
      },
      {
        id: 'plaintext-tokens',
        pain: 'Tokens and personal data crossing between windows in plaintext.',
        resolution:
          'An optional sealed envelope, an AES-GCM key per direction, agreed in the handshake and refused rather than downgraded.',
        backedBy: '/docs/libraries/network-protocol',
      },
      {
        id: 'display-modes',
        pain: 'Inline, in a dialog, in a popup: every team reinvents each one, with different bugs.',
        resolution: 'Four display modes behind one handle, sized by the host in exact pixels.',
        backedBy: '/docs/libraries/features/architecture',
      },
      {
        id: 'partner-integration',
        pain: 'Integrating a partner: custom API, custom events, custom everything, for six months.',
        resolution: 'A feature ships as one package that the host installs like any other dependency.',
        backedBy: '/docs/libraries/features/architecture',
      },
      {
        id: 'framework-wars',
        pain: 'Half the team loves Vue, half swears by React, and the architect wants Angular.',
        resolution: 'The teams agree on messages, not frameworks.',
        backedBy: '/demos/koi-pond',
      },
      {
        id: 'hostile-hosts',
        pain: 'Your widget runs on host pages you do not control: other frameworks, other CSPs, other everything.',
        resolution: 'Each feature runs in its own browser context, within the limits the host grants it.',
        backedBy: '/docs/libraries/features',
      },
      {
        id: 'silent-breaking-deploy',
        pain: 'A new version stops answering the way the host expects. Runtime crash, no warning.',
        resolution: 'An incompatible contract version refuses the connection at the handshake.',
        backedBy: '/docs/libraries/features/architecture',
      },
      {
        id: 'message-bus-melts',
        pain: 'Twelve tabs, five features each, live data streaming to all of them.',
        resolution: 'One-to-many connections with built-in backpressure, offloaded to web workers when the main thread is busy.',
        // why: backpressure and worker offloading are not documented behaviour of nexus or features today
        backedBy: null,
      },
      {
        id: 'leaky-styles',
        pain: 'One feature’s CSS overrides another’s, and global state leaks everywhere.',
        resolution: 'A stylesheet, a global or an exception stays in the feature’s own document.',
        backedBy: '/docs/libraries/features',
      },
      {
        id: 'white-screen',
        pain: 'One part fails to load and, in a tightly coupled app, the whole page goes white.',
        resolution: 'A failure stays on its side of the frame; the host sees the feature fall silent and reopens it.',
        backedBy: '/docs/guides/detect-unresponsive-feature',
      },
      {
        id: 'whole-rollback',
        pain: 'A bug in production means rolling back the whole deploy, and everyone’s changes with it.',
        resolution: 'Each feature deploys on its own, so one can roll back while the rest stay put.',
        backedBy: '/docs/libraries/features',
      },
      {
        id: 'repeated-security-review',
        pain: 'A security review for every integration, six weeks each, the same checklist every time.',
        resolution: 'One auditable implementation: pass the review once, use it everywhere.',
        // why: no audit has been done, so the claim that a review carries over has nothing behind it
        backedBy: null,
      },
      {
        id: 'acquired-app',
        pain: 'You acquired a great product built in Ember. Your stack is React. Eighteen-month integration roadmap.',
        resolution: 'Embed their app as a feature as it is, and modernise when you are ready.',
        backedBy: '/docs/libraries/features',
      },
      {
        id: 'bundler-lock',
        pain: 'The messaging library you found only works with one bundler, and you are moving to another.',
        resolution: 'Shipped as ESM and CommonJS, with IIFE and UMD bundles for both the host and the feature.',
        backedBy: '/docs/libraries/features',
      },
    ],
  },
}

/**
 * Smaller pains the focused libraries end, each with the guide that ends it,
 * for the row beneath the products.
 */
export const FOCUSED_PAINS: readonly FocusedPain[] = [
  { pain: 'One back reference, and JSON.stringify throws', guide: 'fix-converting-circular-structure-to-json' },
  { pain: 'Something on the page patched Array.isArray', guide: 'harden-code-against-prototype-pollution' },
  { pain: 'isLoading, isRefreshing, isRetrying…', guide: 'track-an-async-task-without-loading-flags' },
  { pain: 'Jest, on a runtime that ships a test runner', guide: 'migrate-from-jest-to-node-test' },
]
