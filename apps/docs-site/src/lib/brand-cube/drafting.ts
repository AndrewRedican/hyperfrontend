import type { Point, Rotation, Vec3, View } from './geometry'
import type { IntroFrame } from './intro'
import { cos, PI, sin } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { CUBE_MODEL, project, rotate } from './geometry'
import { clamp01, easeOut, hopHeight, lerp } from './intro'

/** A straight stroke on screen. */
export type Segment = readonly [Point, Point]

/** One axis, split at the origin so its positive half can read stronger. */
export interface AxisStrokes {
  /** From the origin outward along the positive direction. */
  positive: Segment | null
  /** From the negative end toward the origin. */
  negative: Segment | null
  /** Where its letter sits, beyond the positive end. */
  label: Point | null
}

/** The point, or the stylus it becomes. */
export interface Marker {
  /** Where its tip is. */
  at: Point
  /** 0 is the round point, 1 the full stylus. */
  morph: number
  /** Opacity as it lifts away. */
  alpha: number
}

/** The three axes of the drafting frame. */
export interface DraftingAxes {
  /** Across the floor, to the right at the established angle. */
  x: AxisStrokes
  /** Upright, through the cube's vertical centre line. */
  y: AxisStrokes
  /** Across the floor, toward the viewer's left at the established angle. */
  z: AxisStrokes
}

/** The drafting frame for one instant: the floor, the axes, the wireframe and the stylus. */
export interface Drafting {
  /** Floor grid strokes. */
  grid: Segment[]
  /** The three axes. */
  axes: DraftingAxes
  /** The part of the wireframe drawn so far. */
  wire: Segment[]
  /** The point or stylus, while it is on stage. */
  marker: Marker | null
}

const HALF = CUBE_MODEL.halfEdge
const FLOOR = -HALF
const AXIS = 300
const GRID_STEP = 49
const GRID_LINES = 5

/**
 * Where a point of the drawing plane lands. The plane starts upright, seen
 * straight on, and lies down into the isometric floor as depth runs from 0 to 1.
 * It is part of the object throughout: the front view looks at the plane as
 * already turned, so the frame never changes sides when it gains depth.
 * @param x - Across the plane
 * @param up - Up the plane, which becomes into the floor
 * @param depth - How far the plane has lain down
 * @param rotation - The turn the frame carries
 * @param view - Where the origin lands and how large a unit is drawn
 * @returns Screen point
 */
function planePoint(x: number, up: number, depth: number, rotation: Rotation, view: View): Point {
  const angle = (depth * PI) / 2
  const world: Vec3 = [x, FLOOR + up * cos(angle), -up * sin(angle)]
  const turned = rotate(world, rotation)
  const iso = project(turned, view)
  return [lerp(view.cx + view.s * turned[0], iso[0], depth), lerp(view.cy - view.s * turned[1], iso[1], depth)]
}

/**
 * A stroke drawn part of the way from one end to the other.
 * @param from - Start
 * @param to - End
 * @param progress - How much is drawn
 * @returns The drawn part
 */
function partial(from: Point, to: Point, progress: number): Segment {
  return [from, [lerp(from[0], to[0], progress), lerp(from[1], to[1], progress)]]
}

/**
 * An axis drawn from its negative end through the origin to its positive end.
 * @param start - Negative end
 * @param origin - Where the axes cross
 * @param end - Positive end
 * @param progress - How much of the whole length is drawn
 * @param label - Where its letter goes
 * @returns The strokes so far
 */
function axisStrokes(start: Point, origin: Point, end: Point, progress: number, label: Point): AxisStrokes {
  if (progress <= 0) return { positive: null, negative: null, label: null }
  return {
    negative: partial(start, origin, clamp01(progress * 2)),
    positive: progress > 0.5 ? partial(origin, end, (progress - 0.5) * 2) : null,
    label: progress >= 1 ? label : null,
  }
}

/**
 * The twelve edges of the closed cube in a stylus's order: base, uprights, lid.
 * @returns World segments
 */
function cubeEdges(): Array<readonly [Vec3, Vec3]> {
  const base: Vec3[] = [
    [HALF, -HALF, HALF],
    [-HALF, -HALF, HALF],
    [-HALF, -HALF, -HALF],
    [HALF, -HALF, -HALF],
  ]
  const lid = base.map((corner): Vec3 => [corner[0], HALF, corner[2]])
  return [
    ...base.map((corner, i) => [corner, base[(i + 1) % 4]] as const),
    ...base.map((corner, i) => [corner, lid[i]] as const),
    ...lid.map((corner, i) => [corner, lid[(i + 1) % 4]] as const),
  ]
}

/**
 * The floor grid, upright or lying down.
 * @param depth - How far the plane has lain down
 * @param rotation - The turn the frame carries
 * @param view - Where the origin lands and how large a unit is drawn
 * @returns Eleven lines each way across the floor, on screen
 */
function gridStrokes(depth: number, rotation: Rotation, view: View): Segment[] {
  const reach = GRID_STEP * GRID_LINES
  const lines: Segment[] = []
  for (let i = -GRID_LINES; i <= GRID_LINES; i++) {
    lines.push([planePoint(i * GRID_STEP, -reach, depth, rotation, view), planePoint(i * GRID_STEP, reach, depth, rotation, view)])
    lines.push([planePoint(-reach, i * GRID_STEP, depth, rotation, view), planePoint(reach, i * GRID_STEP, depth, rotation, view)])
  }
  return lines
}

/**
 * The drafting frame at one instant of the construction. Everything in it is
 * one rigid body with the cube: when the frame turns, the floor, the axes and
 * the wireframe turn together, which is what shows the cube is solid.
 * @param frame - The construction's progress
 * @param rotation - The turn the frame and the cube share
 * @param view - Where the origin lands and how large a unit is drawn
 * @returns Strokes and the stylus
 */
export function drafting(frame: IntroFrame, rotation: Rotation, view: View): Drafting {
  const p = (x: number, up: number): Point => planePoint(x, up, frame.depth, rotation, view)
  const upright = (y: number): Point => project(rotate([0, FLOOR + y, 0], rotation), view)
  const origin = p(0, 0)
  const x = axisStrokes(p(-AXIS, 0), origin, p(AXIS, 0), frame.axisX, p(AXIS + 22, 0))
  const y = axisStrokes(upright(-130), origin, upright(360), frame.axisY, upright(380))
  const z =
    frame.depth > 0 ? axisStrokes(p(0, AXIS), origin, p(0, -AXIS), 1, p(0, -AXIS - 22)) : axisStrokes(origin, origin, origin, 0, origin)
  const edges = cubeEdges()
  const drawn = edges.length * frame.wire
  const wire = edges.flatMap(([a, b], i): Segment[] => {
    const part = clamp01(drawn - i)
    return part > 0 ? [partial(project(rotate(a, rotation), view), project(rotate(b, rotation), view), part)] : []
  })
  return { grid: gridStrokes(frame.depth, rotation, view), axes: { x, y, z }, wire, marker: marker(frame, x, y, wire, rotation, view) }
}

/**
 * Where the point or stylus is: bouncing in, drawing each axis, travelling to
 * the cube, tracing it, then lifting away.
 * @param frame - The construction's progress
 * @param x - The x axis so far
 * @param y - The upright axis so far
 * @param wire - The wireframe so far
 * @param rotation - The turn the frame and the cube share
 * @param view - Where the origin lands and how large a unit is drawn
 * @returns The marker, or null once it has gone
 */
function marker(frame: IntroFrame, x: AxisStrokes, y: AxisStrokes, wire: Segment[], rotation: Rotation, view: View): Marker | null {
  if (frame.away >= 1) return null
  const start = planePoint(-AXIS, 0, 0, rotation, view)
  const outward = start[0] < view.cx ? -1 : 1
  let at: Point
  if (frame.axisX <= 0) {
    at = [start[0] + outward * 120 * view.s * (1 - easeOut(frame.bounce)), start[1] - view.s * (9 + hopHeight(frame.bounce))]
  } else if (frame.axisX < 1) {
    at = (x.positive ?? x.negative)?.[1] ?? start
  } else if (frame.axisY < 1) {
    at = (y.positive ?? y.negative)?.[1] ?? start
  } else if (frame.wire <= 0) {
    const from = project(rotate([0, FLOOR + 360, 0], rotation), view)
    const to = project(rotate([HALF, -HALF, HALF], rotation), view)
    at = [lerp(from[0], to[0], frame.depth), lerp(from[1], to[1], frame.depth)]
  } else {
    at = wire[wire.length - 1]?.[1] ?? start
  }
  return { at: [at[0] + frame.away * 260 * view.s, at[1] - frame.away * 220 * view.s], morph: frame.morph, alpha: 1 - frame.away }
}
