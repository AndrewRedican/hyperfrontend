import type { GuideIndexEntry } from '@/lib/guides'
import type { Product } from '@/lib/products'
import type { CSSProperties } from 'react'
import type { GuideOffer } from './pitch-guides'
import { CubeGlyph } from '@/components/brand-cube/cube-glyph'
import { productHues } from '@/components/brand-cube/product-hues'
import { cubePaletteCss } from '@/lib/brand-cube/palette'
import { getGuideIndex } from '@/lib/guides'
import { FOCUSED_PAINS, PRODUCT_PITCHES } from '@/lib/product-pitch'
import { PRODUCTS } from '@/lib/products'
import Link from 'next/link'
import { guideOffer } from './pitch-guides'
import { PitchModel } from './pitch-model'

/**
 * The band's stylesheet: the cube's colours, the ink each row is drawn in,
 * and the strike through each pain, which draws itself as the row scrolls in
 * where the browser can tie an animation to scrolling and the reader has not
 * asked for less motion. Everywhere else the strike is simply there.
 * @returns CSS text
 */
function bandCss(): string {
  return [
    cubePaletteCss('.pitch-band', productHues()),
    '.pitch-ink{color:var(--pitch-ink)}',
    '.pitch-tint{background:color-mix(in srgb,var(--pitch-ink) 12%,transparent)}',
    '.pitch-strike{background:linear-gradient(var(--pitch-ink),var(--pitch-ink)) 0 60%/100% .075em no-repeat;-webkit-box-decoration-break:clone;box-decoration-break:clone}',
    '.pitch-offer{border-color:color-mix(in srgb,var(--pitch-ink) 22%,transparent)}',
    '.pitch-offer:hover,.pitch-offer:focus-visible{border-color:var(--pitch-ink)}',
    '@supports (animation-timeline:view()){@media (prefers-reduced-motion:no-preference){',
    '.pitch-strike{animation:pitch-strike linear both;animation-timeline:view();animation-range:entry 40% cover 45%}',
    '@keyframes pitch-strike{from{background-size:0 .075em}to{background-size:100% .075em}}',
    '}}',
  ].join('')
}

/**
 * The ink a row is drawn in, as the custom property its rules read.
 * @param colour - A CSS colour
 * @returns The row's style
 */
function inked(colour: string): CSSProperties {
  return { '--pitch-ink': colour } as CSSProperties
}

/**
 * The landing page's middle: for each product the pain it ends, struck out,
 * and the fix in its place; the product's shape in three parts; and the one
 * guide that takes a reader from one to the other, with how long it takes
 * and why it can be trusted. Then the smaller pains the focused libraries
 * end. The hero already links every product and its proof, so the band links
 * only where the hero does not: to the guides.
 * @returns The band
 */
export function PitchBand() {
  const guides = getGuideIndex()
  return (
    <section aria-labelledby="pitch-title" className="pitch-band">
      <style>{bandCss()}</style>
      <div className="mx-auto max-w-7xl px-6 sm:px-8 lg:px-12">
        <h2 id="pitch-title" className="sr-only">
          What each product ends
        </h2>
        <ol className="divide-y divide-slate-200/80 dark:divide-slate-800">
          {PRODUCTS.map((product) => (
            <PitchRow key={product.id} product={product} guides={guides} />
          ))}
        </ol>
        <FocusedPains guides={guides} />
      </div>
    </section>
  )
}

/** Props for {@link PitchRow}. */
interface PitchRowProps {
  /** The product the row pitches */
  product: Product
  /** The compiled guide corpus */
  guides: readonly GuideIndexEntry[]
}

/**
 * One product's row: its name beside its face of the cube, the pain struck
 * out, the fix, its model, and the guide that proves the fix.
 * @param props - See {@link PitchRowProps}
 * @param props.product - The product the row pitches
 * @param props.guides - The compiled guide corpus
 * @returns The row
 */
function PitchRow({ product, guides }: PitchRowProps) {
  const pitch = PRODUCT_PITCHES[product.id]
  const offer = guideOffer(pitch.guide, guides)
  return (
    <li
      data-cube-product={product.id}
      style={inked(`var(--cube-${product.id}-ink)`)}
      className="grid gap-10 py-14 first:pt-10 lg:grid-cols-12 lg:items-end lg:gap-12 lg:py-20 lg:first:pt-12"
    >
      <div className="lg:col-span-7">
        <p className="pitch-ink flex items-center gap-2.5 text-xs font-semibold tracking-[0.2em] uppercase">
          <CubeGlyph product={product.id} className="h-7 w-7" />
          {product.name}
        </p>
        <p className="mt-6 font-display text-2xl leading-snug text-balance text-slate-400 sm:text-3xl lg:text-4xl dark:text-slate-500">
          <span className="pitch-strike">{pitch.pain}</span>
        </p>
        <p className="mt-3 font-display text-4xl leading-[1.05] font-bold tracking-tight text-balance text-slate-900 sm:text-5xl lg:text-6xl dark:text-white">
          {pitch.fix}
        </p>
      </div>
      <div className="lg:col-span-5">
        <PitchModel model={pitch.model} flow={pitch.flow} />
        {offer ? <Offer offer={offer} /> : null}
      </div>
    </li>
  )
}

/** Props for {@link Offer}. */
interface OfferProps {
  /** The guide on offer */
  offer: GuideOffer
}

/**
 * The guide a row offers: how many minutes to the fix, in large figures,
 * beside what it does and why it can be trusted.
 * @param props - See {@link OfferProps}
 * @param props.offer - The guide on offer
 * @returns The link
 */
function Offer({ offer }: OfferProps) {
  return (
    <Link
      href={offer.href}
      className="pitch-offer group mt-8 flex items-center gap-5 rounded-2xl border bg-white/70 p-4 transition-colors focus:outline-hidden dark:bg-slate-900/50"
    >
      <span className="pitch-tint flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-xl">
        <span className="pitch-ink font-display text-2xl leading-none font-bold">{offer.minutes}</span>
        <span className="mt-1 text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">min</span>
      </span>
      <span className="min-w-0">
        <span className="block font-semibold text-slate-900 dark:text-white">
          {offer.title}
          <span aria-hidden="true" className="pitch-ink ml-1.5 inline-block transition-transform group-hover:translate-x-0.5">
            →
          </span>
        </span>
        <span className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <CheckGlyph className="h-3.5 w-3.5 text-emerald-500" />
          {offer.proof}
        </span>
      </span>
    </Link>
  )
}

/** Props for {@link FocusedPains}. */
interface FocusedPainsProps {
  /** The compiled guide corpus */
  guides: readonly GuideIndexEntry[]
}

/**
 * The smaller pains the focused libraries end, struck out in a list, each
 * with the minutes its guide takes. A pain whose guide is not built is left
 * out: without the guide there is nothing to offer for it.
 * @param props - See {@link FocusedPainsProps}
 * @param props.guides - The compiled guide corpus
 * @returns The list, or nothing when no guide is built
 */
function FocusedPains({ guides }: FocusedPainsProps) {
  const rows = FOCUSED_PAINS.flatMap(({ pain, guide }) => {
    const offer = guideOffer(guide, guides)
    return offer ? [{ pain, offer }] : []
  })
  if (rows.length === 0) return null
  return (
    <div
      style={inked('var(--color-primary-500)')}
      className="border-t border-slate-200/80 pt-14 pb-16 lg:pt-16 lg:pb-24 dark:border-slate-800"
    >
      <p className="text-xs font-semibold tracking-[0.2em] text-slate-500 uppercase dark:text-slate-400">Focused libraries</p>
      <ul className="mt-4 grid gap-x-12 sm:grid-cols-2">
        {rows.map(({ pain, offer }) => (
          <li key={offer.href}>
            <Link
              href={offer.href}
              className="group flex items-end justify-between gap-6 border-b border-dashed border-slate-300/80 py-5 dark:border-slate-700"
            >
              <span className="min-w-0">
                <span className="block font-display text-xl leading-snug text-slate-400 sm:text-2xl dark:text-slate-500">
                  <span className="pitch-strike">{pain}</span>
                </span>
                <span className="mt-1.5 block text-sm text-slate-600 group-hover:text-slate-900 dark:text-slate-300 dark:group-hover:text-white">
                  {offer.title}
                </span>
              </span>
              <span className="shrink-0 font-display text-lg font-bold whitespace-nowrap text-slate-900 dark:text-white">
                {offer.minutes} min
                <span aria-hidden="true" className="pitch-ink ml-1.5 inline-block transition-transform group-hover:translate-x-0.5">
                  →
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Props for {@link CheckGlyph}. */
interface CheckGlyphProps {
  /** Classes for the svg element */
  className?: string
}

/**
 * A tick, for the line that says why a guide can be trusted.
 * @param props - See {@link CheckGlyphProps}
 * @param props.className - Classes for the svg element
 * @returns The glyph
 */
function CheckGlyph({ className }: CheckGlyphProps) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
