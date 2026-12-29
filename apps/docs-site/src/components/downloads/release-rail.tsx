'use client'

import type { Release, ReleaseCluster } from '@/lib/download-analytics/releases'
import { releaseAnchor } from '@/lib/changelog-view'
import { shortName, spanLabel } from '@/lib/download-analytics/format'
import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** How many releases a card lists before it points at the section that lists them all. */
const MAX_LISTED = 7

/** Where a package's release history is, by its full name. */
export type ChangelogLinks = ReadonlyMap<string, string | null>

/**
 * What a version changed, in the fewest words its changelog entry supports.
 *
 * @param release - The release
 * @returns The words
 *
 * @example
 * ```typescript
 * describeRelease(release) // 'minor · 2 features · 1 fix'
 * ```
 */
export function describeRelease(release: Release): string {
  const parts: string[] = []
  if (release.step !== 'patch') parts.push(release.step === 'initial' ? 'first version' : release.step)
  const notes = release.notes
  if (notes === null) return [...parts, 'no changelog entry'].join(' · ')
  if (notes.breaking) parts.push('breaking')
  if (notes.features > 0) parts.push(`${notes.features} ${notes.features === 1 ? 'feature' : 'features'}`)
  if (notes.fixes > 0) parts.push(`${notes.fixes} ${notes.fixes === 1 ? 'fix' : 'fixes'}`)
  if (notes.features === 0 && notes.fixes === 0 && notes.other > 0) parts.push('dependency updates')
  return parts.join(' · ')
}

/** Props for {@link ReleaseList}. */
export interface ReleaseListProps {
  /** The releases to list, oldest first */
  releases: readonly Release[]
  /** Where each package's release history is */
  changelogs: ChangelogLinks
  /** How many to list before the rest are counted */
  limit?: number
}

/**
 * Versions, each linked to its entry in its package's release history.
 * @param props - See {@link ReleaseListProps}.
 * @param props.releases - The releases to list
 * @param props.changelogs - Where each package's release history is
 * @param props.limit - How many to list before the rest are counted
 * @returns The list.
 */
export function ReleaseList({ releases, changelogs, limit = releases.length }: ReleaseListProps) {
  return (
    <ul className="dl-release-list">
      {releases.slice(0, limit).map((release) => {
        const changelog = changelogs.get(release.package) ?? null
        const label = (
          <>
            <span className="dl-release-list__name">{shortName(release.package)}</span> {release.version}
          </>
        )
        return (
          <li key={`${release.package}@${release.version}`}>
            {changelog === null || release.notes === null ? (
              <span className="dl-release-list__version">{label}</span>
            ) : (
              <Link href={`${changelog}#${releaseAnchor(release.version)}`} className="dl-release-list__version">
                {label}
              </Link>
            )}
            <span className="dl-release-list__what">{describeRelease(release)}</span>
          </li>
        )
      })}
      {releases.length > limit ? (
        <li className="dl-release-list__more">
          <a href="#releases">{`and ${releases.length - limit} more under Releases`}</a>
        </li>
      ) : null}
    </ul>
  )
}

/** Props for {@link ReleaseRail}. */
export interface ReleaseRailProps {
  /** The marks to draw, left to right, positioned in pixels from the plot's left edge */
  clusters: readonly ReleaseCluster[]
  /** The plot's width in pixels */
  width: number
  /** The space left of the plot, in pixels */
  inset: number
  /** The index of the mark whose card is open, or null */
  open: number | null
  /** Called with the index of a mark to open, or null to close */
  onOpen: (index: number | null) => void
  /** Called with the index of the mark pointed at, or null */
  onPoint: (index: number | null) => void
  /** Where each package's release history is */
  changelogs: ChangelogLinks
}

/**
 * The strip of release marks under a chart's time axis.
 *
 * One mark a release, or one a cluster where releases sit too close to tell
 * apart at the current zoom, with the number it stands for. Pointing at a
 * mark draws its day across the plot; choosing it opens a card that names the
 * versions and links each to its notes. The card closes on Escape or on a
 * press anywhere else. The strip says when versions were published and
 * nothing about why downloads moved.
 * @param props - See {@link ReleaseRailProps}.
 * @param props.clusters - The marks to draw
 * @param props.width - The plot's width
 * @param props.inset - The space left of the plot
 * @param props.open - The index of the mark whose card is open
 * @param props.onOpen - Called with the index of a mark to open
 * @param props.onPoint - Called with the index of the mark pointed at
 * @param props.changelogs - Where each package's release history is
 * @returns The strip.
 */
export function ReleaseRail({ clusters, width, inset, open, onOpen, onPoint, changelogs }: ReleaseRailProps) {
  const railRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open === null) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onOpen(null)
    }
    const onPress = (event: PointerEvent): void => {
      if (railRef.current !== null && !railRef.current.contains(event.target as Node)) onOpen(null)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPress)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPress)
    }
  }, [open, onOpen])

  const opened = open === null ? undefined : clusters[open]

  return (
    <div ref={railRef} className="dl-rail" style={{ marginLeft: inset, width }}>
      {clusters.map((cluster, index) => {
        if (cluster.x < 0 || cluster.x > width) return null
        const count = cluster.releases.length
        const packages = createSet(cluster.releases.map((release) => release.package)).size
        const when = spanLabel(cluster.from, cluster.to)
        return (
          <button
            key={`${cluster.from}-${cluster.releases[0].package}-${cluster.releases[0].version}`}
            type="button"
            className="dl-rail__mark"
            data-many={count > 1}
            style={{ left: cluster.x }}
            aria-expanded={open === index}
            aria-label={
              count === 1
                ? `${cluster.releases[0].package} ${cluster.releases[0].version}, published ${when}`
                : `${count} versions of ${packages} ${packages === 1 ? 'package' : 'packages'}, published ${when}`
            }
            onClick={() => onOpen(open === index ? null : index)}
            onPointerEnter={() => onPoint(index)}
            onPointerLeave={() => onPoint(null)}
            onFocus={() => onPoint(index)}
            onBlur={() => onPoint(null)}
          >
            {count > 1 ? <span>{count}</span> : null}
          </button>
        )
      })}

      {opened === undefined ? null : (
        <div
          className="dl-rail__card"
          role="dialog"
          aria-label="Versions published"
          style={opened.x > width / 2 ? { right: width - opened.x - 12 } : { left: opened.x - 12 }}
        >
          <p className="dl-rail__when">{spanLabel(opened.from, opened.to)}</p>
          <ReleaseList releases={[...opened.releases].reverse()} changelogs={changelogs} limit={MAX_LISTED} />
        </div>
      )}
    </div>
  )
}
