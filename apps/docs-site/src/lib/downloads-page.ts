import type { ReleaseNotes } from './download-analytics/releases'
import type { DownloadsWire } from './download-analytics/wire'
import type { AttributionWire } from './first-party/attribution'
import { resolve } from 'node:path'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { changelogRouteFor, getChangelogMarkdown } from './changelog'
import { parseChangelog } from './changelog-parse'
import { summarizeRelease } from './changelog-view'
import { LIBRARIES } from './content'
import { dayNumber } from './download-analytics/calendar'
import { DOWNLOADS_DOCUMENT } from './download-analytics/document'
import { downloadsMarkdown } from './download-analytics/markdown'
import { packDownloads, seriesOf, unpackSnapshot } from './download-analytics/wire'
import { getDownloadsSnapshot } from './downloads'
import { packAttribution } from './first-party/attribution'
import { readLedger } from './first-party/ledger'
import { attributionMarkdown } from './first-party/markdown'
import { REVALIDATION_DAYS } from './npm-downloads/model'
import { readReleases } from './npm-releases/dataset'
import { directoryPage, filePage } from './repository'
import { SITE_URL, STATISTICS_ORIGIN } from './site'

/** Where the committed publication history is read from at build time. */
const RELEASES_DIR = resolve(process.cwd(), 'data/npm-releases')

/** Route prefix every package's documentation lives under. */
const LIBRARIES_PREFIX = '/docs/libraries/'

/** Where the committed ledger of first-party fetches is read from at build time. */
const LEDGER_DIR = resolve(process.cwd(), 'data/first-party')

/** The page's data, built once for the life of the build. */
let cache: DownloadsWire | null = null

/**
 * What each published version's changelog entry holds, by package and version.
 *
 * @param packages - The packages to read the changelogs of
 * @returns The counted notes, keyed `name@version`
 */
function changelogNotes(packages: readonly string[]): Map<string, ReleaseNotes> {
  const notes = createMap<string, ReleaseNotes>()
  for (const name of packages) {
    const markdown = getChangelogMarkdown(name)
    if (markdown === null) continue
    for (const release of parseChangelog(markdown)) notes.set(`${name}@${release.version}`, summarizeRelease(release))
  }
  return notes
}

/**
 * Everything the downloads page is built with: the committed download
 * history, every version npm published and when, and what each version's
 * changelog entry holds.
 *
 * Three sources, each the authority for its own fact. The daily counts are
 * npm's download statistics. A version's publication time is npm's too, from
 * the registry, because a changelog is dated when its version is cut and
 * that can be a day or two before it is published. What a version changed is
 * the changelog's, which is the only place that says.
 *
 * @returns The page's data packed for the browser, or null when no history has been collected yet
 *
 * @example
 * ```typescript
 * getDownloadsWire()?.releases.length // every published version of every tracked package
 * ```
 */
export function getDownloadsWire(): DownloadsWire | null {
  if (cache !== null) return cache
  const snapshot = getDownloadsSnapshot()
  if (snapshot === null) return null

  const notes = changelogNotes(snapshot.packages.map((entry) => entry.package))
  const routes = createMap(LIBRARIES.map((library): [string, string] => [library.packageName, `${LIBRARIES_PREFIX}${library.slug}`]))
  cache = packDownloads(snapshot, {
    revalidationDays: REVALIDATION_DAYS,
    linksOf: (name) => {
      const route = routes.get(name)
      if (route === undefined) return { docs: null, changelog: null }
      return { docs: `${route}/`, changelog: getChangelogMarkdown(name) === null ? null : `${changelogRouteFor(route)}/` }
    },
    publications: readReleases(RELEASES_DIR),
    notesOf: (name, version) => notes.get(`${name}@${version}`) ?? null,
  })
  return cache
}

/**
 * What is on record as fetched by this project's own infrastructure, packed for the page.
 *
 * @returns The ledger folded to a figure a day for each package, or null when no history has been collected yet
 *
 * @example
 * ```typescript
 * getDownloadsAttribution()?.coverage.ci // the days the pipeline's records are complete for
 * ```
 */
export function getDownloadsAttribution(): AttributionWire | null {
  const wire = getDownloadsWire()
  if (wire === null) return null
  return packAttribution(
    readLedger(LEDGER_DIR),
    wire.packages.map((entry) => entry.name),
    wire.frontier
  )
}

/**
 * The downloads page as Markdown, written from the same data the page is built with.
 *
 * @returns The document, or null when no history has been collected yet
 *
 * @example
 * ```typescript
 * getDownloadsMarkdown()?.startsWith('# Downloads') // true
 * ```
 */
export function getDownloadsMarkdown(): string | null {
  const wire = getDownloadsWire()
  if (wire === null) return null
  const attribution = getDownloadsAttribution()
  const own =
    attribution === null
      ? []
      : attributionMarkdown(attribution, seriesOf(unpackSnapshot(wire)), dayNumber(wire.frontier), {
          ledger: directoryPage('apps/docs-site/data/first-party'),
          collector: filePage('apps/docs-site/scripts/refresh-first-party.ts'),
        })
  return downloadsMarkdown(
    wire,
    {
      site: SITE_URL,
      route: DOWNLOADS_DOCUMENT.route,
      dataset: directoryPage('apps/docs-site/data/npm-downloads'),
      releases: directoryPage('apps/docs-site/data/npm-releases'),
      collector: directoryPage('apps/statistics/src/collector'),
      service: STATISTICS_ORIGIN,
    },
    own.length === 0 ? [] : [own]
  )
}
