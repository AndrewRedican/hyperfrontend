import type { ReactNode } from 'react'
import type { Point2 } from './isometric'
import { facePoints, toPoints } from './isometric'

/** Props for {@link Cube}. */
interface CubeProps {
  /** Where its centre lands */
  at: Point2
  /** Half its edge */
  half: number
  /** Whether its top is the accent */
  solidTop?: boolean
  /** Whether it is drawn dashed, as a cube that is absent */
  ghost?: boolean
}

/**
 * A cube as three outlined faces, its top optionally the glyph's one solid accent.
 *
 * @param props - Where and how big
 * @param props.at - Where its centre lands
 * @param props.half - Half its edge
 * @param props.solidTop - Whether its top is the accent
 * @param props.ghost - Whether it is drawn dashed, as a cube that is absent
 * @returns The cube
 */
function Cube({ at, half, solidTop = false, ghost = false }: CubeProps) {
  const face = ghost ? 'eco-glyph-ghost' : 'eco-glyph-face'
  return (
    <g>
      <polygon className={face} points={toPoints(facePoints('left', half, at))} />
      <polygon className={face} points={toPoints(facePoints('right', half, at))} />
      <polygon className={solidTop ? 'eco-glyph-accent' : face} points={toPoints(facePoints('top', half, at))} />
    </g>
  )
}

/**
 * One package alone: a whole cube, and the dashed outline of a neighbour it does not need.
 *
 * @returns The glyph's shapes
 */
function StandsAlone() {
  return (
    <>
      <Cube at={[35, 32]} half={5.5} ghost />
      <Cube at={[18, 25]} half={8} solidTop />
    </>
  )
}

/**
 * Built-ins captured at load: a cube held inside a viewfinder's corners.
 *
 * @returns The glyph's shapes
 */
function Captured() {
  return (
    <>
      <path className="eco-glyph-line" d="M6 14V6h8M34 6h8v8M42 34v8h-8M14 42H6v-8" />
      <Cube at={[24, 24]} half={7} solidTop />
    </>
  )
}

/**
 * One API in every runtime: one cube above two separate floors, reaching both.
 *
 * @returns The glyph's shapes
 */
function EveryRuntime() {
  return (
    <>
      <polygon className="eco-glyph-face" points={toPoints(facePoints('top', 6, [14, 44]))} />
      <polygon className="eco-glyph-face" points={toPoints(facePoints('top', 6, [34, 44]))} />
      <path className="eco-glyph-dash" d="M24 28 14 38M24 28l10 10" />
      <Cube at={[24, 16]} half={6} solidTop />
    </>
  )
}

/**
 * A contract at a boundary: two blocks meeting at a seam, joined by one declared tab.
 *
 * @returns The glyph's shapes
 */
function Contract() {
  return (
    <>
      <path className="eco-glyph-face" d="M6 14h18v6h-4v8h4v6H6z" />
      <path className="eco-glyph-face" d="M42 14H24v6h-4v8h4v6h18z" />
      <path className="eco-glyph-accent" d="M24 20h-4v8h4z" />
    </>
  )
}

/** The glyph each principle is drawn with, in the order the document lists them. */
const GLYPHS: ReadonlyArray<() => ReactNode> = [StandsAlone, Captured, EveryRuntime, Contract]

/** Props for {@link PrincipleGlyph}. */
export interface PrincipleGlyphProps {
  /** The principle's position in the document, from zero */
  index: number
}

/**
 * The drawing for one design principle, on a 48-unit grid with a four-unit
 * margin, stroked at weight 2 with round joins and one solid accent, the rules
 * the package marks follow at their own size.
 *
 * @param props - See {@link PrincipleGlyphProps}
 * @param props.index - Which principle
 * @returns The glyph, or nothing for a principle without one
 */
export function PrincipleGlyph({ index }: PrincipleGlyphProps) {
  const Shapes = GLYPHS[index]
  if (!Shapes) return null
  return (
    <svg viewBox="0 0 48 48" className="eco-glyph h-12 w-12 shrink-0" aria-hidden="true">
      <Shapes />
    </svg>
  )
}
