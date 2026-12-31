import type { DemoManifestEntry } from '@/lib/demo-manifest'
import type { Metadata } from 'next'
import { Breadcrumb } from '@/components/breadcrumb'
import { DemoExperience } from '@/components/demos/demo-experience'
import { getDemoTheme } from '@/components/demos/demo-fallback-card'
import { Footer } from '@/components/footer'
import { Header } from '@/components/header'
import { liveNeighbours } from '@/lib/demo-catalogue'
import { BOUNDARY_LABELS, CAPABILITY_LABELS, DEMO_MANIFEST, DEMOS_ROUTE, demoHref, liveDemos } from '@/lib/demo-manifest'
import { getPageMetadata } from '@/lib/metadata'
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
  const { previous, next } = liveNeighbours(DEMO_MANIFEST, entry.slug)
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
          {entry.sourceLinks && entry.sourceLinks.length > 0 ? (
            <div className="mt-6">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Source</h2>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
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
            </div>
          ) : null}
        </DemoExperience>
        <nav
          aria-label="More demos"
          className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-6 text-sm dark:border-slate-800"
        >
          {previous ? <NeighbourLink entry={previous} direction="previous" /> : <span />}
          <Link href={DEMOS_ROUTE} className="font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">
            All demos
          </Link>
          {next ? <NeighbourLink entry={next} direction="next" /> : <span />}
        </nav>
      </main>
      <Footer />
    </>
  )
}

/** Props for {@link NeighbourLink}. */
interface NeighbourLinkProps {
  /** The neighbouring live demo. */
  entry: DemoManifestEntry
  /** Which side of the current demo it sits on. */
  direction: 'previous' | 'next'
}

/**
 * A link to the live demo either side of this one.
 * @param props - See {@link NeighbourLinkProps}.
 * @param props.entry - The neighbouring demo
 * @param props.direction - Which side it sits on
 * @returns The link.
 */
function NeighbourLink({ entry, direction }: NeighbourLinkProps) {
  return (
    <Link
      href={demoHref(entry)}
      rel={direction === 'next' ? 'next' : 'prev'}
      className={`group flex flex-col ${direction === 'next' ? 'items-end text-right' : 'items-start'}`}
    >
      <span className="text-xs text-slate-500 dark:text-slate-400">{direction === 'next' ? 'Next demo →' : '← Previous demo'}</span>
      <span className="font-semibold text-slate-900 group-hover:text-primary-600 dark:text-white dark:group-hover:text-primary-400">
        {entry.title}
      </span>
    </Link>
  )
}
