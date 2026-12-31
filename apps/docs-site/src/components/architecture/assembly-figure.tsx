import type { Product } from '@/lib/products'
import type { FaceRole, Point2 } from './isometric'
import { gradientVector, roleDirection } from '@/lib/brand-cube/palette'
import { floor, max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { centroid, facePoints, PRODUCT_ROLE, project, toPoints } from './isometric'

/** A drawing's visible area, in viewBox units. */
interface Frame {
  /** Left edge */
  x: number
  /** Top edge */
  y: number
  /** Width */
  width: number
  /** Height */
  height: number
}

/** Where an HTML label sits over a drawing, as CSS percentages. */
interface Offsets {
  /** Distance from the left edge */
  left: string
  /** Distance from the top edge */
  top: string
}

/** Props for {@link BrandGradient}. */
interface BrandGradientProps {
  /** Which face */
  role: FaceRole
}

/** Props for {@link ProductGradient}. */
interface ProductGradientProps {
  /** Whose face */
  product: Product
}

/** Where the product cube sits, how big it is, and how far its faces stand apart. */
const CUBE = { origin: [250, 176] as Point2, half: 54, explode: 26 }

/** The cube's drawing: the cube, its floor and room for the names on either side. */
const CUBE_FRAME: Frame = { x: 10, y: 30, width: 480, height: 360 }

/** The size of one library and the spacing between them. */
const CLUSTER = { half: 12, pitch: 36, columns: 4 }

/** How far each face's leader runs sideways from the face's centre; a negative run reads leftwards. */
const LEADER_RUN: Record<FaceRole, number> = { top: 104, left: -76, right: 76 }

/** Props for {@link AssemblyFigure}. */
export interface AssemblyFigureProps {
  /** The products, in presentation order */
  products: readonly Product[]
  /** How many focused libraries to draw beside them */
  libraries: number
  /** What the focused libraries are called */
  librariesLabel: string
  /** Anchor of the section the library cluster leads to */
  librariesAnchor: string
}

/**
 * Where each small library cube stands on the floor, back to front.
 *
 * @param count - How many
 * @returns Their centres
 */
function clusterOrigins(count: number): Point2[] {
  const cells: Array<readonly [number, number]> = []
  for (let index = 0; index < count; index++) cells.push([index % CLUSTER.columns, floor(index / CLUSTER.columns)])
  return cells
    .sort((a, b) => a[0] + a[1] - (b[0] + b[1]))
    .map(([column, row]) => project([column * CLUSTER.pitch, 0, row * CLUSTER.pitch], [0, 0]))
}

/**
 * A drawing position as CSS offsets, so a label placed in HTML lands on it at any size.
 *
 * @param at - The point, in viewBox units
 * @param frame - The drawing it is on
 * @returns `left` and `top` as percentages
 */
function placed(at: Point2, frame: Frame): Offsets {
  return { left: `${((at[0] - frame.x) / frame.width) * 100}%`, top: `${((at[1] - frame.y) / frame.height) * 100}%` }
}

/**
 * The smallest frame around a set of points, with a margin.
 *
 * @param points - The points
 * @param margin - Room on every side
 * @returns The frame
 */
function frameAround(points: readonly Point2[], margin: number): Frame {
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const x = min(...xs) - margin
  const y = min(...ys) - margin
  return { x, y, width: max(...xs) + margin - x, height: max(...ys) + margin - y }
}

/**
 * A frame as an SVG `viewBox` attribute.
 *
 * @param frame - The frame
 * @returns The attribute value
 */
function viewBox(frame: Frame): string {
  return `${frame.x} ${frame.y} ${frame.width} ${frame.height}`
}

/**
 * The isometric floor under the cube, faint enough to read as ground rather than as a grid.
 *
 * @returns The floor's lines
 */
function Floor() {
  const level = -CUBE.half - CUBE.explode - 10
  const span = 2.4 * CUBE.half
  return (
    <g className="eco-floor">
      {[-2, -1, 0, 1, 2].flatMap((step) => {
        const along = (step * span) / 2
        const a = project([along, level, -span], CUBE.origin)
        const b = project([along, level, span], CUBE.origin)
        const c = project([-span, level, along], CUBE.origin)
        const d = project([span, level, along], CUBE.origin)
        return [
          <line key={`x${step}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />,
          <line key={`z${step}`} x1={c[0]} y1={c[1]} x2={d[0]} y2={d[1]} />,
        ]
      })}
    </g>
  )
}

/**
 * The gradient a face is painted with at rest, in the brand's own colours.
 *
 * @param props - The face role
 * @param props.role - Which face
 * @returns The gradient definition
 */
function BrandGradient({ role }: BrandGradientProps) {
  const [x1, y1, x2, y2] = gradientVector(roleDirection(role))
  return (
    <linearGradient id={`eco-brand-${role}`} x1={x1} y1={y1} x2={x2} y2={y2}>
      {[0, 1, 2].map((stop) => (
        <stop key={stop} offset={stop / 2} style={{ stopColor: `var(--cube-${role}-${stop})` }} />
      ))}
    </linearGradient>
  )
}

/**
 * The gradient a product's face turns to when it is pointed at.
 *
 * @param props - The product
 * @param props.product - Whose face
 * @returns The gradient definition
 */
function ProductGradient({ product }: ProductGradientProps) {
  return (
    <linearGradient id={`eco-hue-${product.id}`} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" style={{ stopColor: `var(--cube-${product.id}-0)` }} />
      <stop offset="1" style={{ stopColor: `var(--cube-${product.id}-1)` }} />
    </linearGradient>
  )
}

/**
 * The page's opening figure: the logo's cube pulled apart into its three
 * faces, one per product, and beside it a loose scatter of small cubes, one
 * per focused library. The cube's faces are separate pieces that make one
 * object; the small cubes are whole objects of their own.
 *
 * Each face is called out as the home page calls it out: a dot on the
 * face, a leader, and the product's name. The names are the links, so a
 * keyboard and a screen reader meet each product once; the drawing repeats
 * them for the pointer only. Pointing at a face or its name colours the face
 * in its product's hue.
 *
 * @param props - See {@link AssemblyFigureProps}
 * @param props.products - The products, in presentation order
 * @param props.libraries - How many focused libraries to draw
 * @param props.librariesLabel - What the focused libraries are called
 * @param props.librariesAnchor - Anchor of the section the cluster leads to
 * @returns The figure
 */
export function AssemblyFigure({ products, libraries, librariesLabel, librariesAnchor }: AssemblyFigureProps) {
  const libraryFaces = clusterOrigins(libraries).map((origin) =>
    (['top', 'left', 'right'] as const).map((role) => ({ role, points: facePoints(role, CLUSTER.half, origin) }))
  )
  const clusterFrame = frameAround(
    libraryFaces.flatMap((faces) => faces.flatMap(({ points }) => points)),
    2
  )
  const callouts = products.map((product) => {
    const role = PRODUCT_ROLE[product.id]
    const face = facePoints(role, CUBE.half, CUBE.origin, CUBE.explode)
    const dot = centroid(face)
    const end: Point2 = [dot[0] + LEADER_RUN[role], dot[1]]
    return { product, role, face, dot, end }
  })

  return (
    <div className="eco-assembly mx-auto mt-8 flex max-w-3xl flex-col items-center gap-6 @2xl:flex-row @2xl:justify-center @2xl:gap-2">
      <figure className="relative w-full max-w-md">
        <svg viewBox={viewBox(CUBE_FRAME)} className="block h-auto w-full overflow-visible" aria-hidden="true">
          <defs>
            {(['top', 'left', 'right'] as const).map((role) => (
              <BrandGradient key={role} role={role} />
            ))}
            {products.map((product) => (
              <ProductGradient key={product.id} product={product} />
            ))}
          </defs>

          <Floor />

          <g className="eco-faces">
            {callouts.map(({ product, role, face }) => (
              <a key={product.id} href={`#${product.id}`} tabIndex={-1} className={`eco-face eco-face-${product.id}`}>
                <polygon points={toPoints(face)} fill={`url(#eco-brand-${role})`} />
                <polygon className="eco-face-hue" points={toPoints(face)} fill={`url(#eco-hue-${product.id})`} />
              </a>
            ))}
          </g>

          {callouts.map(({ product, dot, end }) => (
            <g key={product.id} className={`eco-leader eco-leader-${product.id}`}>
              <line x1={dot[0]} y1={dot[1]} x2={end[0]} y2={end[1]} />
              <circle cx={dot[0]} cy={dot[1]} r={3.5} />
            </g>
          ))}
        </svg>

        {callouts.map(({ product, end, role }) => (
          <a
            key={product.id}
            href={`#${product.id}`}
            className={`eco-label eco-label-${product.id} absolute -translate-y-1/2 font-display text-sm font-semibold text-slate-900 @md:text-base @2xl:text-lg dark:text-white ${LEADER_RUN[role] < 0 ? '-translate-x-full pr-2' : 'pl-2'}`}
            style={placed(end, CUBE_FRAME)}
          >
            {product.name}
          </a>
        ))}
      </figure>

      <figure className="flex flex-col items-center gap-3">
        <svg
          viewBox={viewBox(clusterFrame)}
          className="eco-cluster-drawing block h-auto w-40 overflow-visible @2xl:w-48"
          aria-hidden="true"
        >
          <a href={`#${librariesAnchor}`} tabIndex={-1} className="eco-cluster">
            {libraryFaces.map((faces) => (
              <g key={toPoints(faces[0].points)}>
                {faces.map(({ role, points }) => (
                  <polygon key={role} className={`eco-lib-${role}`} points={toPoints(points)} />
                ))}
              </g>
            ))}
          </a>
        </svg>
        <a
          href={`#${librariesAnchor}`}
          className="eco-label eco-label-libraries font-display text-sm font-semibold text-slate-500 @md:text-base dark:text-slate-400"
        >
          {librariesLabel}
        </a>
      </figure>
    </div>
  )
}
