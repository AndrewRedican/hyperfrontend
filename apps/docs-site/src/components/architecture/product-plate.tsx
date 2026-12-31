import type { MapRow, ProductArchitecture } from '@/lib/architecture-page'
import type { Product } from '@/lib/products'
import type { FaceRole, Point2 } from './isometric'
import { H3 } from '@/components/heading-with-anchor'
import { productsForPackage } from '@/lib/products'
import { facePoints, PRODUCT_ROLE, toPoints } from './isometric'
import { PackageChip } from './package-chip'
import { Prose } from './prose'

/** Centre and size of the small cube each plate draws. */
const GLYPH = { origin: [60, 66] as Point2, half: 26, explode: 7 }

/** Props for {@link ProductPlate}. */
export interface ProductPlateProps {
  /** The product */
  product: Product
  /** Its subsection of the architecture document */
  architecture: ProductArchitecture
  /** Its row of the ecosystem map */
  row: MapRow
}

/** Props for {@link FaceGlyph}. */
export interface FaceGlyphProps {
  /** Whose face */
  product: Product
}

/**
 * The product as one face of the cube: the other two faces drawn as outlines
 * where they would stand, and the product's own face filled in its hue.
 *
 * @param props - The product
 * @param props.product - Whose face
 * @returns The drawing
 */
export function FaceGlyph({ product }: FaceGlyphProps) {
  const own = PRODUCT_ROLE[product.id]
  const others = (['top', 'left', 'right'] as FaceRole[]).filter((role) => role !== own)
  const gradient = `eco-plate-${product.id}`

  return (
    <svg viewBox="0 0 120 132" className="h-24 w-24 shrink-0 overflow-visible @xl:h-28 @xl:w-28" aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: `var(--cube-${product.id}-0)` }} />
          <stop offset="1" style={{ stopColor: `var(--cube-${product.id}-1)` }} />
        </linearGradient>
      </defs>
      {others.map((role) => (
        <polygon key={role} className="eco-ghost" points={toPoints(facePoints(role, GLYPH.half, GLYPH.origin, GLYPH.explode))} />
      ))}
      <polygon className="eco-own" points={toPoints(facePoints(own, GLYPH.half, GLYPH.origin, GLYPH.explode))} fill={`url(#${gradient})`} />
    </svg>
  )
}

/**
 * One product's place in the ecosystem: which face of the cube it is, how it
 * is built, and the packages it is made of, each a link to its overview.
 *
 * @param props - See {@link ProductPlateProps}
 * @param props.product - The product
 * @param props.architecture - Its subsection of the document
 * @param props.row - Its row of the ecosystem map
 * @returns The plate
 */
export function ProductPlate({ product, architecture, row }: ProductPlateProps) {
  return (
    <article
      className="eco-plate group relative rounded-2xl border border-slate-200 bg-white/70 p-5 transition-colors @xl:p-6 dark:border-slate-800 dark:bg-slate-900/50"
      style={{ ['--plate-ink' as string]: `var(--cube-${product.id}-ink)` }}
    >
      <div className="flex flex-col gap-5 @xl:flex-row @xl:gap-7">
        <FaceGlyph product={product} />
        <div className="min-w-0 flex-1">
          <H3 id={architecture.anchor} className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            {architecture.title}
          </H3>
          <Prose markdown={architecture.body} className="mt-2" />
          <ul className="mt-5 flex flex-wrap gap-2" aria-label={`Packages in ${product.name}`}>
            {row.packages.map((entry) => (
              <li key={entry.name}>
                <PackageChip
                  entry={entry}
                  anchorOf={entry.name === product.packageName ? product : undefined}
                  alsoIn={productsForPackage(entry.name).filter((other) => other.id !== product.id)}
                />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </article>
  )
}
