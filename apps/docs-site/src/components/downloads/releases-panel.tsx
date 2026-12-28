'use client'

import type { DayNumber } from '@/lib/download-analytics/calendar'
import type { View } from '@/lib/download-analytics/geometry'
import type { Release, ReleaseImpact } from '@/lib/download-analytics/releases'
import type { DailySeries, Horizon } from '@/lib/download-analytics/series'
import type { CSSProperties } from 'react'
import type { ChangelogLinks } from './release-rail'
import { Chevron, FoldToggle } from '@/components/size/size-parts'
import { dayLabel, formatCount, formatMean, formatShare, shortName } from '@/lib/download-analytics/format'
import { countedDays } from '@/lib/download-analytics/model'
import { AROUND_DAYS, BEFORE_DAYS, LATER_DAYS, releaseDayShare, releaseImpact } from '@/lib/download-analytics/releases'
import { useMemo, useState } from 'react'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { ReleaseList } from './release-rail'

/** How many release days are listed before the rest are folded away. */
const FOLD = 6

/** Props for {@link ReleasesPanel}. */
export interface ReleasesPanelProps {
  /** The downloads the releases are read against: one package, or several summed */
  series: DailySeries
  /** The releases of the packages in scope, oldest first */
  releases: readonly Release[]
  /** The days in view */
  view: View
  /** How far npm has counted, and how far back it may still revise */
  horizon: Horizon
  /** Where each package's release history is */
  changelogs: ChangelogLinks
}

/** One day on which at least one version was published. */
interface ReleaseDay {
  /** The day */
  day: DayNumber
  /** The versions published on it */
  releases: Release[]
  /** The downloads around it */
  impact: ReleaseImpact
}

/** One span a release day is read against. */
interface ImpactSpan {
  /** Which of a release day's three means the span is */
  key: 'before' | 'around' | 'later'
  /** What its column is called */
  label: string
  /** What the mean is taken over, said in full on hover */
  title: string
}

/** The three spans a release day is read against, with what each is called. */
const SPANS: readonly ImpactSpan[] = [
  { key: 'before', label: 'Before', title: `Mean per day over the ${BEFORE_DAYS} days before` },
  { key: 'around', label: 'Release week', title: `Mean per day over the ${AROUND_DAYS} days from the release` },
  { key: 'later', label: 'After', title: `Mean per day over the ${LATER_DAYS} days after that` },
]

/**
 * One line naming the packages a day's versions belong to.
 *
 * @param releases - The versions published on the day
 * @returns `features 0.15.3`, or `4 versions of 3 packages`
 */
function headline(releases: readonly Release[]): string {
  if (releases.length === 1) return `${shortName(releases[0].package)} ${releases[0].version}`
  const packages = createSet(releases.map((release) => release.package)).size
  return packages === 1
    ? `${releases.length} versions of ${shortName(releases[0].package)}`
    : `${releases.length} versions of ${packages} packages`
}

/**
 * Releases set beside the downloads around them, for a reader asking whether a version moved anything.
 *
 * The page states what happened and leaves the cause alone. A version is
 * fetched by mirrors, scanners and build machines within hours of being
 * published, so the days around a release run high whoever adopts it; what
 * tells a spike from a change is the weeks after, which each row sets beside
 * the week before. A later release inside that window is counted and said,
 * since the "after" of one release is then the "release week" of another.
 * @param props - See {@link ReleasesPanelProps}.
 * @param props.series - The downloads the releases are read against
 * @param props.releases - The releases of the packages in scope
 * @param props.view - The days in view
 * @param props.horizon - How far npm has counted
 * @param props.changelogs - Where each package's release history is
 * @returns The section's contents.
 * @example
 * ```tsx
 * <ReleasesPanel series={sum} releases={releases} view={view} horizon={horizon} changelogs={links} />
 * ```
 */
export function ReleasesPanel({ series, releases, view, horizon, changelogs }: ReleasesPanelProps) {
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState<DayNumber | null>(null)
  const [from, to] = countedDays(view, horizon)

  const days = useMemo(() => {
    const byDay = createMap<DayNumber, Release[]>()
    for (const release of releases) {
      const held = byDay.get(release.day)
      if (held === undefined) byDay.set(release.day, [release])
      else held.push(release)
    }
    const all = [...byDay.keys()]
    return all
      .filter((day) => day >= from && day <= to)
      .map((day): ReleaseDay => ({ day, releases: byDay.get(day) ?? [], impact: releaseImpact(series, day, all) }))
      .reverse()
  }, [releases, series, from, to])

  const share = useMemo(
    () => releaseDayShare(series, createSet(releases.map((release) => release.day)), from, to),
    [series, releases, from, to]
  )
  const quiet = share.days - share.releaseDays
  const shown = open ? days : days.slice(0, FOLD)

  if (days.length === 0) {
    return <p className="dl-note">No version was published in the days in view.</p>
  }

  return (
    <div className="dl-releases">
      <p className="dl-releases__lead">
        A version went out on <strong>{share.releaseDays}</strong> of the {share.days} days in view.{' '}
        {share.downloads === 0 || quiet === 0 ? null : (
          <>
            Those days hold <strong>{formatShare(share.onReleaseDays / share.downloads)}</strong> of the downloads:{' '}
            {formatMean(share.onReleaseDays / share.releaseDays)} a day, against{' '}
            {formatMean((share.downloads - share.onReleaseDays) / quiet)} on the others.
          </>
        )}
      </p>
      <p className="dl-note">
        Mirrors, scanners and build machines fetch a version within hours of its publication, so release days run high whoever adopts it.
        The weeks after are the ones to read: each row sets them beside the week before, as mean downloads a day.
      </p>

      <ul className="dl-releases__list">
        {shown.map(({ day, releases: published, impact }) => {
          const peak = max(impact.before ?? 0, impact.around ?? 0, impact.later ?? 0, 1)
          const isOpen = expanded === day
          return (
            <li key={day} className="dl-release" data-open={isOpen}>
              <button type="button" className="dl-release__summary" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : day)}>
                <Chevron />
                <span className="dl-release__day">{dayLabel(day)}</span>
                <span className="dl-release__what">{headline(published)}</span>
                <span className="dl-release__spans">
                  {SPANS.map((span) => {
                    const value = impact[span.key]
                    return (
                      <span key={span.key} className="dl-release__span" data-span={span.key} title={span.title}>
                        <span className="dl-release__label">{span.label}</span>
                        <span className="dl-release__bar" aria-hidden="true">
                          <span style={{ '--dl-value': value === null ? 0 : value / peak } as CSSProperties} />
                        </span>
                        <span className="dl-release__figure">{value === null ? '–' : formatMean(value)}</span>
                      </span>
                    )
                  })}
                </span>
              </button>
              {isOpen ? (
                <div className="dl-release__panel">
                  <ReleaseList releases={published} changelogs={changelogs} />
                  <p className="dl-note">
                    {impact.onDay === null
                      ? 'npm has not counted the day itself yet.'
                      : `${formatCount(impact.onDay)} downloads on the day itself.`}{' '}
                    {impact.later === null ? `The ${LATER_DAYS} days after the release week are not counted in full yet. ` : null}
                    {impact.before === null ? `There are not ${BEFORE_DAYS} counted days before it to compare with. ` : null}
                    {impact.followedBy === 0
                      ? null
                      : `${impact.followedBy} later release ${impact.followedBy === 1 ? 'day falls' : 'days fall'} inside the days compared, so they are not this release's alone.`}
                  </p>
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
      <FoldToggle hidden={days.length - shown.length} open={open} total={days.length} noun="release days" onToggle={setOpen} />
    </div>
  )
}
