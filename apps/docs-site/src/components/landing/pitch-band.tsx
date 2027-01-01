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
 * The hues the band's upper edge is lit with, in the order the cube's faces
 * stand above it, left face to right: Forge, then Workspace on top, then
 * Features, each at its place across the width.
 */
const HORIZON: readonly (readonly [Product['id'], string])[] = [
  ['forge', '18%'],
  ['workspace', '50%'],
  ['features', '82%'],
]

/**
 * The band's stylesheet: the cube's colours, the light along its upper edge,
 * the ink each row is drawn in, the tint its guide sits on, and the strike
 * through each pain.
 *
 * The light is the seam a wide first screen ends on: the three hues of the
 * cube above, faint, glowing either side of the line where the band begins,
 * so the edge of what comes next reads as more page rather than the end of it.
 *
 * The strike is drawn on a transparent copy of the pain laid over it, so the
 * line runs in front of the words rather than behind them, and the copy wraps
 * exactly as the words do. The line is not quite opaque, so the letters it
 * crosses stay readable; as it is drawn the words themselves step back one
 * shade. Where the browser can tie an animation to scrolling and the reader
 * has not asked for less motion, both happen as the row scrolls in; everywhere
 * else the pain is simply struck, at the quieter shade.
 * @returns CSS text
 */
function bandCss(): string {
  const range = 'animation-timing-function:linear;animation-fill-mode:both;animation-timeline:view();animation-range:entry 40% cover 45%'
  return [
    cubePaletteCss('.pitch-band', productHues()),
    '.pitch-band{--pain-lit:var(--color-slate-600);--pain-struck:var(--color-slate-500);--tint-rest:7%;--tint-on:12%}',
    '.dark .pitch-band{--pain-lit:var(--color-slate-300);--pain-struck:var(--color-slate-400);--tint-rest:9%;--tint-on:15%}',
    '.pitch-band{--horizon:9%}.dark .pitch-band{--horizon:14%}',
    '.pitch-horizon{position:absolute;inset-inline:0;top:-4rem;height:8rem;pointer-events:none;background:',
    HORIZON.map(
      ([product, x]) =>
        `radial-gradient(28% 50% at ${x} 50%,color-mix(in srgb,var(--cube-${product}-ink) var(--horizon),transparent),transparent)`
    ).join(','),
    '}',
    '.pitch-horizon::before{content:"";position:absolute;inset-inline:6%;top:50%;height:1px;opacity:.35;background:linear-gradient(90deg,transparent,',
    HORIZON.map(([product]) => `var(--cube-${product}-ink)`).join(','),
    ',transparent)}',
    '.pitch-ink{color:var(--pitch-ink)}',
    '.pitch-tint{background:color-mix(in srgb,var(--pitch-ink) 12%,transparent)}',
    '.pitch-pain{position:relative;color:var(--pain-struck)}',
    '.pitch-pain-copy{position:absolute;inset:0;color:transparent;pointer-events:none;user-select:none}',
    '.pitch-strike{background:linear-gradient(var(--strike),var(--strike)) 0 58%/100% .07em no-repeat;-webkit-box-decoration-break:clone;box-decoration-break:clone;--strike:color-mix(in srgb,var(--pitch-ink) 80%,transparent)}',
    '.pitch-offer{background:color-mix(in srgb,var(--pitch-ink) var(--tint-rest),transparent)}',
    '.pitch-offer:hover,.pitch-offer:focus-visible{background:color-mix(in srgb,var(--pitch-ink) var(--tint-on),transparent)}',
    '.pitch-offer:focus-visible{box-shadow:0 0 0 2px var(--pitch-ink)}',
    '.pitch-rule{border-color:color-mix(in srgb,var(--pitch-ink) 30%,transparent)}',
    '@supports (animation-timeline:view()){@media (prefers-reduced-motion:no-preference){',
    `.pitch-strike{animation-name:pitch-strike;${range}}`,
    `.pitch-pain{animation-name:pitch-dim;${range}}`,
    '@keyframes pitch-strike{from{background-size:0 .07em}to{background-size:100% .07em}}',
    '@keyframes pitch-dim{from{color:var(--pain-lit)}to{color:var(--pain-struck)}}',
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
 * and what kind of guide it is. Then the smaller pains the focused libraries
 * end. The hero already links every product and its proof, so the band links
 * only where the hero does not: to the guides.
 * @returns The band
 */
export function PitchBand() {
  const guides = getGuideIndex()
  return (
    <section aria-labelledby="pitch-title" className="pitch-band relative">
      <style>{bandCss()}</style>
      <div aria-hidden="true" className="pitch-horizon" />
      <div className="relative mx-auto max-w-7xl px-6 sm:px-8 lg:px-12">
        <h2 id="pitch-title" className="sr-only">
          What each solution ends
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
        <StruckPain className="mt-6 font-display text-2xl leading-snug text-balance sm:text-3xl lg:text-4xl">{pitch.pain}</StruckPain>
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

/** Props for {@link StruckPain}. */
interface StruckPainProps {
  /** The pain, as words */
  children: string
  /** Type and spacing classes for the paragraph */
  className?: string
}

/**
 * A pain, struck out. The words are read once: the copy that carries the
 * line is hidden from assistive technology and cannot be selected.
 * @param props - See {@link StruckPainProps}
 * @param props.children - The pain
 * @param props.className - Type and spacing classes
 * @returns The paragraph
 */
function StruckPain({ children, className = '' }: StruckPainProps) {
  return (
    <span className={`pitch-pain block ${className}`}>
      {children}
      <span aria-hidden="true" className="pitch-pain-copy">
        <span className="pitch-strike">{children}</span>
      </span>
    </span>
  )
}

/** Props for {@link Offer}. */
interface OfferProps {
  /** The guide on offer */
  offer: GuideOffer
}

/**
 * The guide a row offers, on a wash of the product's colour: how many minutes
 * to the fix, in large figures, beside what kind of guide it is and the job
 * it does.
 * @param props - See {@link OfferProps}
 * @param props.offer - The guide on offer
 * @returns The link
 */
function Offer({ offer }: OfferProps) {
  return (
    <Link
      href={offer.href}
      className="pitch-offer group mt-8 flex items-center gap-5 rounded-2xl px-5 py-4 transition-colors focus:outline-hidden"
    >
      <span className="pitch-rule flex min-w-14 shrink-0 flex-col items-center border-r pr-5 whitespace-nowrap">
        <span className="pitch-ink font-display text-3xl leading-none font-bold tabular-nums">{offer.minutes}</span>
        <span className="mt-1 text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">min</span>
      </span>
      <span className="min-w-0">
        <span className="block text-[11px] font-semibold tracking-[0.14em] text-slate-500 uppercase dark:text-slate-400">{offer.kind}</span>
        <span className="mt-1 block font-semibold text-balance text-slate-900 decoration-1 underline-offset-4 group-hover:underline dark:text-white">
          {offer.title}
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
      <ul className="mt-6 grid gap-3 sm:grid-cols-2">
        {rows.map(({ pain, offer }) => (
          <li key={offer.href} className="flex">
            <Link
              href={offer.href}
              className="pitch-offer group flex w-full items-end justify-between gap-6 rounded-2xl px-5 py-4 transition-colors focus:outline-hidden"
            >
              <span className="min-w-0">
                <StruckPain className="text-base leading-snug">{pain}</StruckPain>
                <span className="mt-1 block font-display text-lg leading-snug font-semibold text-slate-900 decoration-1 underline-offset-4 group-hover:underline sm:text-xl dark:text-white">
                  {offer.title}
                </span>
              </span>
              <span className="shrink-0 pb-0.5 text-sm font-semibold whitespace-nowrap text-slate-500 tabular-nums dark:text-slate-400">
                {offer.minutes} min
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
