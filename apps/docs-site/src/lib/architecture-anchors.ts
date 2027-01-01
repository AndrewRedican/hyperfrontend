/**
 * Where the sections that used to sit on the architecture page now live, so links into them keep landing.
 *
 * @module lib/architecture-anchors
 */

import { freeze, hasOwn } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** Route of the umbrella architecture page the retired anchors were published on. */
export const ARCHITECTURE_ROUTE = '/architecture'

/**
 * Where a retired section of the architecture page lives now.
 */
export interface AnchorDestination {
  /** Site-relative route of the document that holds the section now */
  route: string
  /** Anchor of the section there; absent when the document as a whole replaces it */
  anchor?: string
}

const FEATURES = '/docs/libraries/features/architecture'
const NEXUS = '/docs/libraries/nexus/architecture'
const PROTOCOL = '/docs/libraries/network-protocol/architecture'
const CRYPTOGRAPHY = '/docs/libraries/cryptography'

/**
 * Every anchor the architecture page carried while it described the Features
 * runtime, mapped to the section that describes the same thing now.
 *
 * The page became the umbrella explanation of the ecosystem, and its runtime
 * sections moved to the package architecture documents that already covered
 * them in depth. A fragment cannot be redirected by a server, and articles,
 * landing links and other sites point at these anchors, so the page forwards
 * them in the browser. `design-principles` is absent because the umbrella page
 * still has that section.
 */
export const RETIRED_ARCHITECTURE_ANCHORS: Readonly<Record<string, AnchorDestination>> = freeze({
  'library-stack': { route: FEATURES, anchor: 'the-runtime-stack' },
  'communication-layer-nexus': { route: NEXUS },
  'broker-channel-model': { route: NEXUS },
  'connection-protocol': { route: NEXUS, anchor: 'the-handshake' },
  'session-lifecycle-heartbeat-and-teardown': { route: FEATURES, anchor: 'liveness' },
  'contract-system': { route: NEXUS, anchor: 'contracts' },
  'security-layer-network-protocol': { route: PROTOCOL },
  'protocol-versions': { route: PROTOCOL, anchor: 'what-each-protocol-claims' },
  'session-key-schedule': { route: PROTOCOL, anchor: 'key-schedule' },
  'message-pipeline': { route: PROTOCOL, anchor: 'pipelines' },
  'wire-format': { route: PROTOCOL, anchor: 'wire-format' },
  'security-features': { route: PROTOCOL, anchor: 'sealing-and-opening' },
  'cryptography-layer': { route: CRYPTOGRAPHY },
  capabilities: { route: CRYPTOGRAPHY },
  'platform-parity': { route: CRYPTOGRAPHY },
  'the-shell-pattern': { route: FEATURES, anchor: 'shell-generation' },
  'what-the-shell-contains': { route: FEATURES, anchor: 'shell-generation' },
  distribution: { route: FEATURES, anchor: 'shell-generation' },
  consumption: { route: FEATURES, anchor: 'shell-generation' },
  'runtime-flow': { route: FEATURES, anchor: 'opening-a-session' },
  'security-integration': { route: FEATURES, anchor: 'the-runtime-stack' },
  'isomorphic-design': { route: FEATURES, anchor: 'the-runtime-stack' },
  'deep-dive-resources': { route: ARCHITECTURE_ROUTE, anchor: 'solutions-and-libraries' },
  'whats-next': { route: '/docs/manifesto' },
})

/**
 * The address a link into a retired section of the architecture page should land on.
 *
 * @param hash - The page's location hash, with or without its leading `#`
 * @returns The forwarded href, or null when the hash names no retired section
 *
 * @example
 * ```typescript
 * forwardedArchitectureHref('#broker-channel-model') // '/docs/libraries/nexus/architecture'
 * forwardedArchitectureHref('#runtime-flow') // '/docs/libraries/features/architecture#opening-a-session'
 * forwardedArchitectureHref('#design-principles') // null
 * ```
 */
export function forwardedArchitectureHref(hash: string): string | null {
  const id = hash.startsWith('#') ? hash.slice(1) : hash
  if (!hasOwn(RETIRED_ARCHITECTURE_ANCHORS, id)) return null
  const destination = RETIRED_ARCHITECTURE_ANCHORS[id]
  return destination.anchor === undefined ? destination.route : `${destination.route}#${destination.anchor}`
}
