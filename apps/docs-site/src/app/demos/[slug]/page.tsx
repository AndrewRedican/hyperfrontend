import type { DemoManifestEntry } from '@/lib/demo-manifest'
import type { Product } from '@/lib/products'
import type { Metadata } from 'next'
import type { CSSProperties } from 'react'
import { TrackedLink } from '@/components/analytics/tracked-link'
import { Breadcrumb } from '@/components/breadcrumb'
import { DemoCompactCard } from '@/components/demos/demo-catalogue-card'
import { DemoExperience } from '@/components/demos/demo-experience'
import { getDemoTheme } from '@/components/demos/demo-fallback-card'
import { Footer } from '@/components/footer'
import { Header } from '@/components/header'
import { packageAccentHue } from '@/components/package/package-accents'
import { PackageIcon } from '@/components/package/package-icon'
import { moreLiveDemos } from '@/lib/demo-catalogue'
import { BOUNDARY_LABELS, CAPABILITY_LABELS, DEMO_MANIFEST, DEMOS_ROUTE, demoHref, liveDemos } from '@/lib/demo-manifest'
import { getPageMetadata } from '@/lib/metadata'
import { getProduct, productHref } from '@/lib/products'
import Link from 'next/link'
import { notFound } from 'next/navigation'

/** Route parameters for a demo page. */
interface DemoRouteParams {
  /** The demo's manifest slug. */
  slug: string
}

/** Props Next hands a demo page. */
interface DemoPageProps {
  /** The route parameters, resolved asynchronously. */
  params: Promise<DemoRouteParams>
}

/**
 * Every live demo gets a page; a demo in planning has nothing to run and stays a card in the catalogue.
 * @returns One parameter set per live demo.
 */
export function generateStaticParams(): DemoRouteParams[] {
  return liveDemos().map((entry) => ({ slug: entry.slug }))
}

/** Only the demos the build prerendered answer; any other segment is not found. */
export const dynamicParams = false

/**
 * The live demo a slug names.
 * @param slug - The route segment.
 * @returns The demo, or undefined when no live demo has the slug.
 */
function liveDemo(slug: string): DemoManifestEntry | undefined {
  return liveDemos().find((entry) => entry.slug === slug)
}

/**
 * A demo page's title, description and share card, written from its manifest entry.
 * @param props - See {@link DemoPageProps}.
 * @param props.params - The route parameters
 * @returns The page's metadata.
 */
export async function generateMetadata({ params }: DemoPageProps): Promise<Metadata> {
  const entry = liveDemo((await params).slug)
  if (!entry) return { title: 'Demo Not Found' }
  return getPageMetadata({
    title: `${entry.title} demo`,
    description: entry.summary,
    path: demoHref(entry),
    keywords: [...entry.frameworks, ...entry.shows.map((key) => CAPABILITY_LABELS[key]), 'micro-frontend demo'],
  })
}

/**
 * One live demo's page: the demo running, what it shows, how to play with it, its source, and the way on to the next one.
 * @param props - See {@link DemoPageProps}.
 * @param props.params - The route parameters
 * @returns The page markup.
 */
export default async function DemoPage({ params }: DemoPageProps) {
  const entry = liveDemo((await params).slug)
  if (!entry) notFound()
  const more = moreLiveDemos(DEMO_MANIFEST, entry.slug, MORE_DEMOS_LIMIT)
  const theme = getDemoTheme(entry.slug)

  return (
    <>
      <Header />
      <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <Breadcrumb />
        <DemoExperience entry={entry}>
          <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white sm:text-4xl">{entry.title}</h1>
          <p className="mt-3 text-lg text-slate-700 dark:text-slate-300">{entry.summary}</p>
          <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">{entry.description}</p>
          <ul aria-label="Shows" className="mt-5 flex flex-wrap gap-2 text-xs">
            {entry.shows.map((key) => (
              <li key={key} className={`rounded-full px-2.5 py-1 font-medium ${theme.pill}`}>
                {CAPABILITY_LABELS[key]}
              </li>
            ))}
            <li className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {entry.stack}
            </li>
            <li className="rounded-full bg-orange-100 px-2.5 py-1 font-medium text-orange-700 dark:bg-orange-900/40 dark:text-orange-300">
              boundary: {BOUNDARY_LABELS[entry.boundary]}
            </li>
          </ul>
          <div className="mt-7 grid gap-6 border-t border-slate-200 pt-6 dark:border-slate-800 sm:grid-cols-2">
            <section>
              <h2 className={LABEL_CLASSES}>Built with</h2>
              <BuiltWith product={getProduct('features')} />
            </section>
            {entry.sourceLinks && entry.sourceLinks.length > 0 ? (
              <section>
                <h2 className={LABEL_CLASSES}>Source</h2>
                <ul className="mt-3 flex flex-col gap-1.5 text-sm">
                  {entry.sourceLinks.map((link) => (
                    <li key={link.href}>
                      <a
                        href={link.href}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-primary-600 hover:text-primary-500 dark:text-primary-400"
                      >
                        {link.label} ↗
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        </DemoExperience>
        {more.length > 0 ? (
          <section aria-labelledby="more-demos" className="mt-16 border-t border-slate-200 pt-8 dark:border-slate-800">
            <div className="flex items-baseline justify-between gap-4">
              <h2 id="more-demos" className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                More demos
              </h2>
              <Link href={DEMOS_ROUTE} className="text-sm font-medium text-primary-600 hover:text-primary-500 dark:text-primary-400">
                All demos →
              </Link>
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {more.map((other) => (
                <DemoCompactCard key={other.slug} entry={other} />
              ))}
            </div>
          </section>
        ) : null}
      </main>
      <Footer />
    </>
  )
}

/** The most other demos a demo's page offers: one balanced pair, however long the catalogue grows. */
const MORE_DEMOS_LIMIT = 2

/** The small label over each group of onward links beside the demo. */
const LABEL_CLASSES = 'text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400'

/** Props for {@link BuiltWith}. */
interface BuiltWithProps {
  /** The product the demo is built with. */
  product: Product
}

/**
 * The product a demo is built with, as the way on from seeing it work to using
 * it: the product's package mark in that package's own hue, its name and its
 * one-sentence proposition, as one link.
 *
 * The link follows the product model's rule, the product's page once it is
 * live and its documentation until then, so it moves by itself when the page
 * ships. It reports the same campaign event as the product's other ways in.
 * @param props - See {@link BuiltWithProps}.
 * @param props.product - The product the demo is built with
 * @returns The link.
 */
function BuiltWith({ product }: BuiltWithProps) {
  return (
    <TrackedLink
      href={productHref(product)}
      event={{ kind: 'product', product: product.id, destination: product.page === 'live' ? 'get-started' : 'documentation' }}
      className="group mt-3 flex items-start gap-3 rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500"
    >
      {/* note: the hue is the package's own, published as degrees, and takes the lightness the package pages give it in each theme */}
      <span
        aria-hidden
        style={{ '--mark-hue': packageAccentHue(product.packageName) } as CSSProperties}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[hsl(var(--mark-hue)_62%_48%/0.12)] text-[hsl(var(--mark-hue)_62%_44%)] dark:bg-[hsl(var(--mark-hue)_72%_66%/0.14)] dark:text-[hsl(var(--mark-hue)_72%_66%)]"
      >
        <PackageIcon packageName={product.packageName} className="h-5 w-5" />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-display text-base font-semibold text-slate-900 group-hover:text-primary-600 dark:text-white dark:group-hover:text-primary-400">
          {product.name}
          <span aria-hidden className="ml-1.5 inline-block text-slate-400 transition-transform motion-safe:group-hover:translate-x-0.5">
            →
          </span>
        </span>
        <span className="text-sm text-slate-600 dark:text-slate-400">{product.proposition}</span>
      </span>
    </TrackedLink>
  )
}
