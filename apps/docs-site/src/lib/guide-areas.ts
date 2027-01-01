/**
 * The problem areas the guides index groups guides by.
 *
 * @module lib/guide-areas
 */

import type { GuideIndexEntry } from '../../scripts/generate-guides.types'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'

/** Stable identifier of a problem area, the value of the guides index's `area` query parameter. */
export type GuideAreaId = 'release' | 'quality' | 'hosting' | 'composition' | 'services' | 'security' | 'building-blocks'

/**
 * One problem area: the kind of problem a reader arrives with, and the
 * packages whose guides answer it.
 */
export interface GuideArea {
  /** Stable identifier */
  id: GuideAreaId
  /** The problem a reader arrives with, phrased as the area's heading */
  title: string
  /** Short form for a filter chip */
  chip: string
  /**
   * Packages whose guides belong here by default: a guide sits in the area of
   * the package it is primarily about, its first `packages` entry. Every
   * documented package is in exactly one area, and a spec holds that.
   */
  packages: readonly string[]
}

/**
 * The problem areas, in the order the index presents them.
 *
 * The order follows the products (how a repository is built and checked,
 * where it is hosted, how applications compose) and then the libraries a
 * reader takes on their own. Areas group by the reader's problem rather than
 * by package, so a package's guides can share an area with its neighbours'
 * and one area can hold several packages.
 */
export const GUIDE_AREAS: readonly GuideArea[] = [
  {
    id: 'release',
    title: 'Build, version and release',
    chip: 'Build and release',
    packages: ['@hyperfrontend/workspace', '@hyperfrontend/builder', '@hyperfrontend/versioning', '@hyperfrontend/project-scope'],
  },
  {
    id: 'quality',
    title: 'Test and lint',
    chip: 'Test and lint',
    packages: ['@hyperfrontend/testing', '@hyperfrontend/linter'],
  },
  {
    id: 'hosting',
    title: 'Host and mirror Git repositories',
    chip: 'Git hosting',
    packages: ['@hyperfrontend/forge'],
  },
  {
    id: 'composition',
    title: 'Compose independent applications',
    chip: 'Composition',
    packages: ['@hyperfrontend/features', '@hyperfrontend/nexus'],
  },
  {
    id: 'services',
    title: 'Run Node.js services',
    chip: 'Services',
    packages: ['@hyperfrontend/server'],
  },
  {
    id: 'security',
    title: 'Encrypt and seal data',
    chip: 'Encryption',
    packages: ['@hyperfrontend/cryptography', '@hyperfrontend/network-protocol'],
  },
  {
    id: 'building-blocks',
    title: 'Application building blocks',
    chip: 'Building blocks',
    packages: [
      '@hyperfrontend/state-machine',
      '@hyperfrontend/logging',
      '@hyperfrontend/questions',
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

/** An area with how many guides choosing it would show, for its filter chip. */
export interface GuideAreaCount {
  /** The area */
  area: GuideArea
  /** Guides the view would show with the area chosen */
  count: number
}

/**
 * An editorial correction to where a guide is grouped.
 */
export interface GuideAreaOverride {
  /** The area the guide is listed under, when its primary package's area would mislead */
  area?: GuideAreaId
  /** Further areas whose filter also finds the guide; the unfiltered index still lists it once */
  also?: readonly GuideAreaId[]
}

/**
 * Guides whose problem spans more than their primary package's area, by slug.
 *
 * Membership is not exclusive: a guide is listed once, under its own area,
 * and found again by each area named here. Only guides whose problem
 * genuinely belongs to a second area are named, not every guide that
 * mentions a second package. A spec fails when a slug here names no guide.
 */
export const GUIDE_AREA_OVERRIDES: Readonly<Record<string, GuideAreaOverride>> = {
  'let-ci-jobs-write-to-your-service-without-a-stored-secret': { also: ['release'] },
  'name-a-build-by-its-content-and-check-every-copy': { also: ['release'] },
  'test-a-service-from-start-to-exit-code-without-a-process': { also: ['quality'] },
  'ship-a-service-as-one-sealed-directory': { also: ['services'] },
  'test-an-unreleased-package-change-in-the-repository-that-installs-it': { also: ['quality'] },
  'open-a-pull-request-when-you-push': { also: ['hosting'] },
  'publish-release-notes-from-your-changelog': { also: ['hosting'] },
  'one-coverage-comment-on-every-pull-request': { also: ['quality'] },
  'receive-your-git-hosts-webhooks-safely': { also: ['services'] },
  'troubleshoot-a-secured-channel': { also: ['security'] },
  'seal-messages-between-a-page-and-an-embedded-frame': { also: ['composition'] },
  'harden-code-against-prototype-pollution': { also: ['security'] },
  'test-interactive-prompts-without-a-terminal': { also: ['quality'] },
}

/** Lookup backing {@link areaOfPackage}. */
const AREA_BY_PACKAGE = createMap(
  GUIDE_AREAS.flatMap((area) => area.packages.map((packageName): [string, GuideAreaId] => [packageName, area.id]))
)

/** Where a guide about a package no area names is grouped, so a new package's guides are never lost. */
const FALLBACK_AREA: GuideAreaId = 'building-blocks'

/**
 * The area a package's guides are grouped under.
 *
 * @param packageName - npm package name
 * @returns The area naming the package, or the building blocks for a package none names
 *
 * @example
 * ```typescript
 * areaOfPackage('@hyperfrontend/forge') // 'hosting'
 * ```
 */
export function areaOfPackage(packageName: string): GuideAreaId {
  return AREA_BY_PACKAGE.get(packageName) ?? FALLBACK_AREA
}

/**
 * The area a guide is listed under: an editorial override's, else its primary package's.
 *
 * @param guide - The guide, by its slug and packages
 * @returns The one area the unfiltered index lists it under
 *
 * @example
 * ```typescript
 * primaryGuideArea({ slug: 'mirror-a-repository-with-github', packages: ['@hyperfrontend/forge', '@hyperfrontend/workspace'] }) // 'hosting'
 * ```
 */
export function primaryGuideArea(guide: Pick<GuideIndexEntry, 'slug' | 'packages'>): GuideAreaId {
  return GUIDE_AREA_OVERRIDES[guide.slug]?.area ?? areaOfPackage(guide.packages[0] ?? '')
}

/**
 * Every area whose filter finds a guide: its own first, then any the overrides add.
 *
 * @param guide - The guide, by its slug and packages
 * @returns The areas, without repeats
 */
export function guideAreas(guide: Pick<GuideIndexEntry, 'slug' | 'packages'>): GuideAreaId[] {
  const primary = primaryGuideArea(guide)
  const also = GUIDE_AREA_OVERRIDES[guide.slug]?.also ?? []
  return [primary, ...also.filter((area) => area !== primary)]
}

/**
 * Whether a value names an area, so a hand-edited URL cannot select a group that does not exist.
 *
 * @param value - A query parameter value
 * @returns True for a declared area's identifier
 */
export function isGuideAreaId(value: string): value is GuideAreaId {
  return GUIDE_AREAS.some((area) => area.id === value)
}

/** Rank of each type within an area, so a lesson leads the goal-oriented guides beside it. */
const TYPE_RANK: Readonly<Record<GuideIndexEntry['type'], number>> = { tutorial: 0, 'how-to': 1, recipe: 2, troubleshooting: 3 }

/** Rank of each editorial priority. */
const PRIORITY_RANK: Readonly<Record<GuideIndexEntry['priority'], number>> = { P0: 0, P1: 1, P2: 2 }

/**
 * Order the guides of one area: tutorials first, because a reader new to an
 * area is best served by a lesson; then editorial priority; then the title.
 *
 * @param guides - Guides in any order
 * @returns The same guides, in the order an area shows them
 */
export function orderWithinArea(guides: readonly GuideIndexEntry[]): GuideIndexEntry[] {
  return [...guides].sort(
    (a, b) =>
      TYPE_RANK[a.type] - TYPE_RANK[b.type] || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.title.localeCompare(b.title)
  )
}

/** One area with the guides listed under it. */
export interface GuideAreaGroup {
  /** The area */
  area: GuideArea
  /** Its guides, in {@link orderWithinArea} order */
  guides: GuideIndexEntry[]
}

/**
 * Group guides under the areas they are listed in, each guide once.
 *
 * @param guides - The guides to group
 * @returns The areas that hold any, in presentation order
 */
export function groupGuidesByArea(guides: readonly GuideIndexEntry[]): GuideAreaGroup[] {
  return GUIDE_AREAS.map((area) => ({
    area,
    guides: orderWithinArea(guides.filter((guide) => primaryGuideArea(guide) === area.id)),
  })).filter((group) => group.guides.length > 0)
}
