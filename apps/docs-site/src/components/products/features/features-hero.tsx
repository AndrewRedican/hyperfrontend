import type { DemoManifestEntry } from '@/lib/demo-manifest'
import type { Product } from '@/lib/products'
import { TrackedLink } from '@/components/analytics/tracked-link'
import { ProductViews } from '@/components/products/product-views'
import { SolutionInstall } from '@/components/products/solution-install'
import { demoHref } from '@/lib/demo-manifest'
import Link from 'next/link'

/**
 * The featured demo photographed whole: all eight koi and the roster naming
 * the framework each is rendered by, at 16:9 so it needs no crop. The demo's
 * catalogue still is a square crop that shows two fish, too little to carry
 * the claim at this size.
 */
const FEATURED_STILL = { src: '/media/koi-pond/hero-still.webp', width: 1280, height: 720 } as const

/** Where a reader starts building with Features. */
export const FEATURES_QUICK_START = '/docs/quick-start'

/** Props for {@link FeaturesHero}. */
export interface FeaturesHeroProps {
  /** The product the page introduces */
  product: Product
  /** The demo the page leads with as proof */
  featured: DemoManifestEntry
}

/**
 * The Features page's opening: the product's views switcher, with this page
 * as the first of them, then the benefit in one sentence and the mechanism
 * in two, the ways to start, and beside them the strongest proof there is,
 * the featured demo, seated in a host window the way a feature is seated in
 * a host page, with the frameworks its separately deployed apps are written
 * in.
 *
 * The picture is the demo's committed still, so the page opens no session;
 * the live demo is one link away. Everything a reader needs is in the resting
 * state: nothing animates in.
 * @param props - See {@link FeaturesHeroProps}.
 * @param props.product - The product the page introduces
 * @param props.featured - The demo the page leads with
 * @returns The hero section.
 */
export function FeaturesHero({ product, featured }: FeaturesHeroProps) {
  return (
    <section aria-labelledby="features-title" className="relative overflow-x-clip">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 pt-10 pb-16 sm:px-6 lg:grid-cols-12 lg:items-center lg:gap-10 lg:px-8 lg:pt-16 lg:pb-24">
        <div className="lg:col-span-6">
          <ProductViews product={product} current="why" />
          <h1
            id="features-title"
            className="mt-6 font-display text-4xl font-bold tracking-tight text-balance text-slate-900 sm:text-5xl lg:text-[3.5rem] lg:leading-[1.05] dark:text-white"
          >
            {product.proposition}
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-pretty text-slate-600 dark:text-slate-300">{product.summary}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <TrackedLink
              href={FEATURES_QUICK_START}
              event={{ kind: 'product', product: product.id, destination: 'get-started' }}
              className="btn-primary"
            >
              Quick start
            </TrackedLink>
            <TrackedLink
              href={demoHref(featured)}
              event={{ kind: 'product', product: product.id, destination: 'demo' }}
              className="btn-secondary"
            >
              See it running
            </TrackedLink>
          </div>
          <SolutionInstall product={product} className="mt-7" />
        </div>

        <figure className="relative lg:col-span-6">
          <div aria-hidden="true" className="fx-glow pointer-events-none absolute -inset-10" />
          <div className="fx-frame relative overflow-hidden rounded-2xl border shadow-xl shadow-slate-900/5 dark:shadow-black/30">
            <div className="fx-chrome flex items-center gap-3 px-4 py-2.5">
              <span aria-hidden="true" className="flex gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
              </span>
              <span className="truncate rounded-full bg-white/80 px-3 py-0.5 font-mono text-[11px] text-slate-500 dark:bg-slate-900/70 dark:text-slate-400">
                one host page
              </span>
            </div>
            <div className="p-4 sm:p-6">
              <Link
                href={demoHref(featured)}
                className="fx-seat group relative block overflow-hidden rounded-xl"
                aria-label={`${featured.title}: open the live demo`}
              >
                <img
                  src={FEATURED_STILL.src}
                  alt=""
                  width={FEATURED_STILL.width}
                  height={FEATURED_STILL.height}
                  decoding="async"
                  fetchPriority="high"
                  className="aspect-video w-full object-cover transition-transform duration-700 motion-safe:group-hover:scale-[1.02]"
                />
                <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-slate-950/70 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Live demo · {featured.title}
                </span>
              </Link>
            </div>
          </div>
          <figcaption className="mt-4 px-1 text-sm text-slate-600 dark:text-slate-400">
            {featured.summary} {featured.frameworks.join(', ')}.{' '}
            <Link
              href={demoHref(featured)}
              className="fx-ink rounded-sm font-medium whitespace-nowrap underline decoration-current/30 underline-offset-4 hover:decoration-current focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:outline-hidden"
            >
              Open the live demo
            </Link>
          </figcaption>
        </figure>
      </div>
    </section>
  )
}
