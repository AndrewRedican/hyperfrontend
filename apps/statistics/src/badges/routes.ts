import type { Theme } from '@hyperfrontend/badges'
import type { Route } from '@hyperfrontend/server'
import type { Held } from '../state/held'
import type { Drawn } from './answer'
import {
  contributorsBadge,
  downloadsBadge,
  isomorphicBadge,
  licenseBadge,
  nodeBadge,
  sizeBadge,
  starsBadge,
  treeShakingBadge,
  unpackedBadge,
  versionBadge,
} from '@hyperfrontend/badges'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { hasOwn } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError, route } from '@hyperfrontend/server'
import { lastMonth } from '../downloads'
import { newestUnpacked, newestVerified } from '../sizes/model'
import { answerBadge, badgeDrawings, themeOf } from './answer'

/** What the badge routes draw from. */
export interface BadgeSources {
  /** The tracked packages: the only packages a badge is drawn for. */
  readonly packages: readonly string[]
  /** The tracked packages the isomorphic badge marks. */
  readonly isomorphic: readonly string[]
  /** What the service holds. */
  readonly held: Held
}

/** One badge: the values it shows, and how it is drawn from them. */
interface Shown {
  /** The values, of which a null one is not known yet. */
  readonly values: readonly unknown[]
  /** Draws the badge in a look. */
  readonly draw: (theme: Theme) => string
}

/**
 * Builds the badge routes of the packages and of the repository: each image drawn from what the service holds, never from the request.
 * A package the settings do not track and a badge with no such name answer 404 without an image; a query other than `theme=dark` answers
 * 400. No badge reaches the store or anything outside.
 *
 * @param sources - The tracked packages and what the service holds.
 * @returns The routes, by name, for the kernel's router.
 *
 * @example Mounting the badges
 * ```typescript
 * router(badgeRoutes({ packages: config.immutable.packages, isomorphic: config.immutable.isomorphic, held }))
 * // GET /v1/badges/@hyperfrontend/nexus/version.svg answers npm: v3.0.6
 * ```
 */
export function badgeRoutes(sources: BadgeSources): Record<string, Route> {
  const { held } = sources
  const drawings = badgeDrawings()
  const packageBadges: Readonly<Record<string, (name: string) => Shown>> = {
    'version.svg': (name) => {
      const version = held.facts.get(name)?.version ?? null
      return { values: [version], draw: (theme) => versionBadge(name, version, theme) }
    },
    'downloads.svg': (name) => {
      const count = lastMonth(held.history, name)
      return { values: [count], draw: (theme) => downloadsBadge(count, theme) }
    },
    'license.svg': (name) => {
      const license = held.facts.get(name)?.license ?? null
      return { values: [license], draw: (theme) => licenseBadge(license, theme) }
    },
    'node.svg': (name) => {
      const range = held.facts.get(name)?.node ?? null
      return { values: [range], draw: (theme) => nodeBadge(range, theme) }
    },
    'tree-shaking.svg': (name) => {
      const facts = held.facts.get(name)
      const free = facts === undefined ? null : !facts.sideEffects
      return { values: [free], draw: (theme) => treeShakingBadge(free, theme) }
    },
    'isomorphic.svg': (name) => {
      const isomorphic = sources.isomorphic.includes(name)
      return { values: [isomorphic], draw: (theme) => isomorphicBadge(isomorphic, theme) }
    },
    'size.svg': (name) => {
      const newest = newestVerified(held.sizes.get(name))
      const headline =
        newest === null
          ? null
          : { kind: newest.headline.kind, bytes: newest.headline.bytes, smallest: newest.headline.smallest?.bytes ?? null }
      return { values: [headline], draw: (theme) => sizeBadge(headline, theme) }
    },
    'unpacked.svg': (name) => {
      const unpacked = newestUnpacked(held.sizes.get(name))
      return { values: [unpacked], draw: (theme) => unpackedBadge(unpacked, theme) }
    },
  }
  const repositoryBadges: Readonly<Record<string, () => Shown>> = {
    'stars.svg': () => {
      const stars = held.repository?.stars ?? null
      return { values: [stars], draw: (theme) => starsBadge(stars, theme) }
    },
    'contributors.svg': () => {
      const contributors = held.repository?.contributors ?? null
      return { values: [contributors], draw: (theme) => contributorsBadge(contributors, theme) }
    },
    'license.svg': () => {
      const license = held.repository?.license ?? null
      return { values: [license], draw: (theme) => licenseBadge(license, theme) }
    },
  }
  const drawn = (key: string, shown: Shown, theme: Theme): Drawn =>
    drawings.get(`${key}|${theme}`, stringify(shown.values), shown.values.includes(null), () => shown.draw(theme))
  return {
    packageBadge: route('GET', '/v1/badges/:scope/:name/:file', (request) => {
      const { scope, name, file } = request.params
      const packageName = `${scope}/${name}`
      // why: a name is looked up only among the table's own members, so `toString` or `__proto__` is a badge like any other unknown one
      if (!sources.packages.includes(packageName) || !hasOwn(packageBadges, file)) throw httpError(404, 'not-found')
      return answerBadge(
        request,
        drawn(`${file}|${packageName}`, (packageBadges[file] as (name: string) => Shown)(packageName), themeOf(request.url))
      )
    }),
    repositoryBadge: route('GET', '/v1/repository/badges/:file', (request) => {
      const { file } = request.params
      if (!hasOwn(repositoryBadges, file)) throw httpError(404, 'not-found')
      return answerBadge(request, drawn(`repository|${file}`, (repositoryBadges[file] as () => Shown)(), themeOf(request.url)))
    }),
  }
}
