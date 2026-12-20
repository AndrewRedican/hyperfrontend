import type { Category } from '@/lib/size/contents'
import type { Composition } from '@/lib/size/entries'
import type { CSSProperties, ReactNode } from 'react'
import { vendoredShare } from '@/lib/size/entries'

/** One coloured part of a {@link ShareBar}. */
export interface BarPart {
  /** What kind of bytes it is, which picks its colour */
  category: Category
  /** Its share of the bar, from 0 to 1 */
  share: number
}

/** Props for {@link ShareBar}. */
export interface ShareBarProps {
  /** How much of the track the bar fills, from 0 to 1 */
  value: number
  /** The bar's parts, in the order drawn; parts of no share are left out */
  parts: readonly BarPart[]
}

/**
 * A bar on a shared scale, split into parts by what kind of bytes they are.
 *
 * Decorative: the figure it draws is always written beside it, so it is hidden from assistive technology.
 * @param props - See {@link ShareBarProps}.
 * @param props.value - How much of the track the bar fills
 * @param props.parts - The bar's parts
 * @returns The bar inside its track.
 */
export function ShareBar({ value, parts }: ShareBarProps) {
  return (
    <span className="size-bar" aria-hidden="true">
      <span className="size-bar__fill" style={{ '--size-value': value } as CSSProperties}>
        {parts
          .filter((part) => part.share > 0)
          .map((part) => (
            <span key={part.category} className="size-bar__part" data-category={part.category} style={{ flexGrow: part.share }} />
          ))}
      </span>
    </span>
  )
}

/**
 * A bundle's make-up as the two parts a bar draws: the package's own code, then vendored copies.
 *
 * @param composition - A bundle's make-up
 * @returns The parts
 */
export function partsOf(composition: Composition): BarPart[] {
  const vendored = vendoredShare(composition)
  return [
    { category: 'own', share: 1 - vendored },
    { category: 'vendored', share: vendored },
  ]
}

/** Props for {@link Swatch}. */
export interface SwatchProps {
  /** What kind of bytes the swatch stands for */
  category: Category
}

/**
 * The colour of a category, as a small square beside its name.
 * @param props - See {@link SwatchProps}.
 * @param props.category - What kind of bytes the swatch stands for
 * @returns The swatch.
 */
export function Swatch({ category }: SwatchProps) {
  return <span className="size-swatch" data-category={category} aria-hidden="true" />
}

/** Props shared by the icons. */
interface IconProps {
  /** Classes on the drawing */
  className?: string
}

/**
 * A chevron that points right and turns down when its row is open.
 * @param props - See {@link IconProps}.
 * @param props.className - Classes on the drawing
 * @returns The icon.
 */
export function Chevron({ className = '' }: IconProps) {
  return (
    <svg
      className={`size-chevron ${className}`}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="m6 4 4 4-4 4" />
    </svg>
  )
}

/**
 * An arrow for a link that leaves the page.
 * @param props - See {@link IconProps}.
 * @param props.className - Classes on the drawing
 * @returns The icon.
 */
export function ArrowIcon({ className = '' }: IconProps) {
  return (
    <svg className={`size-arrow ${className}`} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 11 11 5M6 5h5v5" />
    </svg>
  )
}

/** Props for {@link Section}. */
export interface SectionProps {
  /** The heading, already drawn */
  heading: ReactNode
  /** What sits at the end of the heading's row: a count, a control */
  aside?: ReactNode
  /** The section's contents */
  children: ReactNode
}

/**
 * One section of the explorer: a heading row, then the contents.
 * @param props - See {@link SectionProps}.
 * @param props.heading - The heading
 * @param props.aside - What sits at the end of the heading's row
 * @param props.children - The section's contents
 * @returns The section.
 */
export function Section({ heading, aside, children }: SectionProps) {
  return (
    <section className="size-section">
      <div className="size-section__head">
        {heading}
        {aside === undefined ? null : <div className="size-section__aside">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

/** Props for {@link ListFilter}. */
export interface ListFilterProps {
  /** What the filter holds */
  value: string
  /** Called with what the reader typed */
  onChange: (value: string) => void
  /** The filter's name, which is also its placeholder */
  label: string
}

/**
 * The text filter of a long list.
 * @param props - See {@link ListFilterProps}.
 * @param props.value - What the filter holds
 * @param props.onChange - Called with what the reader typed
 * @param props.label - The filter's name
 * @returns The field.
 */
export function ListFilter({ value, onChange, label }: ListFilterProps) {
  return (
    <label className="size-filter">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true">
        <circle cx="7" cy="7" r="4.25" />
        <path strokeLinecap="round" d="m10.5 10.5 3 3" />
      </svg>
      <input type="search" value={value} placeholder={label} aria-label={label} onChange={(event) => onChange(event.target.value)} />
    </label>
  )
}

/** Props for {@link FoldToggle}. */
export interface FoldToggleProps {
  /** How many rows the fold holds back */
  hidden: number
  /** Whether every row is shown at the reader's asking */
  open: boolean
  /** How many rows there are in all */
  total: number
  /** What the rows are, in the plural: `exports` */
  noun: string
  /** Called to show every row, or to fold the list back */
  onToggle: (open: boolean) => void
}

/**
 * The control under a folded list: shows the rest, then folds it back.
 * @param props - See {@link FoldToggleProps}.
 * @param props.hidden - How many rows the fold holds back
 * @param props.open - Whether every row is shown
 * @param props.total - How many rows there are in all
 * @param props.noun - What the rows are
 * @param props.onToggle - Called to show every row, or to fold the list back
 * @returns The control, or nothing for a list with nothing folded.
 */
export function FoldToggle({ hidden, open, total, noun, onToggle }: FoldToggleProps) {
  if (hidden === 0 && !open) return null
  return (
    <button type="button" className="size-fold size-fold--more" aria-expanded={open} onClick={() => onToggle(!open)}>
      <Chevron />
      {open ? 'Show fewer' : `Show all ${total} ${noun}`}
    </button>
  )
}
