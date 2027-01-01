import type { NavIconKind } from '../lib/navigation'
import Link from 'next/link'
import { NavItemIcon } from './nav-item-icon'

/** One entry of the documentation tree, as the sidebar and the drawer render it. */
export interface NavTreeEntry {
  /** Label, already shortened by the shared label helper */
  title: string
  /** A word carried after the label in a quieter weight */
  qualifier?: string
  /** The entry's own page, when it has one */
  href?: string
  /** What kind of icon the entry shows, or none */
  iconKind?: NavIconKind | null
  /** The package whose mark a package or product entry is drawn with */
  markPackage?: string
}

/** Where a row is drawn: the desktop column, or the drawer a finger operates. */
export type NavTreeSurface = 'sidebar' | 'drawer'

/** Treatment of the current page's row, on either surface. */
const ACTIVE =
  'border-l-[3px] border-primary-600 bg-primary-100/80 font-medium text-primary-700 dark:border-primary-400 dark:bg-primary-900/50 dark:text-primary-200'

/** A quiet fill under the pointer, for whichever part of a row it is over. */
const HOVER = 'hover:bg-slate-100 dark:hover:bg-slate-800'

/** Focus ring drawn inside the target, so two targets on one row never overlap rings. */
const FOCUS = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500'

/** Props for {@link NavTreeLabel}. */
interface NavTreeLabelProps {
  /** The entry to label */
  entry: NavTreeEntry
  /** Whether the row is the current page, whose ink the qualifier then shares */
  active: boolean
}

/** Vertical padding of a row: a finger needs 40px of height, a pointer does not. */
const ROW_PADDING: Record<NavTreeSurface, string> = { sidebar: 'py-2', drawer: 'py-2.5' }

/**
 * The label of a row: its icon, its name, and its qualifier.
 * @param props - See {@link NavTreeLabelProps}.
 * @param props.entry - The entry to label.
 * @param props.active - Whether the row is the current page.
 * @returns The label's contents.
 */
function NavTreeLabel({ entry, active }: NavTreeLabelProps) {
  return (
    <>
      {entry.iconKind && <NavItemIcon kind={entry.iconKind} packageName={entry.markPackage} />}
      <span className="min-w-0">
        {entry.title}
        {/* why: the qualifier is quieter by weight and a neutral ink that still reads at 4.5:1; on the current page's tint it keeps that row's ink, which a neutral would fall short of */}
        {entry.qualifier && <span className={`font-normal ${active ? '' : 'text-slate-500 dark:text-slate-400'}`}> {entry.qualifier}</span>}
      </span>
    </>
  )
}

/** Props for {@link NavTreeLeaf}. */
export interface NavTreeLeafProps {
  /** The entry, which has a page and no children */
  entry: NavTreeEntry
  /** Whether the entry is the current page */
  active: boolean
  /** Whether the label reads in the heavier weight of a top-level entry */
  strong?: boolean
  /** The surface the row is drawn on, which sets its height */
  surface?: NavTreeSurface
  /** Called as the reader follows the link, for a drawer that closes behind them */
  onNavigate?: () => void
}

/**
 * A row with one action: open its page.
 * @param props - See {@link NavTreeLeafProps}.
 * @param props.entry - The entry, which has a page and no children.
 * @param props.active - Whether the entry is the current page.
 * @param props.strong - Whether the label reads in a top-level entry's weight.
 * @param props.surface - The surface the row is drawn on.
 * @param props.onNavigate - Called as the reader follows the link.
 * @returns The row's link.
 */
export function NavTreeLeaf({ entry, active, strong = false, surface = 'sidebar', onNavigate }: NavTreeLeafProps) {
  return (
    <Link
      href={entry.href ?? '#'}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-2 rounded-lg px-3 text-sm transition-colors ${ROW_PADDING[surface]} ${FOCUS} ${
        active
          ? ACTIVE
          : `${strong ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'} ${HOVER}`
      }`}
    >
      <NavTreeLabel entry={entry} active={active} />
    </Link>
  )
}

/** Props for {@link NavTreeBranch}. */
export interface NavTreeBranchProps {
  /** The entry, which has children and may have a page of its own */
  entry: NavTreeEntry
  /** Depth in the tree, zero at the top */
  depth: number
  /** Whether the entry's own page is the current page */
  active: boolean
  /** Whether its children are shown */
  expanded: boolean
  /** Whether the current page sits somewhere beneath it */
  onTrail: boolean
  /** Shows or hides the children */
  onToggle: () => void
  /** Id of the list of children the toggle controls */
  controls: string
  /** The surface the row is drawn on, which sets the toggle's reach */
  surface: NavTreeSurface
  /** Called as the reader follows the link, for a drawer that closes behind them */
  onNavigate?: () => void
}

/**
 * A row with children.
 *
 * Without a page of its own, the whole row is one button that shows and hides
 * the children. With one, the row holds two targets: the label opens the
 * page, and the chevron at its end shows and hides the children. The chevron
 * then stands in a region of its own, set apart before any pointer arrives,
 * and each target lights alone under the pointer, so a reader sees two things
 * to press rather than discovering the second by accident.
 * @param props - See {@link NavTreeBranchProps}.
 * @param props.entry - The entry, which has children.
 * @param props.depth - Depth in the tree, zero at the top.
 * @param props.active - Whether the entry's own page is the current page.
 * @param props.expanded - Whether its children are shown.
 * @param props.onTrail - Whether the current page sits beneath it.
 * @param props.onToggle - Shows or hides the children.
 * @param props.controls - Id of the list the toggle controls.
 * @param props.surface - The surface the row is drawn on.
 * @param props.onNavigate - Called as the reader follows the link.
 * @returns The row.
 */
export function NavTreeBranch({ entry, depth, active, expanded, onTrail, onToggle, controls, surface, onNavigate }: NavTreeBranchProps) {
  const tone = active
    ? ACTIVE
    : expanded || onTrail
      ? 'font-semibold text-primary-600 dark:text-primary-400'
      : depth === 0
        ? 'font-semibold text-slate-900 dark:text-white'
        : 'text-slate-600 dark:text-slate-400'
  const chevron = (
    <ChevronIcon className={`h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-90' : ''}`} />
  )

  if (!entry.href) {
    return (
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={controls}
        className={`flex w-full items-center gap-2 rounded-lg px-3 text-left text-sm transition-colors ${ROW_PADDING[surface]} ${tone} ${HOVER} ${FOCUS}`}
      >
        <NavTreeLabel entry={entry} active={active} />
        <span className="ml-auto pl-1">{chevron}</span>
      </button>
    )
  }

  const name = entry.qualifier ? `${entry.title} ${entry.qualifier}` : entry.title
  // why: a finger needs a wider target than a pointer, so the drawer's toggle reaches further and its disc is drawn larger
  const reach = surface === 'drawer' ? 'w-11' : 'w-9'
  const disc = surface === 'drawer' ? 'h-7 w-7' : 'h-6 w-6'

  return (
    <div className={`flex items-stretch rounded-lg text-sm transition-colors ${tone}`}>
      <Link
        href={entry.href}
        onClick={onNavigate}
        aria-current={active ? 'page' : undefined}
        className={`flex min-w-0 flex-1 items-center gap-2 rounded-l-lg px-3 transition-colors ${ROW_PADDING[surface]} ${active ? '' : HOVER} ${FOCUS}`}
      >
        <NavTreeLabel entry={entry} active={active} />
      </Link>
      {/* why: the disc is tinted from the row's own ink, so it reads quiet on a resting row, blue on an open one and deeper on the current page, with no outline to draw a box inside the row */}
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={controls}
        aria-label={`${expanded ? 'Collapse' : 'Expand'} ${name}`}
        className={`group/toggle grid shrink-0 place-items-center rounded-r-lg focus-visible:outline-hidden ${reach}`}
      >
        <span
          className={`grid place-items-center rounded-full bg-current/8 transition-colors group-hover/toggle:bg-current/16 group-focus-visible/toggle:ring-2 group-focus-visible/toggle:ring-primary-500 motion-reduce:transition-none ${disc}`}
        >
          {chevron}
        </span>
      </button>
    </div>
  )
}

/** Props for {@link ChevronIcon}. */
interface ChevronIconProps {
  /** Classes for the svg */
  className?: string
}

/**
 * The chevron a branch turns as it opens.
 * @param props - See {@link ChevronIconProps}.
 * @param props.className - Classes for the svg.
 * @returns The icon.
 */
function ChevronIcon({ className }: ChevronIconProps) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  )
}
