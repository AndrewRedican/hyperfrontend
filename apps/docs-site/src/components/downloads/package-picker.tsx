'use client'

import { useAnchoredPlacement } from '@/hooks/use-anchored-placement'
import { formatCompact, shortName } from '@/lib/download-analytics/format'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { seriesClass } from './time-chart-marks'

/** One package a reader may choose. */
export interface PickerPackage {
  /** The package's full name */
  readonly name: string
  /** Its downloads in the most recent thirty days, which the list is ordered by */
  readonly recent: number
}

/** Props for {@link PackagePicker}. */
export interface PackagePickerProps {
  /** Every package, in the order listed */
  packages: readonly PickerPackage[]
  /** The chosen packages, in the order chosen; empty stands for all of them summed */
  chosen: readonly string[]
  /** The colour slot each chosen package holds, or null past the palette */
  slots: ReadonlyMap<string, number | null>
  /** Called with the packages to show */
  onChange: (chosen: readonly string[]) => void
}

/**
 * What the control says is chosen.
 *
 * @param chosen - The chosen packages
 * @returns The words
 */
function summary(chosen: readonly string[]): string {
  if (chosen.length === 0) return 'All packages'
  return chosen.length === 1 ? shortName(chosen[0]) : `${chosen.length} packages`
}

/**
 * The page's one package control: which packages every figure and chart below is about.
 *
 * Nothing chosen is the whole ecosystem summed, which is where the page
 * starts. Choosing one package scopes the page to it; choosing several sets
 * them side by side, each in a colour it keeps for as long as it stays chosen.
 * The list filters as the reader types, and one press chooses or clears all of
 * it.
 * @param props - See {@link PackagePickerProps}.
 * @param props.packages - Every package
 * @param props.chosen - The chosen packages
 * @param props.slots - The colour slot each chosen package holds
 * @param props.onChange - Called with the packages to show
 * @returns The control and its panel.
 * @example
 * ```tsx
 * <PackagePicker packages={packages} chosen={view.packages} slots={slots} onChange={(packages) => change({ packages })} />
 * ```
 */
export function PackagePicker({ packages, chosen, slots, onChange }: PackagePickerProps) {
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const panelId = useId()
  const placement = useAnchoredPlacement(open, containerRef, panelRef, { align: 'start' })

  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      setOpen(false)
      containerRef.current?.querySelector<HTMLElement>('.dl-picker__trigger')?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const needle = filter.trim().toLowerCase()
  const listed = useMemo(() => packages.filter((entry) => entry.name.toLowerCase().includes(needle)), [packages, needle])
  const toggle = (name: string): void => onChange(chosen.includes(name) ? chosen.filter((other) => other !== name) : [...chosen, name])
  const single = chosen.length === 1 ? (slots.get(chosen[0]) ?? null) : null

  return (
    <div ref={containerRef} className="dl-picker">
      <button
        type="button"
        className="dl-picker__trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((was) => !was)}
      >
        {chosen.length === 1 ? <span className={`dl-swatch ${seriesClass(single)}`} aria-hidden="true" /> : null}
        <span className="dl-picker__value">{summary(chosen)}</span>
        <svg className="dl-picker__caret" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="m4 6 4 4 4-4" />
        </svg>
      </button>

      <div
        ref={panelRef}
        id={panelId}
        role="dialog"
        aria-label="Choose packages"
        hidden={!open}
        className="dl-picker__panel"
        style={placement.style}
      >
        <label className="size-filter dl-picker__filter">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true">
            <circle cx="7" cy="7" r="4.25" />
            <path strokeLinecap="round" d="m10.5 10.5 3 3" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            value={filter}
            placeholder="Find a package"
            aria-label="Find a package"
            onChange={(event) => setFilter(event.target.value)}
          />
        </label>
        <div className="dl-picker__bulk">
          <button type="button" onClick={() => onChange(packages.map((entry) => entry.name))} disabled={chosen.length === packages.length}>
            Select all
          </button>
          <button type="button" onClick={() => onChange([])} disabled={chosen.length === 0}>
            Clear
          </button>
          <span>{chosen.length === 0 ? 'Showing all, summed' : `${chosen.length} of ${packages.length} chosen`}</span>
        </div>
        <ul className="dl-picker__list">
          {listed.map((entry) => {
            const on = chosen.includes(entry.name)
            return (
              <li key={entry.name}>
                <label className="dl-picker__option">
                  <input type="checkbox" checked={on} onChange={() => toggle(entry.name)} />
                  <span className={`dl-swatch ${on ? seriesClass(slots.get(entry.name) ?? null) : 'dl-swatch--off'}`} aria-hidden="true" />
                  <span className="dl-picker__name">{shortName(entry.name)}</span>
                  <span className="dl-picker__figure">{formatCompact(entry.recent)}</span>
                </label>
              </li>
            )
          })}
          {listed.length === 0 ? <li className="dl-picker__none">No package matches.</li> : null}
        </ul>
        <p className="dl-picker__foot">Figures are downloads in the last 30 days.</p>
      </div>
    </div>
  )
}
