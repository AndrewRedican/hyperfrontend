import { floor, PI, pow } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** Length of the construction, in milliseconds. */
export const INTRO_MS = 4750

/**
 * The construction's progress at one instant, as fractions: the drawing turns
 * these into geometry for whatever view it is drawn in.
 */
export interface IntroFrame {
  /** The point's journey along the baseline, 0 to 1. */
  bounce: number
  /** The point turning into a stylus. */
  morph: number
  /** How much of the x axis is drawn. */
  axisX: number
  /** How much of the upright axis is drawn. */
  axisY: number
  /** The drawing plane lying down into an isometric floor. */
  depth: number
  /** How much of the cube's wireframe is drawn. */
  wire: number
  /** The stylus lifting away once the wireframe is complete. */
  away: number
  /** The whole frame's half turn: 0 starts half a turn round, 1 is the established angle. */
  turn: number
  /** How solidly the faces are painted. */
  paint: number
  /** How far the faces have parted into the published pose. */
  explode: number
  /** How firmly the core tile is set into its face. */
  inlay: number
  /** How far the leaders have drawn out to the product links. */
  leaders: number
}

/**
 * Clamps to the unit interval.
 * @param t - Any number
 * @returns t, held between 0 and 1
 */
export function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t
}

/**
 * Progress through a window of time.
 * @param t - Current time
 * @param from - Window start
 * @param to - Window end
 * @returns 0 before the window, 1 after it, linear between
 */
export function span(t: number, from: number, to: number): number {
  return clamp01((t - from) / (to - from))
}

/**
 * Cubic ease in and out.
 * @param t - Linear progress
 * @returns Eased progress
 */
export function ease(t: number): number {
  const x = clamp01(t)
  return x < 0.5 ? 4 * x * x * x : 1 - pow(-2 * x + 2, 3) / 2
}

/**
 * Cubic ease out.
 * @param t - Linear progress
 * @returns Eased progress
 */
export function easeOut(t: number): number {
  return 1 - pow(1 - clamp01(t), 3)
}

/**
 * Linear interpolation.
 * @param a - Start
 * @param b - End
 * @param t - Progress
 * @returns The value t of the way from a to b
 */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/**
 * The construction at an instant: a point bounces in, becomes a stylus, draws
 * the axes, lays the plane down into depth, traces the cube, turns the whole
 * frame half round, paints the faces and parts them into the mark.
 * @param t - Milliseconds since the construction began; anything at or past {@link INTRO_MS} is the resting frame
 * @returns The construction's progress
 * @example
 * ```typescript
 * introFrame(INTRO_MS).explode // 1: the published pose
 * introFrame(0).paint // 0: nothing painted yet
 * ```
 */
export function introFrame(t: number): IntroFrame {
  return {
    bounce: span(t, 0, 760),
    morph: span(t, 760, 975),
    axisX: span(t, 975, 1315),
    axisY: span(t, 1315, 1570),
    depth: ease(span(t, 1570, 2035)),
    wire: span(t, 2035, 2755),
    away: ease(span(t, 2755, 3135)),
    turn: ease(span(t, 2755, 3350)),
    paint: ease(span(t, 3350, 3770)),
    explode: ease(span(t, 3770, 4280)),
    inlay: easeOut(span(t, 4030, 4450)),
    leaders: easeOut(span(t, 4280, INTRO_MS)),
  }
}

/** The resting frame: the published mark, leaders drawn. */
export const REST_FRAME: IntroFrame = introFrame(INTRO_MS)

/**
 * The yaw the whole frame carries at a point in its half turn.
 * @param turn - Progress through the turn
 * @returns Radians: -π at the start, 0 at the established angle
 */
export function turnYaw(turn: number): number {
  return (turn - 1) * PI
}

/**
 * Height of the bouncing point above the baseline, in world units: three hops, each lower than the last.
 * @param bounce - Progress along the baseline
 * @returns Height above the baseline
 */
export function hopHeight(bounce: number): number {
  const phase = bounce * 3
  const arc = phase - floor(phase)
  return (bounce >= 1 ? 0 : 4 * arc * (1 - arc)) * 120 * pow(0.45, floor(phase))
}
