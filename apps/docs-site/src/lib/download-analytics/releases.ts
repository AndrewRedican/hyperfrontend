import type { DayNumber } from './calendar'
import type { DailySeries } from './series'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { parseVersion } from '../semver-range'
import { dayNumber } from './calendar'
import { observedBetween, sumBetween } from './series'

/** How big a step a version took from the one published before it. */
export type ReleaseStep = 'initial' | 'major' | 'minor' | 'patch'

/** What a release's changelog entry holds, counted. */
export interface ReleaseNotes {
  /** Whether any note is marked breaking */
  readonly breaking: boolean
  /** Notes filed under features */
  readonly features: number
  /** Notes filed under fixes */
  readonly fixes: number
  /** Notes filed anywhere else, dependency updates among them */
  readonly other: number
}

/** One version of one package, as npm published it. */
export interface Release {
  /** The package's full name */
  readonly package: string
  /** The version published */
  readonly version: string
  /** When npm says it was published, as an ISO timestamp */
  readonly at: string
  /** The UTC day of that time, which is the day npm counts its first downloads in */
  readonly day: DayNumber
  /** How big a step it took from the version published before it */
  readonly step: ReleaseStep
  /** What its changelog entry holds, or null where the changelog has no entry for it */
  readonly notes: ReleaseNotes | null
}

/** One version and when npm published it, before it is placed among the others. */
export interface Publication {
  /** The package's full name */
  readonly package: string
  /** The version published */
  readonly version: string
  /** When npm says it was published, as an ISO timestamp */
  readonly publishedAt: string
}

/**
 * How big a step a version took from the one published before it.
 *
 * Judged on the numbers alone: the first version of a package is `initial`, a
 * change of major is `major` whatever else moved, and a version that cannot
 * be read is treated as a patch.
 *
 * @param version - The version published
 * @param previous - The version published before it, or null for the first
 * @returns `initial`, `major`, `minor` or `patch`
 *
 * @example
 * ```typescript
 * stepBetween('0.10.0', '0.9.1') // 'minor'
 * stepBetween('0.1.0', null) // 'initial'
 * ```
 */
export function stepBetween(version: string, previous: string | null): ReleaseStep {
  if (previous === null) return 'initial'
  const current = parseVersion(version)
  const before = parseVersion(previous)
  if (current === null || before === null) return 'patch'
  if (current.major !== before.major) return 'major'
  return current.minor !== before.minor ? 'minor' : 'patch'
}

/**
 * Place publications in time and say what step each took.
 *
 * @param publications - Every version of every package, in any order
 * @param notesOf - What a version's changelog entry holds, or null where it has none
 * @returns The releases, oldest first
 *
 * @example
 * ```typescript
 * buildReleases(records, (name, version) => notes.get(`${name}@${version}`) ?? null)
 * ```
 */
export function buildReleases(
  publications: readonly Publication[],
  notesOf: (packageName: string, version: string) => ReleaseNotes | null
): Release[] {
  const previous = createMap<string, string>()
  return [...publications]
    .sort((a, b) => (a.publishedAt < b.publishedAt ? -1 : a.publishedAt > b.publishedAt ? 1 : a.package < b.package ? -1 : 1))
    .map((publication) => {
      const step = stepBetween(publication.version, previous.get(publication.package) ?? null)
      previous.set(publication.package, publication.version)
      return {
        package: publication.package,
        version: publication.version,
        at: publication.publishedAt,
        day: dayNumber(publication.publishedAt.slice(0, 10)),
        step,
        notes: notesOf(publication.package, publication.version),
      }
    })
}

/** How many days the figure before a release is averaged over. */
export const BEFORE_DAYS = 7

/** How many days, the release day first, the figure around a release is averaged over. */
export const AROUND_DAYS = 7

/** How many days after those the later figure is averaged over. */
export const LATER_DAYS = 21

/**
 * Daily downloads before, around and after one day, each a mean over a fixed window.
 *
 * The three figures describe what happened around a release. They do not say
 * the release caused it: a registry mirror copying a new version and a
 * pipeline installing it both count as downloads, and another release inside
 * the later window moves that figure as much as any lasting interest would.
 */
export interface ReleaseImpact {
  /** Mean daily downloads over the {@link BEFORE_DAYS} days before the day, or null where they were not all observed */
  readonly before: number | null
  /** Mean daily downloads over the {@link AROUND_DAYS} days from the day, or null where they were not all observed */
  readonly around: number | null
  /** Mean daily downloads over the {@link LATER_DAYS} days after those, or null where they were not all observed */
  readonly later: number | null
  /** Downloads counted on the day itself, or null where it was not observed */
  readonly onDay: number | null
  /** How many other releases the later window holds, each of which moves the later figure by itself */
  readonly followedBy: number
}

/**
 * The mean of a series over a span, where the series covers all of it.
 *
 * @param series - The daily counts
 * @param from - The span's first day
 * @param to - The span's last day
 * @returns The mean, or null where a day of the span was not observed
 */
function meanBetween(series: DailySeries, from: DayNumber, to: DayNumber): number | null {
  const days = to - from + 1
  return observedBetween(series, from, to) === days ? sumBetween(series, from, to) / days : null
}

/**
 * Daily downloads before, around and after a release day.
 *
 * @param series - The daily counts the release is read against
 * @param day - When the versions were published
 * @param releaseDays - Every release day of the same series, in any order, the day itself included or not
 * @returns The three means, each null where its window was not observed whole
 *
 * @example
 * ```typescript
 * releaseImpact(series, release.day, releases.map((entry) => entry.day))
 * // { before: 41.3, around: 212.1, later: 58.9, onDay: 487, followedBy: 2 }
 * ```
 */
export function releaseImpact(series: DailySeries, day: DayNumber, releaseDays: readonly DayNumber[]): ReleaseImpact {
  const laterFrom = day + AROUND_DAYS
  const laterTo = laterFrom + LATER_DAYS - 1
  return {
    before: meanBetween(series, day - BEFORE_DAYS, day - 1),
    around: meanBetween(series, day, laterFrom - 1),
    later: meanBetween(series, laterFrom, laterTo),
    onDay: observedBetween(series, day, day) === 1 ? sumBetween(series, day, day) : null,
    followedBy: releaseDays.filter((other) => other > day && other <= laterTo).length,
  }
}

/** How much of a span's downloads fell on days a release was published. */
export interface ReleaseDayShare {
  /** Observed days in the span */
  readonly days: number
  /** How many of them saw at least one release */
  readonly releaseDays: number
  /** Downloads over the span */
  readonly downloads: number
  /** Downloads on the days that saw a release */
  readonly onReleaseDays: number
}

/**
 * How a span's downloads divide between days with a release and days without one.
 *
 * A count of coincidence and nothing more: it says how much of the activity
 * shares a day with a publication, which is where a reader should look first,
 * not why the activity happened.
 *
 * @param series - The daily counts
 * @param releaseDays - The days at least one release was published
 * @param from - The span's first day
 * @param to - The span's last day
 * @returns The division, counted over the observed days of the span
 *
 * @example
 * ```typescript
 * releaseDayShare(ecosystem, new Set(releases.map((entry) => entry.day)), origin, frontier)
 * // { days: 316, releaseDays: 76, downloads: 125175, onReleaseDays: 93828 }
 * ```
 */
export function releaseDayShare(series: DailySeries, releaseDays: ReadonlySet<DayNumber>, from: DayNumber, to: DayNumber): ReleaseDayShare {
  let days = 0
  let withRelease = 0
  let downloads = 0
  let onReleaseDays = 0
  for (let day = from; day <= to; day += 1) {
    if (observedBetween(series, day, day) === 0) continue
    const count = sumBetween(series, day, day)
    days += 1
    downloads += count
    if (releaseDays.has(day)) {
      withRelease += 1
      onReleaseDays += count
    }
  }
  return { days, releaseDays: withRelease, downloads, onReleaseDays }
}

/** Releases drawn as one mark because they sit too close to tell apart. */
export interface ReleaseCluster {
  /** Where the mark sits, the mean of its releases' positions */
  readonly x: number
  /** The first day any of its releases was published */
  readonly from: DayNumber
  /** The last day any of its releases was published */
  readonly to: DayNumber
  /** The releases, oldest first */
  readonly releases: readonly Release[]
}

/** The releases one mark stands for, while marks are still being folded together. */
interface MarkGroup {
  /** Where its releases sit along the axis, added up, in pixels */
  sum: number
  /** The releases folded into the mark, oldest first */
  members: Release[]
}

/**
 * Group releases whose marks would overlap at the current zoom.
 *
 * Releases are walked in time order. Each starts as a mark of its own at its
 * day, and a mark closer than the gap to the one before it is folded into
 * that one, which then sits at the mean of everything it holds; the fold
 * repeats while the merged mark still crowds its neighbour. So two marks are
 * never closer than the gap, however dense the releases, and zooming in
 * splits a mark into its parts.
 *
 * @param releases - The releases to place, oldest first
 * @param position - Where a day sits along the axis, in pixels
 * @param gap - The least distance two marks may sit apart, in pixels
 * @returns The clusters, left to right
 *
 * @example
 * ```typescript
 * clusterReleases(releases, (day) => scale(day), 14).filter((cluster) => cluster.releases.length > 1)
 * ```
 */
export function clusterReleases(releases: readonly Release[], position: (day: DayNumber) => number, gap: number): ReleaseCluster[] {
  const groups: MarkGroup[] = []
  const centre = (group: MarkGroup): number => group.sum / group.members.length
  for (const release of releases) {
    groups.push({ sum: position(release.day), members: [release] })
    for (let last = groups.length - 1; last > 0 && centre(groups[last]) - centre(groups[last - 1]) < gap; last -= 1) {
      const folded = groups.pop() as MarkGroup
      groups[last - 1].sum += folded.sum
      groups[last - 1].members.push(...folded.members)
    }
  }
  return groups.map((group) => ({
    x: centre(group),
    from: group.members[0].day,
    to: group.members[group.members.length - 1].day,
    releases: group.members,
  }))
}
