import type { ProductCtaDestination } from '@/lib/analytics-events'
import type { MapPackage } from '@/lib/architecture-page'
import type { Product } from '@/lib/products'
import { TrackedLink } from '@/components/analytics/tracked-link'
import { PackageChip } from '@/components/architecture/package-chip'
import { DemoCompactCard } from '@/components/demos/demo-catalogue-card'
import { H2 } from '@/components/heading-with-anchor'
import { canonicalHref } from '@/lib/canonical-href'
import { LIBRARIES } from '@/lib/content'
import { DEMOS_ROUTE, liveDemos } from '@/lib/demo-manifest'
import { libraryRoute } from '@/lib/library-routes'
import { directoryPage } from '@/lib/repository'
import { ExternalMark, NEUTRAL_LINK, UNDERLINED_LINK } from '../solution-links'
import { FEATURES_QUICK_START } from './features-hero'

/** Classes of the small capitals that label a part of the section. */
const EYEBROW = 'font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400'

/**
 * The libraries a product is built from, beside its anchor, each with its documentation route from the docs manifest.
 * @param product - The product
 * @returns Each associated library the docs manifest lists, anchor left out
 */
function librariesOf(product: Product): MapPackage[] {
  return product.packages.slice(1).flatMap((name) => {
    const library = LIBRARIES.find((entry) => entry.packageName === name)
    return library ? [{ name, href: libraryRoute(library.slug, library.category) }] : []
  })
}

/** One way on from the page. */
interface Path {
  /** What the reader opens */
  label: string
  /** What they will find, in a sentence */
  body: string
  /** Where it is */
  href: string
  /** The campaign event's destination kind */
  destination: ProductCtaDestination
}

/**
 * The ways on, in the order a reader usually takes them: start, then the
 * product's views in depth order (package overview, then architecture), then
 * the source.
 * @param product - The product whose paths they are
 * @returns The paths
 */
function pathsOf(product: Product): readonly Path[] {
  return [
    {
      label: 'Quick start',
      body: 'A host and a feature talking in a few minutes.',
      href: FEATURES_QUICK_START,
      destination: 'get-started',
    },
    {
      label: 'Guides',
      body: 'Embed a shipped feature, seal the channel, detect a silent one.',
      href: `/docs/guides/?package=${encodeURIComponent(product.packageName)}`,
      destination: 'documentation',
    },
    {
      label: 'Package overview',
      body: 'What the package gives you, entry by entry, and the full API reference.',
      href: product.docsRoute,
      destination: 'documentation',
    },
    {
      label: 'Architecture',
      body: 'A session followed from mount to close, for a deeper evaluation.',
      href: product.architectureRoute,
      destination: 'documentation',
    },
    { label: 'Source', body: 'The package, its CLI and its dev server.', href: directoryPage('libs/features'), destination: 'repository' },
  ]
}

/** Props for {@link FeaturesOnward}. */
export interface FeaturesOnwardProps {
  /** The product the page introduces */
  product: Product
  /** The demos section heading's id */
  demosHeadingId: string
  /** The start section heading's id */
  startHeadingId: string
}

/**
 * Where the page leads: every live demo, the demos' source as the claim's
 * proof, the four ways to start, and the libraries Features is built from,
 * each of which stands alone.
 * @param props - See {@link FeaturesOnwardProps}.
 * @param props.product - The product the page introduces
 * @param props.demosHeadingId - The demos section heading's id
 * @param props.startHeadingId - The start section heading's id
 * @returns The two closing sections.
 */
export function FeaturesOnward({ product, demosHeadingId, startHeadingId }: FeaturesOnwardProps) {
  const source = product.evidence.find((evidence) => evidence.kind === 'repository')
  return (
    <>
      <section aria-labelledby={demosHeadingId} className="mt-24">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <H2 id={demosHeadingId} className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
              Try it in your browser
            </H2>
            <p className="mt-3 max-w-2xl text-slate-600 dark:text-slate-400">
              Each demo is a host and feature apps deployed on their own, embedded into this site across origins.
            </p>
          </div>
          <p className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium">
            <TrackedLink
              href={DEMOS_ROUTE}
              event={{ kind: 'product', product: product.id, destination: 'demo' }}
              className={`fx-ink ${UNDERLINED_LINK}`}
            >
              All demos
            </TrackedLink>
            {source ? (
              <TrackedLink
                href={source.href}
                event={{ kind: 'product', product: product.id, destination: 'repository' }}
                external
                className={`fx-ink ${UNDERLINED_LINK}`}
              >
                {source.label}
                <ExternalMark />
                <span className="sr-only"> (opens in a new tab)</span>
              </TrackedLink>
            ) : null}
          </p>
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {liveDemos().map((entry) => (
            <DemoCompactCard key={entry.slug} entry={entry} />
          ))}
        </div>
      </section>

      <section aria-labelledby={startHeadingId} className="mt-24">
        <H2 id={startHeadingId} className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
          Start building
        </H2>
        <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {pathsOf(product).map((path) => (
            <li key={path.label}>
              <TrackedLink
                href={path.href}
                event={{ kind: 'product', product: product.id, destination: path.destination }}
                external={path.href.startsWith('http')}
                className="fx-card group flex h-full flex-col rounded-2xl border p-5 transition-colors"
              >
                <span className="font-display font-semibold text-slate-900 dark:text-white">
                  {path.label}
                  {path.href.startsWith('http') ? (
                    <>
                      <ExternalMark className="ml-1.5 inline-block h-[0.7em] w-[0.7em] align-[0.05em] text-slate-400" />
                      <span className="sr-only"> (opens in a new tab)</span>
                    </>
                  ) : null}
                </span>
                <span className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{path.body}</span>
              </TrackedLink>
            </li>
          ))}
        </ul>
        <div className="mt-8 flex flex-col gap-3 rounded-2xl border border-dashed border-slate-300 p-5 sm:flex-row sm:items-center sm:gap-5 dark:border-slate-700">
          <p className={`${EYEBROW} shrink-0`}>Built from</p>
          <ul className="flex flex-wrap gap-2" aria-label="Libraries Features is built from">
            {librariesOf(product).map((entry) => (
              <li key={entry.name}>
                <PackageChip entry={entry} />
              </li>
            ))}
          </ul>
          <p className="text-sm text-slate-500 sm:ml-auto dark:text-slate-400">
            Each one works on its own.{' '}
            <a href={canonicalHref('/architecture')} className={NEUTRAL_LINK}>
              How the solutions fit together
            </a>
          </p>
        </div>
      </section>
    </>
  )
}
