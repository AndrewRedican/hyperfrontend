import type { ProductId } from '@/lib/products'
import { cubeGlyph } from '@/lib/brand-cube/glyph'
import { gradientVector, roleDirection } from '@/lib/brand-cube/palette'

/** The cube at rest, computed once: every glyph draws the same three plates. */
const GLYPH = cubeGlyph()

/** Props for {@link CubeGlyph}. */
interface CubeGlyphProps {
  /** The product whose face is lit */
  product: ProductId
  /** Classes for the svg element, which size it */
  className?: string
  /** Prefix of the gradient's id, so two glyphs of one product on a page do not share one */
  idPrefix?: string
}

/**
 * The hero's cube, small, with one product's face in its colour and the other
 * two left plain, so a pane says which face it opened without a legend.
 * Its colours come from the cube palette's custom properties, so it belongs
 * inside an element that declares them.
 * @param props - See {@link CubeGlyphProps}
 * @param props.product - The product whose face is lit
 * @param props.className - Classes for the svg element
 * @param props.idPrefix - Prefix of the gradient's id
 * @returns The glyph
 */
export function CubeGlyph({ product, className, idPrefix = 'pitch' }: CubeGlyphProps) {
  const gradient = `${idPrefix}-face-${product}`
  return (
    <svg viewBox={GLYPH.viewBox} className={className} aria-hidden="true">
      {GLYPH.faces.map((face) => {
        const lit = face.product === product
        const [x1, y1, x2, y2] = gradientVector(roleDirection(face.role))
        return (
          <g key={face.id}>
            {lit ? (
              <defs>
                <linearGradient id={gradient} x1={x1} y1={y1} x2={x2} y2={y2}>
                  <stop offset="0" stopColor={`var(--cube-${product}-0)`} />
                  <stop offset="1" stopColor={`var(--cube-${product}-1)`} />
                </linearGradient>
              </defs>
            ) : null}
            <polygon
              points={face.points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}
              fill={lit ? `url(#${gradient})` : undefined}
              className={lit ? undefined : 'fill-slate-200 dark:fill-slate-700'}
              stroke="var(--cube-gap)"
              strokeWidth={6}
              strokeLinejoin="round"
            />
          </g>
        )
      })}
    </svg>
  )
}
