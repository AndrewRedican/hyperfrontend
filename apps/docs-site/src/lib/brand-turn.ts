import { PI } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** How long the header's cube takes to turn once, in milliseconds. */
export const BRAND_TURN_MS = 700

/**
 * How long after a turn ends before another may start, in milliseconds, so a
 * pointer wandering back and forth over the brand does not set it spinning
 * again and again.
 */
export const BRAND_TURN_REST_MS = 2400

/**
 * Cubic ease in and out: slow to leave, quick through the middle, slow to arrive.
 * @param t - Progress from 0 to 1
 * @returns Eased progress from 0 to 1
 */
function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
}

/**
 * How far the header's cube has turned a given time into its turn.
 *
 * One full turn about the vertical axis, with the faces toward the reader
 * travelling left to right, eased at both ends so the cube gathers itself,
 * swings through, and settles. A full turn lands exactly on the pose it left,
 * so the mark never unwinds: the last frame is the published mark again.
 *
 * @param elapsed - Milliseconds since the turn began
 * @param duration - Length of the turn in milliseconds
 * @returns Yaw in radians, from 0 to 2π
 * @example
 * ```typescript
 * brandTurnYaw(0) // 0
 * brandTurnYaw(BRAND_TURN_MS / 2) // π
 * brandTurnYaw(BRAND_TURN_MS * 2) // 2π
 * ```
 */
export function brandTurnYaw(elapsed: number, duration: number = BRAND_TURN_MS): number {
  const t = duration <= 0 ? 1 : elapsed <= 0 ? 0 : elapsed >= duration ? 1 : elapsed / duration
  return easeInOutCubic(t) * 2 * PI
}
