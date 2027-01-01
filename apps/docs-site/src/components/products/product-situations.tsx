import type { Situation } from '@/lib/product-pitch'
import type { Product } from '@/lib/products'
import type { CSSProperties } from 'react'
import type { PublishedSituation } from './situations-model'
import { productHues } from '@/components/brand-cube/product-hues'
import { cubePaletteCss } from '@/lib/brand-cube/palette'
import { canonicalHref } from '@/lib/canonical-href'
import { selectSituations } from './situations-model'

/** Props for {@link ProductSituations}. */
export interface ProductSituationsProps {
  /** The product whose situations they are, whose hue the cards are drawn in */
  product: Product
  /** Every situation of the product's pitch */
  situations: readonly Situation[]
  /** Ids of the situations to show before the reader asks for more, in order */
  leading: readonly string[]
  /** Id of the heading that names the section */
  headingId: string
}

/**
 * The section's stylesheet: the cube palette for the product's ink, and the
 * cards' ground, border and lit border in both themes.
 * @returns CSS text
 */
function situationsCss(): string {
  return [
    cubePaletteCss('.product-situations', productHues()),
    '.product-situations__ink{color:var(--situations-ink)}',
    '.product-situations__card:hover,.product-situations__card:focus-visible{border-color:color-mix(in srgb,var(--situations-ink) 40%,transparent)}',
  ].join('')
}

/**
 * Real situations a product ends, each told as the pain in the reader's own
 * words and then the way out, linked to the documentation that backs it. The
 * chosen few lead; the rest open on request, so the section stays short for a
 * reader who has already recognised their own. A situation the documentation
 * does not back is never shown.
 * @param props - See {@link ProductSituationsProps}.
 * @param props.product - The product whose situations they are
 * @param props.situations - Every situation of the pitch
 * @param props.leading - Ids of the situations to show first
 * @param props.headingId - Id of the heading that names the section
 * @returns The section body.
 */
export function ProductSituations({ product, situations, leading, headingId }: ProductSituationsProps) {
  const selection = selectSituations(situations, leading)
  const style = { '--situations-ink': `var(--cube-${product.id}-ink)` } as CSSProperties
  return (
    <div className="product-situations" style={style}>
      <style>{situationsCss()}</style>
      <SituationList situations={selection.leading} label={headingId} className="mt-10" />
      {selection.rest.length > 0 ? (
        <details className="group mt-4">
          <summary className="product-situations__ink inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md px-1 text-sm font-medium hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500 [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">{`${selection.rest.length} more situations`}</span>
            <span className="hidden group-open:inline">Fewer situations</span>
            <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-180">
              ▾
            </span>
          </summary>
          <SituationList situations={selection.rest} label={headingId} className="mt-4" />
        </details>
      ) : null}
    </div>
  )
}

/** Props for {@link SituationList}. */
interface SituationListProps {
  /** The situations to list */
  situations: readonly PublishedSituation[]
  /** Id of the heading that names the list */
  label: string
  /** Extra classes, for the list's spacing */
  className: string
}

/**
 * A grid of situations, each one link to the documentation behind it.
 * @param props - See {@link SituationListProps}.
 * @param props.situations - The situations to list
 * @param props.label - Id of the heading that names the list
 * @param props.className - Extra classes
 * @returns The list.
 */
function SituationList({ situations, label, className }: SituationListProps) {
  return (
    <ul aria-labelledby={label} className={`grid gap-3 sm:grid-cols-2 lg:grid-cols-3 ${className}`}>
      {situations.map((situation) => (
        <li key={situation.id}>
          <a
            href={canonicalHref(situation.backedBy)}
            className="product-situations__card flex h-full flex-col rounded-2xl border border-slate-200 bg-white/70 p-5 transition-colors focus-visible:outline-hidden dark:border-slate-800 dark:bg-slate-900/50"
          >
            <span className="text-[15px] leading-relaxed text-slate-500 dark:text-slate-400">{situation.pain}</span>
            <span className="mt-3 flex gap-2 text-[15px] leading-relaxed font-medium text-slate-900 dark:text-white">
              <span aria-hidden="true" className="product-situations__ink mt-[0.3em] h-[1.1em] w-[3px] shrink-0 rounded-full bg-current" />
              <span>{situation.resolution}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  )
}
