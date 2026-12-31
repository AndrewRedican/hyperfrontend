/**
 * The one description of the badges a README carries: the two services that draw them, the
 * library block in its order, and for each badge the name its absence is reported by, its image
 * and link for a project and package, and how a README's image is recognised as it.
 *
 * @module readme/badges
 */

import { addressesOf } from '@hyperfrontend/forge/hosts'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { HOST_LAYOUT } from '@hyperfrontend/pipeline/host'

/** The service that draws the build and coverage badges from the pipeline's main runs. */
export const RUN_STATE_BADGE_ORIGIN = 'https://runs.hyperfrontend.dev'

/** The service that draws the package and repository badges. */
export const STATISTICS_BADGE_ORIGIN = 'https://stats.hyperfrontend.dev'

/** Every origin a badge of this repository is served from. */
export const BADGE_ORIGINS: readonly string[] = freeze([RUN_STATE_BADGE_ORIGIN, STATISTICS_BADGE_ORIGIN])

/** The documentation site, where the size pages and the pipeline page live. */
const SITE = 'https://www.hyperfrontend.dev'

/** The run-state service's name for this repository. */
const TENANT = 'hyperfrontend'

/** What a badge is drawn for. */
export interface BadgeSubject {
  /** The project's name, which the build and coverage badges name. */
  readonly project: string
  /** The package's full name, which the package badges name. */
  readonly packageName: string
}

/** What a badge names: a project, a package, or the repository alone. */
export type BadgeScope = 'project' | 'package' | 'repository'

/** One badge of a README. */
export interface ReadmeBadge {
  /** How its absence is reported. */
  readonly name: string
  /** Its image's alternative text. */
  readonly alt: string
  /** What it names. */
  readonly scope: BadgeScope
  /** The image's address up to the subject, and after it; the subject is empty for a repository badge. */
  readonly address: readonly [string, string]
  /** Where it links, or null for an image that links nowhere. */
  link(subject: BadgeSubject): string | null
}

/**
 * The size page of a package: the package name without its scope, one path segment for every published package.
 *
 * @param packageName - The package's full name
 * @returns The page's address, with its trailing slash
 *
 * @example
 * ```typescript
 * sizePage('@hyperfrontend/data-utils') // => 'https://www.hyperfrontend.dev/docs/sizes/data-utils/'
 * ```
 */
export function sizePage(packageName: string): string {
  return `${SITE}/docs/sizes/${packageName.slice(packageName.indexOf('/') + 1)}/`
}

/** The page every build and coverage badge links to. */
const PIPELINE_PAGE = `${SITE}/docs/contributing/pipeline/`

/** The repository's home. */
const REPOSITORY = HOST_LAYOUT.repository.base

/** The licence file on the main branch, which every package's licence badge links to. */
const LICENSE_PAGE = addressesOf(HOST_LAYOUT.repository).file({ revision: { kind: 'branch', name: 'main' }, path: 'LICENSE.md' })

/**
 * A badge of a package, drawn by statistics.
 *
 * @param name - How its absence is reported
 * @param alt - The image's alternative text
 * @param file - The badge's file name
 * @param link - Where it links for a package
 * @returns A badge drawn by statistics for a package
 */
function packageBadge(name: string, alt: string, file: string, link: (subject: BadgeSubject) => string | null): ReadmeBadge {
  return { name, alt, scope: 'package', address: [`${STATISTICS_BADGE_ORIGIN}/v1/badges/`, `/${file}.svg`], link }
}

/** The build badge of a project. */
const BUILD: ReadmeBadge = {
  name: 'Build badge',
  alt: 'Build',
  scope: 'project',
  address: [`${RUN_STATE_BADGE_ORIGIN}/v1/${TENANT}/badge.svg?project=`, ''],
  link: () => PIPELINE_PAGE,
}

/** The coverage badge of a project. */
const COVERAGE: ReadmeBadge = {
  name: 'Coverage badge',
  alt: 'Coverage',
  scope: 'project',
  address: [`${RUN_STATE_BADGE_ORIGIN}/v1/${TENANT}/coverage.svg?project=`, ''],
  link: () => PIPELINE_PAGE,
}

/** The contributors badge, between the markers of the all-contributors specification. */
const CONTRIBUTORS: ReadmeBadge = {
  name: 'Contributors badge',
  alt: 'All Contributors',
  scope: 'repository',
  address: [`${STATISTICS_BADGE_ORIGIN}/v1/repository/badges/contributors.svg`, ''],
  link: () => '#contributors',
}

/** The repository's stars. */
const STARS: ReadmeBadge = {
  name: 'GitHub stars badge',
  alt: 'GitHub stars',
  scope: 'repository',
  address: [`${STATISTICS_BADGE_ORIGIN}/v1/repository/badges/stars.svg`, ''],
  link: () => REPOSITORY,
}

/** The badges every library README carries, in the order of its two rows and of the reports of their absence. */
const SHARED_BADGES: readonly ReadmeBadge[] = [
  BUILD,
  COVERAGE,
  packageBadge('npm version badge', 'npm version', 'version', (subject) => `https://www.npmjs.com/package/${subject.packageName}`),
  packageBadge('Size badge', 'Size', 'size', (subject) => sizePage(subject.packageName)),
  CONTRIBUTORS,
  packageBadge('License badge', 'License', 'license', () => LICENSE_PAGE),
  packageBadge('npm downloads badge', 'npm downloads', 'downloads', (subject) => `https://www.npmjs.com/package/${subject.packageName}`),
  STARS,
  packageBadge('Node version badge', 'Node Version', 'node', () => null),
]

/** Whether a bundler can drop what an application does not use of a package. */
const TREE_SHAKING = packageBadge(
  'Tree-shakeable badge',
  'Tree Shakeable',
  'tree-shaking',
  (subject) => `${sizePage(subject.packageName)}#exports`
)

/** Whether a package gives one API on more than one platform, each from an implementation of its own. */
const ISOMORPHIC = packageBadge('Isomorphic badge', 'Isomorphic', 'isomorphic', () => null)

/** What an install writes to disk for a package itself. */
const UNPACKED = packageBadge('Unpacked size badge', 'Unpacked size', 'unpacked', (subject) => sizePage(subject.packageName))

/** The badges a library README carries: the shared ones, then the tree-shaking badge. */
export const LIBRARY_BADGES: readonly ReadmeBadge[] = freeze([...SHARED_BADGES, TREE_SHAKING])

/** The packages that bring a command line or a build with them, where what an install writes to disk matters beside what a bundle keeps. */
export const TOOLING_PACKAGES: readonly string[] = freeze([
  '@hyperfrontend/builder',
  '@hyperfrontend/features',
  '@hyperfrontend/forge',
  '@hyperfrontend/linter',
  '@hyperfrontend/versioning',
  '@hyperfrontend/workspace',
])

/** The badges a tooling package's README carries: a library's, then the unpacked size. */
export const TOOLING_BADGES: readonly ReadmeBadge[] = freeze([...SHARED_BADGES, TREE_SHAKING, UNPACKED])

/** Every badge a library README may carry, which is what an image is recognised among. */
export const KNOWN_BADGES: readonly ReadmeBadge[] = freeze([...SHARED_BADGES, TREE_SHAKING, UNPACKED, ISOMORPHIC])

/**
 * The badges the README of a package carries: a library's, for a tooling package its unpacked size after them, and for an isomorphic
 * package the isomorphic badge last.
 *
 * @param packageName - The package's full name
 * @param isomorphic - Whether its library declares isomorphic entry points in its project.json
 * @returns The badges, in the order of the README's two rows
 *
 * @example
 * ```typescript
 * libraryBadges('@hyperfrontend/builder').at(-1)?.name // => 'Unpacked size badge'
 * libraryBadges('@hyperfrontend/nexus').at(-1)?.name // => 'Tree-shakeable badge'
 * libraryBadges('@hyperfrontend/string-utils', true).at(-1)?.name // => 'Isomorphic badge'
 * ```
 */
export function libraryBadges(packageName: string, isomorphic = false): readonly ReadmeBadge[] {
  const badges = TOOLING_PACKAGES.includes(packageName) ? TOOLING_BADGES : LIBRARY_BADGES
  return isomorphic ? [...badges, ISOMORPHIC] : badges
}

/** How many badges a library's first row holds. */
const FIRST_ROW = 4

/** The badges of a project npm has no package for: the build and coverage alone. */
export const UNPUBLISHED_BADGES: readonly ReadmeBadge[] = freeze([BUILD, COVERAGE])

/**
 * A badge's image for a subject.
 *
 * @param badge - Which badge of the README
 * @param subject - The project and package it is drawn for
 * @returns The image's address
 *
 * @example
 * ```typescript
 * badgeImage(LIBRARY_BADGES[0], { project: 'lib-nexus', packageName: '@hyperfrontend/nexus' })
 * // => 'https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-nexus'
 * ```
 */
export function badgeImage(badge: ReadmeBadge, subject: BadgeSubject): string {
  const named = badge.scope === 'project' ? encodeURIComponent(subject.project) : badge.scope === 'package' ? subject.packageName : ''
  return `${badge.address[0]}${named}${badge.address[1]}`
}

/** A README image recognised as a badge. */
export interface ReadBadge {
  /** The badge. */
  readonly badge: ReadmeBadge
  /** The project or package it names, or null for a repository badge. */
  readonly subject: string | null
}

/**
 * Which badge an image is, and what it names.
 *
 * @param source - An image's address as a README writes it
 * @param badges - The badges it may be
 * @returns The badge and its subject, or null for an image that is none of them
 *
 * @example
 * ```typescript
 * readBadge('https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/size.svg')?.subject // => '@hyperfrontend/nexus'
 * ```
 */
export function readBadge(source: string, badges: readonly ReadmeBadge[] = KNOWN_BADGES): ReadBadge | null {
  const address = source.replace(/&amp;/g, '&')
  for (const badge of badges) {
    const [before, after] = badge.address
    if (badge.scope === 'repository') {
      if (address === before) return { badge, subject: null }
      continue
    }
    if (!address.startsWith(before) || !address.endsWith(after) || address.length <= before.length + after.length) continue
    const named = address.slice(before.length, address.length - after.length)
    if (badge.scope === 'project') return { badge, subject: decodeURIComponent(named) }
    if (!named.includes('?')) return { badge, subject: named }
  }
  return null
}

/**
 * One badge as the README's markup writes it.
 *
 * @param badge - Which badge of the README
 * @param subject - The project and package it is drawn for
 * @returns Its lines, indented for a centred paragraph
 */
function badgeMarkup(badge: ReadmeBadge, subject: BadgeSubject): string[] {
  const image = `<img src="${badgeImage(badge, subject)}" alt="${badge.alt}">`
  const link = badge.link(subject)
  return link === null ? [`  ${image}`] : [`  <a href="${link}">`, `    ${image}`, '  </a>']
}

/**
 * The badge block a library README opens with: two centred rows of the package's badges for a published package, the contributors badge
 * between the markers of the all-contributors specification; one row of the build and coverage for a project npm has no package for.
 *
 * @param subject - The project and package
 * @param published - Whether npm has the package
 * @param isomorphic - Whether its library declares isomorphic entry points in its project.json
 * @returns The block's markup, without a trailing line break
 *
 * @example
 * ```typescript
 * libraryBadgeBlock({ project: 'lib-web-worker', packageName: '@hyperfrontend/web-worker' }, false).split('\n')[0] // => '<p align="center">'
 * ```
 */
export function libraryBadgeBlock(subject: BadgeSubject, published: boolean, isomorphic = false): string {
  const row = (badges: readonly ReadmeBadge[]): string[] => [
    '<p align="center">',
    ...badges.flatMap((badge) => {
      const lines = badgeMarkup(badge, subject)
      return badge === CONTRIBUTORS
        ? [
            '  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->',
            ...lines,
            '  <!-- ALL-CONTRIBUTORS-BADGE:END -->',
          ]
        : lines
    }),
    '</p>',
  ]
  const badges = libraryBadges(subject.packageName, isomorphic)
  const rows = published ? [row(badges.slice(0, FIRST_ROW)), row(badges.slice(FIRST_ROW))] : [row(UNPUBLISHED_BADGES)]
  return rows.flat().join('\n')
}
