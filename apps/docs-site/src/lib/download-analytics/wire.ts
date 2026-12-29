import type { DownloadDay, DownloadsSnapshot, PackageDownloads } from '../downloads'
import type { Day } from '../npm-downloads/dates'
import type { Publication, ReleaseNotes } from './releases'
import type { DailySeries } from './series'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { addDays } from '../npm-downloads/dates'
import { dayNumber } from './calendar'

/** One package as the page is sent it: its counts as a bare run from its first day, and where its pages are. */
export interface WirePackage {
  /** Full npm package name */
  readonly name: string
  /** The day of the first count */
  readonly first: Day
  /** One count a day, consecutive from `first` */
  readonly counts: readonly number[]
  /** The package's documentation page, or null where the site has none */
  readonly docs: string | null
  /** The package's release history page, or null where the site has none */
  readonly changelog: string | null
}

/** A release's notes, counted: whether anything breaks, then features, fixes and everything else. */
export type WireNotes = readonly [breaking: 0 | 1, features: number, fixes: number, other: number]

/** One publication as the page is sent it. */
export interface WireRelease {
  /** The index of its package in the packages sent with it */
  readonly package: number
  /** The version published */
  readonly version: string
  /** When npm says it was published, as an ISO timestamp */
  readonly at: string
  /** What its changelog entry holds, or null where it has none */
  readonly notes: WireNotes | null
}

/**
 * Everything the downloads page is built with, in the form it crosses to the browser in.
 *
 * A day of a package is a number in a run rather than an object naming its
 * day, which is a tenth of the bytes for the same history. The page expands
 * it once, where it lands.
 */
export interface DownloadsWire {
  /** The newest day npm had finished counting when the figures were last refreshed */
  readonly frontier: Day
  /** When the figures were last refreshed, as an ISO timestamp */
  readonly refreshedAt: string
  /** How many days behind the frontier npm may still revise */
  readonly revalidationDays: number
  /** Every tracked package, most downloaded first */
  readonly packages: readonly WirePackage[]
  /** Every publication of those packages, in any order */
  readonly releases: readonly WireRelease[]
}

/** Where a package's pages are. */
export interface PackageLinks {
  /** Its documentation page, or null */
  readonly docs: string | null
  /** Its release history page, or null */
  readonly changelog: string | null
}

/** What packing needs beside the snapshot. */
export interface PackOptions {
  /** How many days behind the frontier npm may still revise */
  readonly revalidationDays: number
  /** Where a package's pages are */
  readonly linksOf: (packageName: string) => PackageLinks
  /** Every known publication */
  readonly publications: readonly Publication[]
  /** What a version's changelog entry holds, or null */
  readonly notesOf: (packageName: string, version: string) => ReleaseNotes | null
}

/**
 * Pack a snapshot and the publication history for the browser.
 *
 * A publication of a package the snapshot does not track is left out: the
 * page has no downloads to set it against.
 *
 * @param snapshot - The download history, as the build reads it
 * @param options - See {@link PackOptions}
 * @returns The packed form
 *
 * @example
 * ```typescript
 * const wire = packDownloads(snapshot, { revalidationDays: 7, linksOf, publications, notesOf })
 * wire.packages[0].counts.length // the days tracked of the most downloaded package
 * ```
 */
export function packDownloads(snapshot: DownloadsSnapshot, options: PackOptions): DownloadsWire {
  const index = createMap(snapshot.packages.map((entry, position): [string, number] => [entry.package, position]))
  const releases: WireRelease[] = []
  for (const publication of options.publications) {
    const position = index.get(publication.package)
    if (position === undefined) continue
    const notes = options.notesOf(publication.package, publication.version)
    releases.push({
      package: position,
      version: publication.version,
      at: publication.publishedAt,
      notes: notes === null ? null : [notes.breaking ? 1 : 0, notes.features, notes.fixes, notes.other],
    })
  }
  return {
    frontier: snapshot.frontier,
    refreshedAt: snapshot.refreshedAt,
    revalidationDays: options.revalidationDays,
    packages: snapshot.packages.map((entry) => ({
      name: entry.package,
      first: entry.firstDay,
      counts: entry.days.map((day) => day.downloads),
      ...options.linksOf(entry.package),
    })),
    releases,
  }
}

/**
 * Expand the packed form back into the snapshot the live overlay reads.
 *
 * @param wire - The packed form
 * @returns The snapshot, each day named again
 *
 * @example
 * ```typescript
 * unpackSnapshot(wire).packages[0].days[0] // { day: '2026-06-28', downloads: 60 }
 * ```
 */
export function unpackSnapshot(wire: DownloadsWire): DownloadsSnapshot {
  const packages: PackageDownloads[] = wire.packages.map((entry) => {
    const days: DownloadDay[] = entry.counts.map((downloads, index) => ({ day: addDays(entry.first, index), downloads }))
    return {
      package: entry.name,
      total: entry.counts.reduce((sum, count) => sum + count, 0),
      firstDay: entry.first,
      lastDay: addDays(entry.first, entry.counts.length - 1),
      days,
    }
  })
  return {
    frontier: wire.frontier,
    refreshedAt: wire.refreshedAt,
    packages,
    total: packages.reduce((sum, entry) => sum + entry.total, 0),
  }
}

/** What a packed form says was published, read back out. */
export interface UnpackedPublications {
  /** Every version published, each naming its package in full */
  publications: Publication[]
  /** The notes sent with a version, by `name@version` */
  notes: Map<string, ReleaseNotes>
}

/**
 * The publications of a packed form, each naming its package again.
 *
 * @param wire - The packed form
 * @returns The publications and, by package and version, the notes sent with them
 *
 * @example
 * ```typescript
 * unpackPublications(wire).publications[0] // { package: '@hyperfrontend/nexus', version: '0.1.0', publishedAt: '2026-02-15T…' }
 * ```
 */
export function unpackPublications(wire: DownloadsWire): UnpackedPublications {
  const publications: Publication[] = []
  const notes = createMap<string, ReleaseNotes>()
  for (const release of wire.releases) {
    const name = wire.packages[release.package]?.name
    if (name === undefined) continue
    publications.push({ package: name, version: release.version, publishedAt: release.at })
    if (release.notes !== null) {
      const [breaking, features, fixes, other] = release.notes
      notes.set(`${name}@${release.version}`, { breaking: breaking === 1, features, fixes, other })
    }
  }
  return { publications, notes }
}

/**
 * A snapshot's packages as the series the analysis reads.
 *
 * @param snapshot - The download history
 * @returns One series a package, in the snapshot's order
 *
 * @example
 * ```typescript
 * seriesOf(snapshot)[0] // { name: '@hyperfrontend/features', start: 20632, counts: [60, 5, 10, …] }
 * ```
 */
export function seriesOf(snapshot: DownloadsSnapshot): DailySeries[] {
  return snapshot.packages.map((entry) => ({
    name: entry.package,
    start: dayNumber(entry.firstDay),
    counts: entry.days.map((day) => day.downloads),
  }))
}
