import type { ProductCtaDestination } from '@/lib/analytics-events'
import type { Product } from '@/lib/products'
import type { CSSProperties } from 'react'
import { TrackedLink } from '@/components/analytics/tracked-link'
import { PackageIcon } from '@/components/package/package-icon'
import { productHref } from '@/lib/products'

/** Props for {@link ProductCallout}. */
export interface ProductCalloutProps {
  /** The product it presents. */
  product: Product
  /** Extra classes for the card. */
  className?: string
  /** Placement, when the card is laid over the stage. */
  style?: CSSProperties
}

/**
 * What the product's own link leads to, for its campaign event: its page once
 * that is live, its documentation until then.
 * @param product - The product
 * @returns The destination kind
 */
function destination(product: Product): ProductCtaDestination {
  return product.page === 'live' ? 'get-started' : 'documentation'
}

/**
 * One product as a way in: its mark and name, its proposition, and the first
 * piece of evidence a reader can inspect. The whole card follows the product's
 * link; the evidence chip is a link of its own, raised above it. The card
 * rests on a faint wash of the product's colour, so it reads as something to
 * follow before a pointer finds it, and the wash deepens under the pointer
 * and while anything in it has focus.
 *
 * Its caller positions it; the stretched link needs a positioned card.
 * Its colours come from the cube palette's custom properties, so it belongs
 * inside the hero that declares them.
 * @param props - See {@link ProductCalloutProps}
 * @param props.product - The product it presents
 * @param props.className - Extra classes for the card
 * @param props.style - Placement, when the card is laid over the stage
 * @returns The card
 */
export function ProductCallout({ product, className = '', style }: ProductCalloutProps) {
  const [proof] = product.evidence
  const live = proof.kind === 'live-service' || proof.kind === 'demo'
  return (
    <div
      data-cube-product={product.id}
      className={`hero-callout rounded-xl transition-[opacity,background-color] duration-300 motion-reduce:transition-none ${className}`}
      style={{ ...style, '--callout-ink': `var(--cube-${product.id}-ink)` } as CSSProperties}
    >
      <div className="flex items-center gap-2.5">
        <span
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg"
          style={{
            color: `var(--cube-${product.id}-ink)`,
            backgroundColor: `color-mix(in srgb, var(--cube-${product.id}-ink) 14%, transparent)`,
          }}
        >
          <PackageIcon packageName={product.packageName} className="h-5 w-5" />
        </span>
        <TrackedLink
          href={productHref(product)}
          event={{ kind: 'product', product: product.id, destination: destination(product) }}
          className="font-display text-lg font-semibold text-slate-900 after:absolute after:inset-0 after:rounded-xl focus:outline-hidden focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:after:ring-2 focus-visible:after:ring-primary-500 dark:text-white"
        >
          {product.name}
        </TrackedLink>
      </div>
      <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{product.proposition}</p>
      <TrackedLink
        href={proof.href}
        event={{ kind: 'product', product: product.id, destination: proof.kind }}
        external={proof.href.startsWith('http')}
        className="relative z-10 mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/80 whitespace-nowrap px-2.5 py-0.5 text-xs font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500 dark:bg-slate-950/50 dark:text-slate-300 dark:hover:bg-slate-950/80 dark:hover:text-white"
      >
        {live && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
        {proof.label}
      </TrackedLink>
    </div>
  )
}
