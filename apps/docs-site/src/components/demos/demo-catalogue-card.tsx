import type { DemoManifestEntry } from '@/lib/demo-manifest'
import { BOUNDARY_LABELS, CAPABILITY_LABELS, demoHref } from '@/lib/demo-manifest'
import { demoPreviewFor } from '@/lib/demo-preview'
import Link from 'next/link'
import { demoIconPath, getDemoTheme } from './demo-fallback-card'

/** How prominently a live demo's card presents it. */
export type DemoCardVariant = 'featured' | 'live'

/** Props for {@link DemoCatalogueCard}. */
export interface DemoCatalogueCardProps {
  /** The live demo the card presents. */
  entry: DemoManifestEntry
  /** `featured` spans the grid with the still beside the words; `live` is one card of the grid. */
  variant: DemoCardVariant
}

/** Props for {@link PlannedDemoCard}. */
export interface PlannedDemoCardProps {
  /** The demo in planning the card presents. */
  entry: DemoManifestEntry
  /** `true` when the visitor arrived through a link naming this demo, so the card shows them where it landed. */
  highlighted?: boolean
}

/** Most framework names a card lists before folding the rest into a count. */
const FRAMEWORK_LIMIT = 4

/**
 * One live demo in the catalogue: what it shows in a line, the frameworks it
 * is written in, and a photograph of it running.
 *
 * Nothing here runs: the still stands for the demo until the visitor opens
 * it, so a page of cards opens no sessions. The card is one link to the
 * demo's own page, and carries the demo's slug as its id so an old
 * `/demos/#<slug>` link still names an element while it forwards.
 * @param props - See {@link DemoCatalogueCardProps}.
 * @param props.entry - The demo the card presents
 * @param props.variant - How prominently to present it
 * @returns The card.
 */
export function DemoCatalogueCard({ entry, variant }: DemoCatalogueCardProps) {
  const theme = getDemoTheme(entry.slug)
  const featured = variant === 'featured'
  const body = (
    <>
      <CardMedia entry={entry} featured={featured} />
      <div className={`flex flex-1 flex-col gap-3 p-5 text-left ${featured ? 'sm:justify-center sm:p-8' : ''}`}>
        {featured ? (
          <p className="text-xs font-semibold uppercase tracking-wider text-primary-600 dark:text-primary-400">Featured</p>
        ) : null}
        <h3 className={`font-display font-semibold text-slate-900 dark:text-white ${featured ? 'text-2xl sm:text-3xl' : 'text-lg'}`}>
          {entry.title}
        </h3>
        <p className={`text-slate-600 dark:text-slate-400 ${featured ? 'text-base' : 'text-sm'}`}>{entry.summary}</p>
        <ul aria-label="Shows" className="flex flex-wrap gap-1.5 text-xs">
          {entry.shows.map((key) => (
            <li key={key} className={`rounded-full px-2.5 py-0.5 font-medium ${theme.pill}`}>
              {CAPABILITY_LABELS[key]}
            </li>
          ))}
        </ul>
        <p className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <FrameworkList frameworks={entry.frameworks} />
          <span aria-hidden>·</span>
          <span>{BOUNDARY_LABELS[entry.boundary]}</span>
        </p>
        {featured ? (
          <span className="text-sm font-semibold text-primary-600 group-hover:text-primary-500 dark:text-primary-400">Open the demo →</span>
        ) : null}
      </div>
    </>
  )
  const frame = `group flex overflow-hidden rounded-2xl border bg-white transition-shadow dark:bg-slate-900 ${
    featured ? 'flex-col sm:flex-row' : 'flex-col'
  }`
  return (
    <article id={entry.slug} className="scroll-mt-24">
      <Link
        href={demoHref(entry)}
        aria-label={`${entry.title} demo: ${entry.summary}`}
        className={`${frame} h-full border-slate-200 hover:shadow-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500 dark:border-slate-700`}
      >
        {body}
      </Link>
    </article>
  )
}

/**
 * One demo in planning: a quiet card with its glyph, what it will show, and
 * nothing to open.
 *
 * It has no running app to photograph, so it carries no picture band and
 * takes a fraction of a live card's height; the demos a visitor can play with
 * keep the weight of the page. It carries the demo's slug as its id, so an
 * old `/demos/#<slug>` link lands on it.
 * @param props - See {@link PlannedDemoCardProps}.
 * @param props.entry - The demo in planning
 * @param props.highlighted - Whether the visitor arrived through a link naming it
 * @returns The card.
 */
export function PlannedDemoCard({ entry, highlighted = false }: PlannedDemoCardProps) {
  const theme = getDemoTheme(entry.slug)
  return (
    <article
      id={entry.slug}
      className={`flex scroll-mt-24 gap-4 rounded-2xl border border-dashed border-slate-300 p-4 text-left dark:border-slate-700 ${
        highlighted ? 'ring-2 ring-primary-500' : ''
      }`}
    >
      <span aria-hidden className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${theme.chip}`}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="h-5 w-5">
          <path strokeLinecap="round" strokeLinejoin="round" d={demoIconPath(entry.slug)} />
        </svg>
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">{entry.title}</h3>
        <p className="text-sm text-slate-600 dark:text-slate-400">{entry.summary}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {entry.shows.map((key) => CAPABILITY_LABELS[key]).join(', ')} · {BOUNDARY_LABELS[entry.boundary]}
        </p>
      </div>
    </article>
  )
}

/** Props for {@link DemoCompactCard}. */
export interface DemoCompactCardProps {
  /** The live demo the card offers. */
  entry: DemoManifestEntry
}

/**
 * A live demo offered from another demo's page: a thumbnail of it running,
 * its title and its one line, as a single link to its page.
 *
 * It is the catalogue card cut down to what someone who has just finished one
 * demo needs to choose the next: no capability chips or framework list, which
 * they can read on arrival, and a thumbnail beside the words rather than a
 * band across the top, so a row of them reads as a short list rather than as
 * a second catalogue at the foot of the page.
 * @param props - See {@link DemoCompactCardProps}.
 * @param props.entry - The live demo the card offers
 * @returns The card.
 */
export function DemoCompactCard({ entry }: DemoCompactCardProps) {
  const theme = getDemoTheme(entry.slug)
  const preview = demoPreviewFor(entry.slug)
  return (
    <Link
      href={demoHref(entry)}
      className="group flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-3 transition-shadow hover:shadow-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500 dark:border-slate-700 dark:bg-slate-900"
    >
      <span
        aria-hidden
        className={`relative h-20 w-28 shrink-0 overflow-hidden rounded-xl ring-1 ring-black/5 dark:ring-white/10 bg-linear-to-br ${theme.surface}`}
      >
        {preview ? (
          <img
            src={preview.src}
            alt=""
            width={preview.width}
            height={preview.height}
            decoding="async"
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-105"
          />
        ) : null}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-display text-base font-semibold text-slate-900 group-hover:text-primary-600 dark:text-white dark:group-hover:text-primary-400">
          {entry.title}
        </span>
        <span className="line-clamp-2 text-sm text-slate-600 dark:text-slate-400">{entry.summary}</span>
      </span>
    </Link>
  )
}

/** Props for {@link CardMedia}. */
interface CardMediaProps {
  /** The demo pictured. */
  entry: DemoManifestEntry
  /** `true` gives the picture half the card's width beside the words instead of a band across its top. */
  featured: boolean
}

/**
 * The card's picture: the demo's committed still on its accent surface. Every
 * live demo has one, which the manifest's own spec holds it to.
 * @param props - See {@link CardMediaProps}.
 * @param props.entry - The demo pictured
 * @param props.featured - Whether the card is the featured one
 * @returns The picture band.
 */
function CardMedia({ entry, featured }: CardMediaProps) {
  const theme = getDemoTheme(entry.slug)
  const preview = demoPreviewFor(entry.slug)
  return (
    <div
      aria-hidden
      className={`relative shrink-0 overflow-hidden bg-linear-to-br ${theme.surface} ${featured ? 'aspect-4/3 sm:aspect-auto sm:w-1/2' : 'aspect-4/3'}`}
    >
      {preview ? (
        // why: a card is a picture of the demo, not its loading state, so the still is shown as captured rather than dimmed for a crossfade that never comes
        <img
          src={preview.src}
          alt=""
          width={preview.width}
          height={preview.height}
          decoding="async"
          loading={featured ? 'eager' : 'lazy'}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
        />
      ) : null}
    </div>
  )
}

/** Props for {@link FrameworkList}. */
interface FrameworkListProps {
  /** Every framework the demo is written in. */
  frameworks: readonly string[]
}

/**
 * The demo's frameworks, the first few by name and the rest as a count.
 * @param props - See {@link FrameworkListProps}.
 * @param props.frameworks - Every framework the demo is written in
 * @returns The list.
 */
function FrameworkList({ frameworks }: FrameworkListProps) {
  const named = frameworks.slice(0, FRAMEWORK_LIMIT).join(', ')
  const rest = frameworks.length - FRAMEWORK_LIMIT
  return (
    <span className="font-medium" title={frameworks.join(', ')}>
      {rest > 0 ? `${named} +${rest} more` : named}
    </span>
  )
}
