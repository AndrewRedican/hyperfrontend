import type { Point } from '@/lib/brand-cube/geometry'
import type { SceneFace } from '@/lib/brand-cube/scene'
import { gradientVector, roleDirection } from '@/lib/brand-cube/palette'
import { buildScene } from '@/lib/brand-cube/scene'
import { abs, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** Where the model's origin lands in the published mark's 800-unit canvas, at one unit per unit. */
const MARK_VIEW = { cx: 400, cy: 409, s: 1 } as const

/** The published mark's outline width, in canvas units. */
const OUTLINE = 12

/**
 * How much larger the dark mark's halo is than the mark, and the point it
 * grows from, as `assets/logo/hf-dark.svg` draws it.
 */
const HALO = { scale: 1.3, cx: 400, cy: 430 } as const

const ROLES = ['top', 'left', 'right'] as const

/** Props for {@link BrandMark}. */
export interface BrandMarkProps {
  /** Turn about the vertical axis, in radians; 0 is the published pose. */
  yaw: number
  /** Prefix for the drawing's gradient and filter ids. */
  idPrefix: string
  /** Classes for the svg element, which size it. */
  className?: string
}

/**
 * SVG polygon points.
 * @param points - Screen points
 * @returns The attribute value
 */
function pointsAttr(points: readonly Point[]): string {
  return points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
}

/**
 * A halo plate: the plate grown about the halo's centre.
 * @param points - Screen points
 * @returns The grown points
 */
function haloPoints(points: readonly Point[]): Point[] {
  return points.map(([x, y]): Point => [HALO.cx + (x - HALO.cx) * HALO.scale, HALO.cy + (y - HALO.cy) * HALO.scale])
}

/** Props for {@link Plate}. */
interface PlateProps {
  /** The plate, placed and projected. */
  face: SceneFace
  /** Prefix of the drawing's gradient ids. */
  id: string
}

/**
 * One plate in the brand's own colours, darkened or lightened for the light it
 * has turned away from or toward, carrying the core tile when it has it.
 * @param props - The plate
 * @param props.face - The plate
 * @param props.id - Id prefix
 * @returns The plate's layers
 */
function Plate({ face, id }: PlateProps) {
  const points = pointsAttr(face.points)
  const shade = face.shade * 0.55
  return (
    <g>
      <polygon points={points} fill={`url(#${id}-${face.role})`} />
      {abs(shade) > 0.01 && <polygon points={points} fill={shade > 0 ? '#000' : '#fff'} opacity={min(0.45, abs(shade))} stroke="none" />}
      {face.inlay && (
        <>
          <polygon points={pointsAttr(face.inlay.recess)} fill="var(--brand-outline)" opacity={0.95} />
          <polygon points={pointsAttr(face.inlay.tile)} fill={`url(#${id}-right)`} />
        </>
      )}
    </g>
  )
}

/**
 * The HyperFrontend mark, drawn from the shared cube model instead of from the
 * published image, so it can turn.
 *
 * At rest it is the published mark: the same plates, gradients, outline and
 * core tile, with the light theme's soft shadow and the dark theme's halo. The
 * construction dots are left out, because at header size each is a fifth of a
 * pixel. Given a yaw, the plates turn with the object, the faces that come
 * round wear the colours of the face opposite them, as the model lays down,
 * and each plate is shaded for the light it turns from, exactly as the hero's
 * cube is. Colours come from custom properties the header declares per theme,
 * so one drawing serves both.
 *
 * @param props - See {@link BrandMarkProps}
 * @param props.yaw - Turn in radians
 * @param props.idPrefix - Id prefix
 * @param props.className - Classes for the svg element
 * @returns The mark
 */
export function BrandMark({ yaw, idPrefix: id, className }: BrandMarkProps) {
  const { faces } = buildScene({ rotation: { yaw, tilt: 0 }, explode: 1, lift: {} }, MARK_VIEW)
  return (
    <svg viewBox="0 0 800 800" className={className} aria-hidden="true" focusable="false">
      <defs>
        {ROLES.map((role) => {
          const [x1, y1, x2, y2] = gradientVector(roleDirection(role))
          return (
            <linearGradient key={role} id={`${id}-${role}`} x1={x1} y1={y1} x2={x2} y2={y2}>
              {[0, 1, 2].map((i) => (
                <stop key={i} offset={i / 2} style={{ stopColor: `var(--cube-${role}-${i})` }} />
              ))}
            </linearGradient>
          )
        })}
        <filter id={`${id}-shadow`} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="16" stdDeviation="20" floodColor="#0A2540" floodOpacity="0.12" />
        </filter>
        <filter id={`${id}-halo`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="20" />
        </filter>
      </defs>
      <g className="brand-mark__halo" filter={`url(#${id}-halo)`} opacity={0.4}>
        {faces.map((face) => (
          <polygon key={face.id} points={pointsAttr(haloPoints(face.points))} fill={`url(#${id}-${face.role})`} />
        ))}
      </g>
      <g
        className="brand-mark__plates"
        filter={`url(#${id}-shadow)`}
        stroke="var(--brand-outline)"
        strokeWidth={OUTLINE}
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {faces.map((face) => (
          <Plate key={face.id} face={face} id={id} />
        ))}
      </g>
    </svg>
  )
}
