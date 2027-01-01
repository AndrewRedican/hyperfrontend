import { cubeGlyph } from '@/lib/brand-cube/glyph'
import { gradientVector } from '@/lib/brand-cube/palette'

/** The cube at rest, computed once. */
const GLYPH = cubeGlyph()

/** Props for {@link ProductsGlyph}. */
interface ProductsGlyphProps {
  /** Prefix for the gradient ids. */
  idPrefix: string
  /** Classes for the svg element, which size it. */
  className?: string
}

/**
 * The products' mark: the cube with every face in its product's colour.
 *
 * The landing page draws each product as one face of the cube, and its pitch
 * band marks each product with the cube lit on that face alone. Lit on all
 * three, the same cube says "the three products", which is what the disclosure
 * it sits in opens onto. When the disclosure opens, the faces part a little,
 * the way the hero's plates step out, and close again with it; the stylesheet
 * does that, from the button's `aria-expanded`.
 *
 * @param props - See {@link ProductsGlyphProps}
 * @param props.idPrefix - Prefix for the gradient ids
 * @param props.className - Classes for the svg element
 * @returns The glyph
 */
export function ProductsGlyph({ idPrefix, className }: ProductsGlyphProps) {
  const [x1, y1, x2, y2] = gradientVector('up-right')
  return (
    <svg viewBox={GLYPH.viewBox} className={`products-glyph overflow-visible ${className ?? ''}`} aria-hidden="true" focusable="false">
      {GLYPH.faces.map((face) => {
        const gradient = `${idPrefix}-${face.product}`
        return (
          <g key={face.id} className={`products-glyph__face products-glyph__face--${face.role}`}>
            <defs>
              <linearGradient id={gradient} x1={x1} y1={y1} x2={x2} y2={y2}>
                <stop offset="0" style={{ stopColor: `var(--cube-${face.product}-0)` }} />
                <stop offset="1" style={{ stopColor: `var(--cube-${face.product}-1)` }} />
              </linearGradient>
            </defs>
            <polygon
              points={face.points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}
              fill={`url(#${gradient})`}
              stroke="var(--cube-gap)"
              strokeWidth={22}
              strokeLinejoin="round"
            />
          </g>
        )
      })}
    </svg>
  )
}
