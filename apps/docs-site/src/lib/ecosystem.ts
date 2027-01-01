import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/**
 * Identifier for one level of the ecosystem hierarchy.
 */
export type EcosystemTierId = 'solutions' | 'tooling' | 'messaging' | 'runtime' | 'utilities'

/**
 * How close a package sits to the problem a reader arrives with, in the
 * reader's own terms: a complete solution solves a whole problem, a focused
 * library solves one part of one, and a single-purpose utility does one small
 * thing. Every level sits at one altitude, and an altitude may hold several
 * levels, so the finer distinctions between libraries survive the reframing.
 */
export type EcosystemAltitude = 'solution' | 'library' | 'utility'

/**
 * How much visual weight a level's cards carry. Weight falls as the reader
 * descends, which is the whole point of the composition: a complete solution
 * is the thing you install, and everything below it is a part you can take on
 * its own.
 */
export type EcosystemEmphasis = 'apex' | 'strong' | 'medium' | 'soft'

/**
 * One level of the ecosystem hierarchy, and how it is drawn.
 */
export interface EcosystemTier {
  /** Stable identifier for the level */
  id: EcosystemTierId
  /** The altitude the level sits at */
  altitude: EcosystemAltitude
  /** Short label naming what the level's packages are for, shown as a bead on the spine; empty when the altitude's heading already says it */
  label: string
  /** Visual weight the level's cards carry */
  emphasis: EcosystemEmphasis
  /** How many cards sit side by side once there is room for them */
  columns: 1 | 2 | 3
  /** How many keywords a card at this level shows */
  topicLimit: number
  /** Packages on this level, in the order they are shown */
  packages: readonly string[]
}

/**
 * What an altitude is called and what it promises, as the library index heads it.
 */
export interface EcosystemAltitudeLabel {
  /** Heading */
  heading: string
  /** One line naming what a package at this altitude offers */
  description: string
}

/** Every altitude's heading and promise, from the top down. */
export const ECOSYSTEM_ALTITUDES: Readonly<Record<EcosystemAltitude, EcosystemAltitudeLabel>> = {
  solution: { heading: 'Complete solutions', description: 'Each solves a whole problem and is adopted on its own.' },
  library: { heading: 'Focused libraries', description: 'Each solves one part of a problem, inside the solutions or without them.' },
  utility: { heading: 'Single-purpose utilities', description: 'Small packages that each do one thing.' },
}

/**
 * The HyperFrontend ecosystem, top to bottom.
 *
 * This is an editorial model of the packages, informed by the architecture but
 * not derived from it: it is not the dependency graph, and a level below
 * another is not imported by it. Levels answer one question, "how close is
 * this to the problem a visitor arrived with", so the reader can start at the
 * top and stop reading whenever they have found their altitude.
 *
 * It is not product association either. The opening level holds the three
 * packages that are complete solutions, which happen to be the products'
 * anchors; which products a package belongs to is `PRODUCTS` in
 * `products.ts`, a separate axis that this model never encodes.
 *
 * Placement weighs, in this order: how broad the problem the package solves
 * is; how high the abstraction sits, from a whole capability down to a generic
 * helper; whether it establishes a concern of its own such as building,
 * release, communication, security or a service's runtime; whether it stands
 * up on its own for a reader who never touches the rest of the ecosystem; and
 * how foundational and generic it is, which pushes a package down even when it
 * is load-bearing.
 *
 * Deliberately not weighed: import counts, dependency depth, lines of code,
 * age, or alphabetical order. `@hyperfrontend/immutable-api-utils` is imported
 * by almost every package and still sits among the utilities, because what it
 * offers a consumer is narrow. Every `-utils` package is a utility and nothing
 * else is, so the utilities level, the `/docs/libraries/utils` routes and the
 * navigation's Utilities group always name the same packages.
 */
export const ECOSYSTEM_TIERS: readonly EcosystemTier[] = [
  {
    id: 'solutions',
    altitude: 'solution',
    label: '',
    emphasis: 'apex',
    columns: 3,
    topicLimit: 3,
    // why: the three complete solutions, in the order every surface presents the products (a codebase's life: how it is built, where it lives, what it composes into); a spec holds this order to PRODUCTS
    packages: ['@hyperfrontend/workspace', '@hyperfrontend/forge', '@hyperfrontend/features'],
  },
  {
    id: 'tooling',
    altitude: 'library',
    label: 'Build, test and release',
    emphasis: 'strong',
    columns: 2,
    topicLimit: 3,
    // why: ordered by how large the problem is on its own: builder packages a library, versioning owns commits through releases, testing and linter check code, project-scope is the file layer the tools stand on, questions is the prompt surface of a single command.
    packages: [
      '@hyperfrontend/builder',
      '@hyperfrontend/versioning',
      '@hyperfrontend/testing',
      '@hyperfrontend/linter',
      '@hyperfrontend/project-scope',
      '@hyperfrontend/questions',
    ],
  },
  {
    id: 'messaging',
    altitude: 'library',
    label: 'Messaging and encryption',
    emphasis: 'medium',
    columns: 3,
    topicLimit: 3,
    // why: nexus leads because it is a session protocol that stands alone without an iframe, CLI, or build opinion attached; network-protocol is the sealed envelope behind the seam nexus leaves open, and cryptography the cipher suite under that envelope, usable for any data.
    packages: ['@hyperfrontend/nexus', '@hyperfrontend/network-protocol', '@hyperfrontend/cryptography'],
  },
  {
    id: 'runtime',
    altitude: 'library',
    label: 'Services and application logic',
    emphasis: 'medium',
    columns: 3,
    topicLimit: 3,
    // why: libraries that each solve a problem an application or a Node.js service has whatever else it uses, ordered by how many readers arrive already having that problem.
    packages: ['@hyperfrontend/server', '@hyperfrontend/state-machine', '@hyperfrontend/logging'],
  },
  {
    id: 'utilities',
    altitude: 'utility',
    label: '',
    emphasis: 'soft',
    columns: 3,
    topicLimit: 2,
    // why: the base of the composition, and the widest level for that reason, ordered by the size of the one thing each does: hardened built-ins, JSON validation and DOM helpers first, then the data, time, generation, text, list and function helpers.
    packages: [
      '@hyperfrontend/immutable-api-utils',
      '@hyperfrontend/json-utils',
      '@hyperfrontend/ui-utils',
      '@hyperfrontend/data-utils',
      '@hyperfrontend/time-utils',
      '@hyperfrontend/random-generator-utils',
      '@hyperfrontend/string-utils',
      '@hyperfrontend/list-utils',
      '@hyperfrontend/function-utils',
    ],
  },
]

/**
 * Every placed package, flattened from the apex down: the levels in their own
 * order, and inside a level the order that level lists.
 *
 * This is the site's single answer to "which package matters most to someone
 * who has just arrived", so any surface with room for a handful of packages
 * rather than all of them ranks with this instead of keeping a list of its own:
 * the complete solutions first, then the focused libraries, then the utilities.
 */
export const ECOSYSTEM_ORDER: readonly string[] = ECOSYSTEM_TIERS.flatMap((tier) => tier.packages)

/**
 * The altitude a package sits at.
 *
 * @param packageName - npm package name
 * @returns The altitude of the level that places it; a package no level names counts as a focused library
 *
 * @example
 * ```typescript
 * ecosystemAltitude('@hyperfrontend/forge') // 'solution'
 * ecosystemAltitude('@hyperfrontend/list-utils') // 'utility'
 * ```
 */
export function ecosystemAltitude(packageName: string): EcosystemAltitude {
  return ECOSYSTEM_TIERS.find((tier) => tier.packages.includes(packageName))?.altitude ?? 'library'
}

/**
 * The anchor a level's section carries on the library index, for links from elsewhere on the site.
 *
 * @param tier - The level whose section is linked, by its identifier
 * @returns The section's id
 *
 * @example
 * ```typescript
 * `/docs/libraries#${levelAnchor({ id: 'tooling' })}` // '/docs/libraries#level-tooling'
 * ```
 */
export function levelAnchor(tier: Pick<EcosystemTier, 'id'>): string {
  return `level-${tier.id}`
}

/** Position lookup backing {@link ecosystemRank}. */
const RANK_BY_PACKAGE = createMap(ECOSYSTEM_ORDER.map((packageName, index): [string, number] => [packageName, index]))

/**
 * How high a package sits in the hierarchy, as a sort key.
 *
 * @param packageName - npm package name
 * @returns Zero-based position in {@link ECOSYSTEM_ORDER}; a package no level names ranks below every package that has one
 *
 * @example Ordering a shortlist by altitude
 * ```typescript
 * ['@hyperfrontend/list-utils', '@hyperfrontend/features'].sort((a, b) => ecosystemRank(a) - ecosystemRank(b))
 * // ['@hyperfrontend/features', '@hyperfrontend/list-utils']
 * ```
 */
export function ecosystemRank(packageName: string): number {
  return RANK_BY_PACKAGE.get(packageName) ?? ECOSYSTEM_ORDER.length
}

/**
 * The facts about one package that the ecosystem view draws.
 */
export interface EcosystemLibrary {
  /** Library display name */
  name: string
  /** npm package name */
  packageName: string
  /** Description, as the package's own package.json states it */
  description: string
  /** Keywords, as the package's own package.json lists them */
  keywords: string[]
  /** Released version, empty when the package carries none */
  version: string
  /** Whether the package is withheld from the registry */
  isPrivate: boolean
  /**
   * Registry page for exactly the version this card shows, or null when the
   * package is withheld from the registry and there is nowhere to follow it to.
   *
   * Built by the same function the package pages build their version badge
   * from, so the two can never name the same release and point at different
   * pages.
   */
  npmUrl: string | null
  /** Route to the package's documentation */
  href: string
}

/**
 * One package, ready to draw.
 */
export interface EcosystemCard extends EcosystemLibrary {
  /** The few keywords worth showing at this level */
  topics: string[]
}

/**
 * One level of the hierarchy with the packages placed on it.
 */
export interface EcosystemLevel {
  /** How the level is drawn */
  tier: EcosystemTier
  /** The packages on it, in presentation order */
  cards: EcosystemCard[]
}

/**
 * Keywords that exist so a package can be found rather than to say what it
 * does: how it is published, what it is written in, and the packages a
 * searcher might be comparing it against. They earn their place on npm and
 * nowhere on a card.
 */
const DISCOVERY_KEYWORDS = createSet([
  'typescript',
  'javascript',
  'zero-dependencies',
  'npm',
  'npm-registry',
  'hyperfrontend',
  'browser',
  'nodejs',
  'node',
  'tree-shaking',
  'tree-shakeable',
  'zod',
  'ajv',
  'winston',
  'bunyan',
])

/**
 * Reduce a keyword to the form two spellings of the same idea share, so
 * `micro-frontend`, `microfrontend`, and `micro-frontends` collapse onto one
 * another.
 *
 * @param keyword - A raw package.json keyword
 * @returns The comparable form
 */
function normalizeKeyword(keyword: string): string {
  return keyword
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/s$/, '')
}

/**
 * Pick the handful of keywords a card should show.
 *
 * A package's own npm keywords are the canonical answer to "what is this
 * about", but they are written for a search engine: long, repetitive, and
 * padded with the language it is written in. This keeps the ones that describe
 * the package, in the order its author put them, and drops three kinds that
 * tell a reader nothing new: the package's own name, discovery terms, and a
 * keyword that only extends one already shown.
 *
 * @param keywords - The package's keywords, in package.json order
 * @param packageName - The package's npm name, so it does not label itself
 * @param limit - How many to keep
 * @returns The kept keywords, in their original order
 *
 * @example Keeping what a reader learns something from
 * ```typescript
 * selectTopics(['builder', 'build', 'build-tool', 'bundler', 'typescript'], '@hyperfrontend/builder', 3)
 * // ['build', 'bundler']
 * ```
 */
export function selectTopics(keywords: string[], packageName: string, limit: number): string[] {
  const ownName = normalizeKeyword(packageName.replace(/^@[^/]+\//, ''))
  const kept: string[] = []
  const keptNormalized: string[] = []

  for (const keyword of keywords) {
    if (kept.length >= limit) break
    if (DISCOVERY_KEYWORDS.has(keyword.toLowerCase())) continue

    const normalized = normalizeKeyword(keyword)
    if (normalized === '' || normalized === ownName) continue
    if (keptNormalized.some((seen) => normalized.startsWith(seen) || seen.startsWith(normalized))) continue

    kept.push(keyword)
    keptNormalized.push(normalized)
  }

  return kept
}

/**
 * Place every library on its level of the hierarchy.
 *
 * Placement comes from {@link ECOSYSTEM_TIERS}, so the page's shape is one
 * readable object rather than a rule spread across twenty entries. A library
 * that no level names still appears, on the last one, because a package
 * missing from the index is a worse failure than a package shown at the wrong
 * altitude. A level nothing lands on is dropped, which is what makes the
 * search filter collapse cleanly.
 *
 * @param libraries - Every documented library
 * @returns The levels that have something on them, top to bottom
 */
export function buildEcosystem(libraries: EcosystemLibrary[]): EcosystemLevel[] {
  const byName = createMap(libraries.map((library) => [library.packageName, library]))
  const placed = createSet<string>()
  const levels: EcosystemLevel[] = []

  for (const tier of ECOSYSTEM_TIERS) {
    const cards: EcosystemCard[] = []

    for (const packageName of tier.packages) {
      const library = byName.get(packageName)
      if (!library) continue
      placed.add(packageName)
      cards.push({ ...library, topics: selectTopics(library.keywords, library.packageName, tier.topicLimit) })
    }

    levels.push({ tier, cards })
  }

  const last = levels[levels.length - 1]
  for (const library of libraries) {
    if (placed.has(library.packageName)) continue
    last.cards.push({ ...library, topics: selectTopics(library.keywords, library.packageName, last.tier.topicLimit) })
  }

  return levels.filter((level) => level.cards.length > 0)
}
