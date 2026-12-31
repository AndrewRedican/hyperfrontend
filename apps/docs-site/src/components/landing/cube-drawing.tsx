import type { Drafting, Segment } from '@/lib/brand-cube/drafting'
import type { FaceRole, Point, View } from '@/lib/brand-cube/geometry'
import type { IntroFrame } from '@/lib/brand-cube/intro'
import type { Motion } from '@/lib/brand-cube/motion'
import type { Scene, SceneFace } from '@/lib/brand-cube/scene'
import type { ProductId } from '@/lib/products'
import { easeOut } from '@/lib/brand-cube/intro'
import { gradientVector, roleDirection } from '@/lib/brand-cube/palette'
import { abs, max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** A leader line from a product's face to its callout. */
export interface Leader {
  /** Whose face it leaves. */
  product: ProductId
  /** Face anchor, elbow and end, in stage units. */
  points: Point[]
}

/** Props for {@link CubeDrawing}. */
export interface CubeDrawingProps {
  /** Prefix that keeps this drawing's gradient and filter ids unique on the page. */
  idPrefix: string
  /** The construction's progress. */
  frame: IntroFrame
  /** Hover, focus and drag easing. */
  motion: Motion
  /** The object, laid out. */
  scene: Scene
  /** The drafting frame, laid out. */
  drafting: Drafting
  /** Leader lines to the callouts, when the stage shows callouts. */
  leaders: Leader[]
  /** The product in focus. */
  focus: ProductId | null
  /** The view the scene was laid out in. */
  view: View
}

/** Props for {@link Gradient}. */
interface GradientProps {
  /** Element id. */
  id: string
  /** x1, y1, x2, y2 as fractions of the shape's bounding box. */
  vector: readonly number[]
  /** Stop colours, spread evenly from first to last. */
  stops: string[]
}

/** Props for {@link Defs}. */
interface ScaledProps {
  /** Id prefix. */
  id: string
  /** Screen units per world unit, which blur radii follow. */
  s: number
}

/** Props for {@link Plate}. */
interface PlateProps {
  /** The plate, laid out. */
  face: SceneFace
  /** Id prefix. */
  id: string
  /** The construction's progress. */
  frame: IntroFrame
  /** Hover, focus and drag easing. */
  motion: Motion
  /** Width of the gaps cut between plates. */
  width: number
}

/** Props for {@link Inlay}. */
interface InlayProps {
  /** The recess outline. */
  recess: Point[]
  /** The tile outline. */
  tile: Point[]
  /** Id prefix. */
  id: string
  /** The construction's progress. */
  frame: IntroFrame
  /** How brightly the tile is lit. */
  glow: number
  /** Width of the gaps cut between plates. */
  width: number
}

/** Props for {@link Frame}. */
interface FrameProps {
  /** The frame's strokes. */
  drafting: Drafting
  /** The construction's progress. */
  frame: IntroFrame
  /** Screen units per world unit, which stroke weights follow. */
  s: number
}

/** Props for {@link Stylus}. */
interface StylusProps {
  /** Where the marker is. */
  drafting: Drafting
  /** Screen units per world unit, which the stylus is drawn at. */
  s: number
}

const ROLES: FaceRole[] = ['top', 'left', 'right']
const PRODUCT_IDS: ProductId[] = ['workspace', 'forge', 'features']

/**
 * SVG polygon points.
 * @param points - Screen points
 * @returns The attribute value
 */
function pointsAttr(points: readonly Point[]): string {
  return points.map((point) => `${point[0].toFixed(1)},${point[1].toFixed(1)}`).join(' ')
}

/**
 * SVG path data for separate strokes.
 * @param segments - The strokes
 * @returns The attribute value
 */
function strokesPath(segments: readonly Segment[]): string {
  return segments.map(([a, b]) => `M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}`).join('')
}

/**
 * A linear gradient over a shape's bounding box.
 * @param props - Gradient description
 * @param props.id - Element id
 * @param props.vector - x1, y1, x2, y2 as fractions
 * @param props.stops - Stop colours, spread evenly
 * @returns The gradient element
 */
function Gradient({ id, vector, stops }: GradientProps) {
  return (
    <linearGradient id={id} x1={vector[0]} y1={vector[1]} x2={vector[2]} y2={vector[3]}>
      {stops.map((colour, i) => (
        <stop key={i} offset={i / (stops.length - 1)} style={{ stopColor: colour }} />
      ))}
    </linearGradient>
  )
}

/**
 * The gradients and filters the drawing refers to.
 * @param props - Drawing ids and scale
 * @param props.id - Id prefix
 * @param props.s - View scale
 * @returns The defs element
 */
function Defs({ id, s }: ScaledProps) {
  return (
    <defs>
      {ROLES.map((role) => (
        <Gradient
          key={role}
          id={`${id}-${role}`}
          vector={gradientVector(roleDirection(role))}
          stops={[0, 1, 2].map((i) => `var(--cube-${role}-${i})`)}
        />
      ))}
      {PRODUCT_IDS.map((product) => (
        <Gradient
          key={product}
          id={`${id}-${product}`}
          vector={gradientVector('up-right')}
          stops={[`var(--cube-${product}-0)`, `var(--cube-${product}-1)`]}
        />
      ))}
      <Gradient id={`${id}-gold`} vector={gradientVector('down-right')} stops={['#FFF7D6', '#FBBF24', '#F59E0B']} />
      <filter id={`${id}-shadow`} x="-30%" y="-30%" width="160%" height="160%">
        <feDropShadow dx="0" dy={16 * s} stdDeviation={20 * s} floodColor="#0A2540" floodOpacity="0.12" />
      </filter>
      <filter id={`${id}-glow`} x="-30%" y="-30%" width="160%" height="160%">
        <feDropShadow dx="0" dy="0" stdDeviation={22 * s} floodColor="#4FACFE" floodOpacity="0.3" />
      </filter>
      <filter id={`${id}-halo`} x="-100%" y="-100%" width="300%" height="300%">
        <feGaussianBlur stdDeviation={9 * s} />
      </filter>
    </defs>
  )
}

/**
 * One plate: its brand fill, its product's hue when in focus, shading for its
 * turn, and the recession of plates out of focus.
 * @param props - The plate and the frame
 * @param props.face - The plate
 * @param props.id - Id prefix
 * @param props.frame - The construction's progress
 * @param props.motion - Hover, focus and drag easing
 * @param props.width - Gap width
 * @returns The plate's layers
 */
function Plate({ face, id, frame, motion, width }: PlateProps) {
  const points = pointsAttr(face.points)
  const tint = face.product === null ? 0 : motion.tint[face.product] * frame.paint
  const dim = face.product === null ? 0 : motion.dim[face.product]
  const shade = face.shade * 0.55 * frame.paint
  const outline = { stroke: 'var(--cube-gap)', strokeWidth: width, strokeLinejoin: 'round' as const }
  return (
    <g>
      <polygon
        points={points}
        fill={`url(#${id}-${face.role})`}
        fillOpacity={frame.paint}
        strokeOpacity={min(1, frame.paint * 1.5)}
        {...outline}
      />
      {tint > 0.005 && <polygon points={points} fill={`url(#${id}-${face.product})`} opacity={tint} {...outline} />}
      {abs(shade) > 0.01 && <polygon points={points} fill={shade > 0 ? '#000' : '#fff'} opacity={min(0.45, abs(shade))} />}
      {dim > 0.005 && <polygon points={points} fill="var(--cube-gap)" opacity={dim * 0.55} />}
      {face.inlay && <Inlay recess={face.inlay.recess} tile={face.inlay.tile} id={id} frame={frame} glow={motion.glow} width={width} />}
    </g>
  )
}

/**
 * The core tile, set flush into its plate, lit gold while the reader attends to it.
 * @param props - The tile and its light
 * @param props.recess - The recess outline
 * @param props.tile - The tile outline
 * @param props.id - Id prefix
 * @param props.frame - The construction's progress
 * @param props.glow - How brightly the tile is lit
 * @param props.width - Gap width
 * @returns The tile's layers
 */
function Inlay({ recess, tile, id, frame, glow, width }: InlayProps) {
  const shown = frame.inlay * frame.paint
  if (shown <= 0) return null
  const tilePoints = pointsAttr(tile)
  return (
    <g opacity={shown}>
      <polygon points={pointsAttr(recess)} fill="var(--cube-gap)" />
      {glow > 0.005 && <polygon points={pointsAttr(recess)} fill="#FFF7D6" opacity={glow * 0.9} />}
      <polygon points={tilePoints} fill={`url(#${id}-right)`} stroke="var(--cube-gap)" strokeWidth={width * 0.4} strokeLinejoin="round" />
      {glow > 0.005 && (
        <>
          <polygon points={tilePoints} fill="#FBBF24" opacity={glow * 0.85} filter={`url(#${id}-halo)`} />
          <polygon points={tilePoints} fill={`url(#${id}-gold)`} opacity={glow} />
        </>
      )}
    </g>
  )
}

/**
 * The floor grid and the three axes. Positive halves read solid and carry
 * their letter; negative halves are dashed, so the frame's turn is legible.
 * @param props - The drafting frame
 * @param props.drafting - Strokes
 * @param props.frame - The construction's progress
 * @param props.s - View scale
 * @returns The frame's strokes
 */
function Frame({ drafting, frame, s }: FrameProps) {
  const grid = max(frame.depth * (1 - frame.paint * 0.7), 0.3 * frame.paint)
  const axes = 1 - frame.paint
  const all = [drafting.axes.x, drafting.axes.y, drafting.axes.z]
  const positive = all.flatMap((axis) => (axis.positive ? [axis.positive] : []))
  const negative = all.flatMap((axis) => (axis.negative ? [axis.negative] : []))
  const labels = (['x', 'y', 'z'] as const).flatMap((name) => {
    const at = drafting.axes[name].label
    return at ? [{ name, at }] : []
  })
  const weight = 1.6 * max(s, 0.7)
  return (
    <g fill="none" strokeLinecap="round">
      {grid > 0.001 && (
        <path
          d={strokesPath(drafting.grid)}
          className="stroke-slate-400 dark:stroke-slate-500"
          strokeOpacity={0.35 * grid}
          strokeWidth={1}
        />
      )}
      {axes > 0.001 && (
        <g className="stroke-slate-900 dark:stroke-slate-200" opacity={axes}>
          <path d={strokesPath(negative)} strokeOpacity={0.3} strokeWidth={weight} strokeDasharray={`${4 * s} ${6 * s}`} />
          <path d={strokesPath(positive)} strokeOpacity={0.55} strokeWidth={weight} />
          {labels.map(({ name, at }) => (
            <text
              key={name}
              x={at[0]}
              y={at[1]}
              className="fill-slate-500 dark:fill-slate-400"
              stroke="none"
              fontSize={18 * s}
              fontStyle="italic"
              textAnchor="middle"
              dominantBaseline="middle"
            >
              {name}
            </text>
          ))}
        </g>
      )}
    </g>
  )
}

/**
 * The point that bounces in and becomes the stylus that draws everything.
 * @param props - The marker
 * @param props.drafting - Where the marker is
 * @param props.s - View scale
 * @returns The marker, or nothing once it has gone
 */
function Stylus({ drafting, s }: StylusProps) {
  const marker = drafting.marker
  if (marker === null || marker.alpha <= 0.001) return null
  const [px, py] = marker.at
  const grow = easeOut(marker.morph)
  const length = 170 * s * grow
  const nib = 26 * s * grow
  const w = 7 * s
  const at = (along: number, across: number): string =>
    `${(px + 0.5 * along + 0.866 * across).toFixed(1)},${(py - 0.866 * along + 0.5 * across).toFixed(1)}`
  return (
    <g opacity={marker.alpha}>
      <circle cx={px} cy={py} r={max(9 * s * (1 - marker.morph * 0.75), 2)} className="fill-[#0063F7] dark:fill-[#6FB1FC]" />
      {marker.morph > 0 && (
        <>
          <polygon
            points={`${at(0, 0)} ${at(nib, w)} ${at(nib + length, w)} ${at(nib + length + 6 * s, 0)} ${at(nib + length, -w)} ${at(nib, -w)}`}
            className="fill-[#1A202C] dark:fill-[#E2E8F0]"
          />
          <polygon points={`${at(0, 0)} ${at(nib, w)} ${at(nib, -w)}`} className="fill-[#4A5568] dark:fill-[#8A9BA8]" />
          <path
            d={`M${at(nib + length * 0.72, -w)}L${at(nib + length * 0.72, w)}`}
            className="stroke-[#06B6D4] dark:stroke-[#00F2FE]"
            strokeWidth={3 * s}
          />
        </>
      )}
    </g>
  )
}

/**
 * The cube, its drafting frame, its construction and its leaders, as one SVG
 * drawing. Pure: everything it shows comes from its props.
 * @param props - See {@link CubeDrawingProps}
 * @param props.idPrefix
 * @param props.frame
 * @param props.motion
 * @param props.scene
 * @param props.drafting
 * @param props.leaders
 * @param props.focus
 * @param props.view
 * @returns The drawing's content, for an `<svg>` the caller sizes
 */
export function CubeDrawing({ idPrefix: id, frame, motion, scene, drafting, leaders, focus, view }: CubeDrawingProps) {
  const width = 12 * view.s
  const wire = 1 - frame.paint * 0.6 - frame.explode * 0.4
  const dots = frame.explode * frame.paint
  return (
    <>
      <Defs id={id} s={view.s} />
      <Frame drafting={drafting} frame={frame} s={view.s} />
      <g className="cube-faces">
        {scene.faces.map((face) => (
          <Plate key={face.id} face={face} id={id} frame={frame} motion={motion} width={width} />
        ))}
      </g>
      {dots > 0.001 &&
        scene.dots.map((dot, i) => (
          <circle
            key={i}
            cx={dot.at[0]}
            cy={dot.at[1]}
            r={4 * view.s}
            fill={`var(--cube-dot-${dot.tone})`}
            opacity={(dot.tone === 'light' ? 0.6 : 0.8) * dots}
          />
        ))}
      {wire > 0.001 && drafting.wire.length > 0 && (
        <path
          d={strokesPath(drafting.wire)}
          fill="none"
          className="stroke-slate-900 dark:stroke-slate-200"
          strokeWidth={2.2 * max(view.s, 0.6)}
          strokeLinecap="round"
          opacity={wire}
        />
      )}
      {frame.leaders > 0 && (
        <g className="max-lg:hidden">
          {leaders.map(({ product, points }) => {
            const on = focus === product
            const colour = on ? `var(--cube-${product}-ink)` : undefined
            return (
              <g key={product} opacity={frame.leaders} className={on ? undefined : 'stroke-slate-400 dark:stroke-slate-500'}>
                <polyline
                  points={pointsAttr(points)}
                  fill="none"
                  stroke={colour}
                  strokeWidth={on ? 1.6 : 1}
                  strokeOpacity={on ? 1 : 0.7}
                  pathLength={1}
                  strokeDasharray={`${frame.leaders} 2`}
                />
                <circle cx={points[0][0]} cy={points[0][1]} r={4} fill={colour ?? 'var(--cube-gap)'} stroke={colour} strokeWidth={1} />
              </g>
            )
          })}
        </g>
      )}
      <Stylus drafting={drafting} s={view.s} />
    </>
  )
}
