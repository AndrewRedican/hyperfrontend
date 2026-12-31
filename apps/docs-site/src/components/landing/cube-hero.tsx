import type { ProductId } from '@/lib/products'
import { TrackedLink } from '@/components/analytics/tracked-link'
import { packageAccentHue } from '@/components/package/package-accents'
import { INTRO_ATTRIBUTE_NAME, INTRO_GATE_SCRIPT } from '@/lib/brand-cube/intro-gate'
import { NARROW_CROP, STAGE_BOX, STAGE_ID } from '@/lib/brand-cube/layout'
import { cubePaletteCss } from '@/lib/brand-cube/palette'
import { PRODUCTS, UMBRELLA } from '@/lib/products'
import { ADDRESSES } from '@/lib/repository'
import Link from 'next/link'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { CubeStage } from './cube-stage'
import { HeroLattice } from './hero-lattice'
import { ProductCallout } from './product-callout'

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
 * a narrow screen shows, the theme's depth effect, and the rule that hides the
 * resting drawing while a first visit's construction is about to play.
 * @returns CSS text
 */
function heroCss(): string {
  const hues = fromEntries(PRODUCTS.map((product) => [product.id, packageAccentHue(product.packageName)])) as Record<ProductId, number>
  const crop = NARROW_CROP
  return [
    cubePaletteCss('.cube-hero', hues),
    `.cube-canvas{width:${percent(STAGE_BOX.width, crop.width)};height:${percent(STAGE_BOX.height, crop.height)};left:${percent(-crop.x, crop.width)};top:${percent(-crop.y, crop.height)}}`,
    '@media (min-width:64rem){.cube-canvas{inset:0;width:100%;height:100%}}',
    `.cube-faces{filter:url(#${STAGE_ID}-shadow)}.dark .cube-faces{filter:url(#${STAGE_ID}-glow)}`,
    `html[${INTRO_ATTRIBUTE_NAME}=pending] .cube-canvas svg{visibility:hidden;animation:cube-reveal 0s ${REVEAL_FAILSAFE_S}s forwards}`,
    '@keyframes cube-reveal{to{visibility:visible}}',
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
        <div className="lg:order-2 lg:col-span-7">
          <CubeStage />
        </div>
        <div className="relative isolate lg:order-1 lg:col-span-5 lg:pb-10">
          <HeroLattice />
          <p className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary-500" />
            Open source · MIT · TypeScript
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
            <TrackedLink href={ADDRESSES.repository.base} event={{ kind: 'repo', location: 'hero' }} external className="btn-secondary">
              Source
            </TrackedLink>
          </div>
          <nav aria-label="Products" className="mt-10 grid gap-3 lg:hidden">
            {PRODUCTS.map((product) => (
              <ProductCallout
                key={product.id}
                product={product}
                className="relative rounded-xl border border-slate-200 p-4 dark:border-slate-800"
              />
            ))}
          </nav>
          <p className="mt-8 text-sm text-slate-500 dark:text-slate-400">
            <Link href={UMBRELLA.librariesRoute} className="font-medium text-primary-600 hover:text-primary-500 dark:text-primary-400">
              Browse libraries <span aria-hidden="true">→</span>
            </Link>
          </p>
        </div>
      </div>
    </section>
  )
}
