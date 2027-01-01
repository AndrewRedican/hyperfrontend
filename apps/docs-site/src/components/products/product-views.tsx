import type { ProductView, ViewStep } from '@/lib/product-views'
import type { Product } from '@/lib/products'
import type { CSSProperties } from 'react'
import { TrackedLink } from '@/components/analytics/tracked-link'
import { CubeGlyph } from '@/components/brand-cube/cube-glyph'
import { productHues } from '@/components/brand-cube/product-hues'
import { cubePaletteCss } from '@/lib/brand-cube/palette'
import { productViews } from '@/lib/product-views'
import Link from 'next/link'

/** Props for {@link ProductViews}. */
export interface ProductViewsProps {
  /** The product whose views are offered */
  product: Product
  /** The view the page is */
  current: ProductView
  /** What the product is in a few words, drawn after its name, for a page whose hero lets the switcher be its eyebrow */
  descriptor?: string
  /** Extra classes for the navigation, for its caller's spacing */
  className?: string
}

/**
 * The switcher's stylesheet: the cube's colours for the glyph, and the
 * product's ink for its name and the current view's outline.
 * @returns CSS text
 */
function viewsCss(): string {
  return [
    cubePaletteCss('.product-views', productHues()),
    '.product-views__ink{color:var(--views-ink)}',
    '.product-views__current{box-shadow:0 0 0 1px color-mix(in srgb,var(--views-ink) 50%,transparent),0 1px 2px rgb(15 23 42/.06)}',
  ].join('')
}

/** Props for {@link Strata}. */
interface StrataProps {
  /** How many of the three layers are filled */
  depth: ViewStep['depth']
  /** Whether it marks the current view, drawn in the product's ink */
  current: boolean
}

/**
 * Three layers, filled from the top to the view's depth: the first view
 * skims the surface, the last goes all the way down.
 * @param props - See {@link StrataProps}
 * @param props.depth - How many layers are filled
 * @param props.current - Whether it marks the current view
 * @returns The mark
 */
function Strata({ depth, current }: StrataProps) {
  return (
    <svg viewBox="0 0 12 12" className={`h-3 w-3 shrink-0 ${current ? 'product-views__ink' : ''}`} aria-hidden="true">
      {[0, 1, 2].map((layer) => (
        <rect key={layer} x="0" y={1 + layer * 4} width="12" height="2" rx="1" fill="currentColor" opacity={layer < depth ? 1 : 0.25} />
      ))}
    </svg>
  )
}

/**
 * A product's three views as one switcher, shallowest first: why to use it,
 * its package overview, and its architecture. Every one of the three pages
 * draws it in the same place, at the top, so a reader always knows which
 * depth they are at and where the next one is.
 *
 * On the product page, following a step is the product page sending a reader
 * on to the documentation, which is measured; on the documentation's own
 * pages the steps are plain links.
 * @param props - See {@link ProductViewsProps}
 * @param props.product - The product whose views are offered
 * @param props.current - The view the page is
 * @param props.descriptor - What the product is in a few words
 * @param props.className - Extra classes for the navigation
 * @returns The switcher
 */
export function ProductViews({ product, current, descriptor, className = '' }: ProductViewsProps) {
  const style = { '--views-ink': `var(--cube-${product.id}-ink)` } as CSSProperties
  return (
    <nav
      aria-label={`${product.name} views`}
      style={style}
      className={`product-views not-prose flex flex-wrap items-center gap-x-5 gap-y-3 ${className}`}
    >
      <style>{viewsCss()}</style>
      <span className="flex items-center gap-2 font-mono text-xs font-semibold tracking-[0.18em] text-slate-500 uppercase dark:text-slate-400">
        <CubeGlyph product={product.id} idPrefix="views" className="h-6 w-6 shrink-0" />
        <span className="product-views__ink">{product.name}</span>
        {descriptor ? (
          <>
            <span aria-hidden="true">·</span>
            <span>{descriptor}</span>
          </>
        ) : null}
      </span>
      <ol className="flex flex-wrap items-center gap-0.5 rounded-full border border-slate-200 bg-white/70 p-0.5 backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/60">
        {productViews(product, current).map((step) => (
          <li key={step.view}>
            <Step step={step} product={product} current={current} />
          </li>
        ))}
      </ol>
    </nav>
  )
}

/** Props for {@link Step}. */
interface StepProps {
  /** The view the step leads to */
  step: ViewStep
  /** The product */
  product: Product
  /** The view the page is */
  current: ProductView
}

/** Classes every step shares. */
const STEP_CLASSES = 'flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium whitespace-nowrap transition-colors'

/** Classes of a step the reader can follow. */
const OTHER_CLASSES = `${STEP_CLASSES} text-slate-500 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-white`

/**
 * One step: the page's own view, marked and not a link, or a link to another.
 * @param props - See {@link StepProps}
 * @param props.step - The view the step leads to
 * @param props.product - The product
 * @param props.current - The view the page is
 * @returns The step
 */
function Step({ step, product, current }: StepProps) {
  if (step.view === current) {
    return (
      <span
        aria-current="page"
        className={`${STEP_CLASSES} product-views__current bg-white text-slate-900 dark:bg-slate-800 dark:text-white`}
      >
        <Strata depth={step.depth} current />
        {step.label}
      </span>
    )
  }
  const content = (
    <>
      <Strata depth={step.depth} current={false} />
      {step.label}
    </>
  )
  if (current === 'why') {
    return (
      <TrackedLink
        href={step.href}
        event={{ kind: 'product', product: product.id, destination: 'documentation' }}
        className={OTHER_CLASSES}
      >
        {content}
      </TrackedLink>
    )
  }
  return (
    <Link href={step.href} className={OTHER_CLASSES}>
      {content}
    </Link>
  )
}
