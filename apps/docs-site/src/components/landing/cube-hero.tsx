import type { ReactNode } from 'react'
import { TrackedLink } from '@/components/analytics/tracked-link'
import { productHues } from '@/components/brand-cube/product-hues'
import { DownloadsCount } from '@/components/downloads-count'
import { INTRO_ATTRIBUTE_NAME, INTRO_GATE_SCRIPT } from '@/lib/brand-cube/intro-gate'
import { NARROW_CROP, STAGE_BOX, STAGE_ID } from '@/lib/brand-cube/layout'
import { cubePaletteCss } from '@/lib/brand-cube/palette'
import { PRODUCTS, UMBRELLA } from '@/lib/products'
import { ADDRESSES, filePage } from '@/lib/repository'
import Link from 'next/link'
import { CubeStage } from './cube-stage'
import { HeroLattice } from './hero-lattice'
import { ProductCallout } from './product-callout'

/** The Open Source Initiative's definition: what "open source" promises, from the body that keeps the term. */
const OPEN_SOURCE_DEFINITION = 'https://opensource.org/osd'

/** TypeScript's own documentation. */
const TYPESCRIPT_DOCS = 'https://www.typescriptlang.org/docs/'

/**
 * A quiet link in the hero's small print: recognisable at rest by a soft
 * underline that firms on hover. Padding its margin takes back gives a finger
 * a target taller than the small type.
 */
const QUIET_LINK =
  '-my-3 py-3 underline decoration-slate-300 decoration-1 underline-offset-4 transition-colors hover:text-slate-900 hover:decoration-current focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:outline-hidden dark:decoration-slate-600 dark:hover:text-white'

/** How long the resting drawing may stay hidden if the construction never starts, in seconds. */
const REVEAL_FAILSAFE_S = 3

/**
 * Percentage of a length.
 * @param part - The part
 * @param whole - The whole
 * @returns CSS percentage
 */
function percent(part: number, whole: number): string {
  return `${((part / whole) * 100).toFixed(3)}%`
}

/**
 * The hero's stylesheet: the cube's colours for both themes, the canvas crop
 * a narrow screen shows, the theme's depth effect, the rule that hides the
 * resting drawing while a first visit's construction is about to play, and
 * the wash each product's callout rests on.
 * @returns CSS text
 */
function heroCss(): string {
  const crop = NARROW_CROP
  return [
    cubePaletteCss('.cube-hero', productHues()),
    `.cube-canvas{width:${percent(STAGE_BOX.width, crop.width)};height:${percent(STAGE_BOX.height, crop.height)};left:${percent(-crop.x, crop.width)};top:${percent(-crop.y, crop.height)}}`,
    '@media (min-width:64rem){.cube-canvas{inset:0;width:100%;height:100%}}',
    `.cube-faces{filter:url(#${STAGE_ID}-shadow)}.dark .cube-faces{filter:url(#${STAGE_ID}-glow)}`,
    `html[${INTRO_ATTRIBUTE_NAME}=pending] .cube-canvas svg{visibility:hidden;animation:cube-reveal 0s ${REVEAL_FAILSAFE_S}s forwards}`,
    '@keyframes cube-reveal{to{visibility:visible}}',
    '.cube-hero{--callout-rest:6%;--callout-on:12%}.dark .cube-hero{--callout-rest:8%;--callout-on:15%}',
    '.hero-callout{background:color-mix(in srgb,var(--callout-ink) var(--callout-rest),transparent)}',
    '.hero-callout:hover,.hero-callout:focus-within{background:color-mix(in srgb,var(--callout-ink) var(--callout-on),transparent)}',
  ].join('')
}

/**
 * The landing page's hero: the umbrella proposition beside the cube whose three
 * faces are the three products. On a wide screen each face is called out with
 * its product; on a narrow one the products are listed beneath the copy.
 * @returns The hero section
 */
export function CubeHero() {
  return (
    <section className="cube-hero relative overflow-hidden" aria-labelledby="hero-title">
      <script dangerouslySetInnerHTML={{ __html: INTRO_GATE_SCRIPT }} />
      <style>{heroCss()}</style>
      <div className="mx-auto grid max-w-7xl px-4 pt-2 pb-12 sm:px-6 lg:min-h-[calc(100svh-4rem)] lg:grid-cols-12 lg:items-center lg:gap-2 lg:px-8 lg:py-8">
        <div className="relative isolate order-2 lg:order-1 lg:col-span-5 lg:pb-10">
          <HeroLattice />
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
            <span aria-hidden="true" className="mr-0.5 h-1.5 w-1.5 rounded-full bg-primary-500" />
            <Outbound href={OPEN_SOURCE_DEFINITION}>Open source</Outbound>
            <span aria-hidden="true">·</span>
            <Outbound href={filePage('LICENSE.md')}>MIT</Outbound>
            <span aria-hidden="true">·</span>
            <Outbound href={TYPESCRIPT_DOCS}>TypeScript</Outbound>
          </p>
          <h1
            id="hero-title"
            className="mt-4 font-display text-4xl font-bold tracking-tight text-balance text-slate-900 sm:text-5xl lg:text-6xl dark:text-white"
          >
            {UMBRELLA.proposition}
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-pretty text-slate-600 dark:text-slate-300">{UMBRELLA.tagline}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <TrackedLink href="/docs" event={{ kind: 'docs-cta', cta: 'hero-get-started' }} className="btn-primary">
              Get started
            </TrackedLink>
            <TrackedLink
              href={ADDRESSES.repository.base}
              event={{ kind: 'repo', location: 'hero' }}
              external
              className="btn-secondary inline-flex items-center gap-2"
            >
              <CodeGlyph />
              Source
            </TrackedLink>
          </div>
          <nav aria-label="Solutions" className="mt-10 grid gap-3 lg:hidden">
            {PRODUCTS.map((product) => (
              <ProductCallout key={product.id} product={product} className="relative p-4" />
            ))}
          </nav>
          <p className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <Link
              href={UMBRELLA.librariesRoute}
              className="-my-3 py-3 font-medium text-primary-600 underline decoration-primary-600/30 decoration-1 underline-offset-4 transition-colors hover:text-primary-500 hover:decoration-current focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:outline-hidden dark:text-primary-400 dark:decoration-primary-400/40"
            >
              Libraries
            </Link>
            <DownloadsCount className={`text-slate-600 dark:text-slate-300 ${QUIET_LINK}`} />
          </p>
        </div>
        {/* why: the copy comes first in the document, so the headline and its links are read and reached before the solutions beside it, while a narrow screen still draws the cube above the copy */}
        <div className="order-1 lg:order-2 lg:col-span-7">
          <CubeStage />
        </div>
      </div>
    </section>
  )
}

/** Props for {@link Outbound}. */
interface OutboundProps {
  /** Where the link leads, off the site */
  href: string
  /** The words it is written as */
  children: ReactNode
}

/**
 * One fact in the hero's small print, linked to where it is explained: the
 * definition, the licence, the language.
 * @param props - See {@link OutboundProps}
 * @param props.href - Where the link leads
 * @param props.children - The words it is written as
 * @returns The link
 */
function Outbound({ href, children }: OutboundProps) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={QUIET_LINK}>
      {children}
    </a>
  )
}

/**
 * Angle brackets around a slash, drawn beside the link to the source.
 * @returns The glyph
 */
function CodeGlyph() {
  return (
    <svg
      className="-ml-0.5 h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 4.5 1.5 8 5 11.5" />
      <path d="M11 4.5 14.5 8 11 11.5" />
      <path d="M9.25 3 6.75 13" />
    </svg>
  )
}
