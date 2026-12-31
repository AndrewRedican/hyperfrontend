import type { CrossImport, SharedPackage } from '@/lib/architecture-facts'
import type { Product } from '@/lib/products'
import type { Point2 } from './isometric'
import { centroid, facePoints, PRODUCT_ROLE, toPoints } from './isometric'

/** The panel's size, in viewBox units. */
const BOX = { width: 320, height: 186 } as const

/** Where the two products' faces sit. */
const FACES: readonly [Point2, Point2] = [
  [78, 52],
  [242, 52],
]

/** Half the edge of the cube each face is cut from. */
const HALF = 24

/** Width a mono character takes at the chip's size, near enough to size a chip around a name. */
const CHAR = 7.4

/** The scope every package name opens with. */
const SCOPE = '@hyperfrontend/'

/** Props for {@link Face}. */
interface FaceProps {
  /** Whose face */
  product: Product
  /** Where its centre lands */
  at: Point2
  /** Gradient id prefix, unique to the drawing */
  id: string
}

/** Props for {@link Chip}. */
interface ChipProps {
  /** npm package name */
  name: string
  /** Where the chip's centre lands */
  at: Point2
}

/**
 * A product's face, drawn so its centre lands on a point.
 *
 * @param props - The product and where its face goes
 * @param props.product - Whose face
 * @param props.at - Where its centre lands
 * @param props.id - Gradient id prefix
 * @returns The face and the product's name beneath it
 */
function Face({ product, at, id }: FaceProps) {
  const role = PRODUCT_ROLE[product.id]
  const raw = facePoints(role, HALF, [0, 0])
  const [cx, cy] = centroid(raw)
  const points = raw.map(([x, y]): Point2 => [x - cx + at[0], y - cy + at[1]])
  return (
    <g>
      <linearGradient id={`${id}-${product.id}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" style={{ stopColor: `var(--cube-${product.id}-0)` }} />
        <stop offset="1" style={{ stopColor: `var(--cube-${product.id}-1)` }} />
      </linearGradient>
      <polygon points={toPoints(points)} fill={`url(#${id}-${product.id})`} />
      <text x={at[0]} y={at[1] + 50} textAnchor="middle" className="eco-figure-name">
        {product.name}
      </text>
    </g>
  )
}

/**
 * A package name on a chip, centred on a point.
 *
 * @param props - The package and where it goes
 * @param props.name - npm package name
 * @param props.at - Where the chip's centre lands
 * @returns The chip
 */
function Chip({ name, at }: ChipProps) {
  const label = name.startsWith(SCOPE) ? name.slice(SCOPE.length) : name
  const width = label.length * CHAR + 26
  return (
    <g>
      <rect x={at[0] - width / 2} y={at[1] - 14} width={width} height={28} rx={14} className="eco-figure-chip" />
      <text x={at[0]} y={at[1] + 4} textAnchor="middle" className="eco-figure-chip-text">
        {label}
      </text>
    </g>
  )
}

/** Props for {@link SharedPanel}. */
export interface SharedPanelProps {
  /** The package that belongs to both products */
  shared: SharedPackage
}

/**
 * One package belonging to two products: the package beneath, a line up to
 * each product it is part of.
 *
 * @param props - See {@link SharedPanelProps}
 * @param props.shared - The shared package and its products
 * @returns The panel
 */
export function SharedPanel({ shared }: SharedPanelProps) {
  const [first, second] = shared.products
  const chip: Point2 = [160, 160]
  return (
    <svg viewBox={`0 0 ${BOX.width} ${BOX.height}`} className="block h-auto w-full" aria-hidden="true">
      {[first, second].map((product, index) => {
        const [x] = FACES[index]
        return (
          <path
            key={product.id}
            d={`M ${chip[0]} ${chip[1] - 14} C ${chip[0]} ${chip[1] - 40}, ${x} ${chip[1] - 30}, ${x} ${FACES[index][1] + 60}`}
            className="eco-figure-link"
            style={{ stroke: `var(--cube-${product.id}-ink)` }}
          />
        )
      })}
      <Face product={first} at={FACES[0]} id="eco-shared" />
      <Face product={second} at={FACES[1]} id="eco-shared" />
      <Chip name={shared.name} at={chip} />
    </svg>
  )
}

/** Props for {@link ImportPanel}. */
export interface ImportPanelProps {
  /** One product's package importing another's */
  crossing: CrossImport
}

/**
 * One product's package importing another product's package: each package
 * stays under its own product, and the import is a dashed line between them.
 *
 * @param props - See {@link ImportPanelProps}
 * @param props.crossing - The import
 * @returns The panel
 */
export function ImportPanel({ crossing }: ImportPanelProps) {
  const { from, to } = crossing
  const fromChip: Point2 = [FACES[0][0], 150]
  const toChip: Point2 = [FACES[1][0], 150]
  const start = fromChip[0] + (from.packageName.length - SCOPE.length) * (CHAR / 2) + 18
  const end = toChip[0] - (to.packageName.length - SCOPE.length) * (CHAR / 2) - 20
  return (
    <svg viewBox={`0 0 ${BOX.width} ${BOX.height}`} className="block h-auto w-full" aria-hidden="true">
      <defs>
        <marker id="eco-import-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" className="eco-figure-head" />
        </marker>
      </defs>
      <Face product={from} at={FACES[0]} id="eco-import" />
      <Face product={to} at={FACES[1]} id="eco-import" />
      <Chip name={from.packageName} at={fromChip} />
      <Chip name={to.packageName} at={toChip} />
      <line x1={start} y1={fromChip[1]} x2={end} y2={toChip[1]} className="eco-figure-import" markerEnd="url(#eco-import-head)" />
      <text x={(start + end) / 2} y={fromChip[1] - 10} textAnchor="middle" className="eco-figure-verb">
        imports
      </text>
    </svg>
  )
}
