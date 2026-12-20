import type { SizeVersion } from '@/lib/size/report'
import type { CSSProperties } from 'react'
import { formatChange, formatDay, formatSize, headlineText } from '@/lib/size/format'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** The analyser's format from which a report's headline spans its entry points. */
const RANGE_FORMAT = 2

/** Props for {@link SizeVersions}. */
export interface SizeVersionsProps {
  /** Every measured version, newest first */
  versions: readonly SizeVersion[]
  /** The version on the page */
  selected: string
  /** Called with a version to bring onto the page */
  onSelect: (version: string) => void
  /** Whether the package has several entry points that hold code, so a figure of the root alone needs saying so */
  ranged: boolean
}

/**
 * Every measured version, each a row that brings it onto the page.
 *
 * The tarball's size is drawn as a bar on one scale, with its change from the
 * version before, so a release that grew stands out without a figure being
 * read. The bundle figure is written beside it as each version's report
 * states it.
 * @param props - See {@link SizeVersionsProps}.
 * @param props.versions - Every measured version, newest first
 * @param props.selected - The version on the page
 * @param props.onSelect - Called with a version to bring onto the page
 * @param props.ranged - Whether the package has several entry points that hold code
 * @returns The list.
 */
export function SizeVersions({ versions, selected, onSelect, ranged }: SizeVersionsProps) {
  const largest = versions.reduce((most, version) => max(most, version.packed ?? 0), 0)

  return (
    <div className="size-versions">
      {/* why: the columns are named once above the rows for the eye; each row names its own figures to assistive technology */}
      <div className="size-versions__head" aria-hidden="true">
        <span>Version</span>
        <span>Published</span>
        <span>Bundle, min</span>
        <span>Packed</span>
      </div>
      <ol className="size-versions__list">
        {versions.map((version, index) => {
          const packed = version.packed ?? 0
          const change = formatChange(packed, versions[index + 1]?.packed ?? null, formatSize)
          const current = version.version === selected
          return (
            <li key={version.version}>
              <button
                type="button"
                className="size-versions__row"
                aria-current={current ? 'true' : undefined}
                onClick={() => onSelect(version.version)}
              >
                <span className="size-versions__version">{version.version}</span>
                <span className="size-versions__day">{formatDay(version.publishedAt) ?? ''}</span>
                <span className="size-versions__bundle">
                  <span className="size-versions__label">bundle </span>
                  {version.headline === null || version.headline.kind === 'packed' ? '–' : headlineText(version.headline)}
                  {/* why: a report of format 1 states the root entry point alone, where a later one states the smallest and the largest */}
                  {ranged && version.headline?.kind === 'min' && version.format < RANGE_FORMAT ? (
                    <span className="size-versions__scope">root</span>
                  ) : null}
                </span>
                <span className="size-versions__packed">
                  <span className="size-versions__bar" aria-hidden="true">
                    <span style={{ '--size-value': largest === 0 ? 0 : packed / largest } as CSSProperties} />
                  </span>
                  <span className="size-versions__figure">
                    <span className="size-versions__label">packed </span>
                    {formatSize(packed)}
                  </span>
                  <span className="size-versions__change">{change ?? ''}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
