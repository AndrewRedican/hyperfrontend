import type { AnvilLayout } from './layout'
import type { AnvilTimeline } from './timeline'
import { cos, exp, PI } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { easeIn, easeInOut, easeOut, lerp, progress } from '../lib/motion'

/** How far the hammer is turned up while it waits between strikes, in degrees. */
const RAISED_DEG = 30

/** How far the hammer is turned up at the top of its back swing, in degrees. */
const DRAWN_DEG = 44

/** How long the hammer draws back before it falls. */
const WINDUP_MS = 250

/** How long the hammer takes to fall. */
const DROP_MS = 150

/** How long the hammer rests on the bar it has just made. */
const CONTACT_MS = 70

/** How long the hammer takes to come back up after a strike. */
const REBOUND_MS = 320

/** How long the white of a strike lasts on the bar and on the face. */
export const FLASH_MS = 300

/** How long the sparks of a strike fly. */
export const SPARK_MS = 360

/** How long the anvil takes to come to rest after a strike. */
const RECOIL_MS = 280

/** How far a strike presses the anvil down, before scaling. */
const RECOIL_PX = 3.5

/**
 * How far the hammer is turned up from the strike.
 *
 * It waits raised over the anvil, swings further back before each strike,
 * falls faster the further it has fallen, rests on the bar it has just made
 * for an instant and comes back up slowing.
 *
 * @param timeline - Every moment of the stage.
 * @param atMs - The moment being drawn.
 * @returns The angle, in degrees: 0 on the bar.
 */
export function hammerAt(timeline: AnvilTimeline, atMs: number): number {
  for (const strike of timeline.strikes) {
    if (atMs >= strike - DROP_MS - WINDUP_MS && atMs < strike - DROP_MS) {
      return lerp(RAISED_DEG, DRAWN_DEG, easeInOut(progress(atMs, strike - DROP_MS - WINDUP_MS, WINDUP_MS)))
    }
    if (atMs >= strike - DROP_MS && atMs < strike) {
      return lerp(DRAWN_DEG, 0, easeIn(progress(atMs, strike - DROP_MS, DROP_MS)))
    }
    if (atMs >= strike && atMs < strike + CONTACT_MS + REBOUND_MS) {
      return lerp(0, RAISED_DEG, easeOut(progress(atMs, strike + CONTACT_MS, REBOUND_MS)))
    }
  }
  return RAISED_DEG
}

/**
 * The strike that has most recently landed.
 *
 * @param timeline - Every moment of the stage.
 * @param atMs - The moment being drawn.
 * @returns When it landed, or undefined before the first strike of the loop.
 */
export function lastStrike(timeline: AnvilTimeline, atMs: number): number | undefined {
  return timeline.strikes.reduce<number | undefined>((latest, strike) => (strike <= atMs ? strike : latest), undefined)
}

/**
 * How far the anvil is pressed down.
 *
 * A strike drives it down at once and it rings back to rest, each swing
 * smaller than the one before.
 *
 * @param layout - Where everything sits.
 * @param timeline - Every moment of the stage.
 * @param atMs - The moment being drawn.
 * @returns The distance below its place, in frame pixels; negative on the way back past it.
 */
export function recoilAt(layout: AnvilLayout, timeline: AnvilTimeline, atMs: number): number {
  const strike = lastStrike(timeline, atMs)
  if (strike === undefined || atMs >= strike + RECOIL_MS) {
    return 0
  }
  const since = atMs - strike
  return RECOIL_PX * layout.unit * exp(-since / 80) * cos((2 * PI * since) / 200)
}

/**
 * How much of the last strike's white is left.
 *
 * @param timeline - Every moment of the stage.
 * @param atMs - The moment being drawn.
 * @returns 1 at the strike, 0 once it has gone.
 */
export function flashAt(timeline: AnvilTimeline, atMs: number): number {
  const strike = lastStrike(timeline, atMs)
  return strike === undefined ? 0 : (1 - progress(atMs, strike, FLASH_MS)) ** 2
}

/** How far back along its swing the hammer's blur reaches. */
const TRAIL_MS = 90

/** How long the hammer's blur lingers after the strike. */
const TRAIL_FADE_MS = 110

/** The stretch of its swing the hammer has just passed through, drawn as a blur. */
export interface SwingTrail {
  /** The angle the blur starts from, in degrees. */
  from: number
  /** The angle the hammer is at now, in degrees. */
  to: number
  /** How strongly the blur is drawn, from 0 to 1. */
  on: number
}

/**
 * The blur behind the falling hammer.
 *
 * At twelve frames a second the fall is one frame raised and the next on the
 * bar, so the arc it swept is drawn on the strike frame to carry the speed.
 *
 * @param timeline - Every moment of the stage.
 * @param atMs - The moment being drawn.
 * @returns The blur, or undefined while the hammer is not falling or just landed.
 */
export function swingTrailAt(timeline: AnvilTimeline, atMs: number): SwingTrail | undefined {
  const strike = timeline.strikes.find((at) => atMs >= at - DROP_MS && atMs < at + TRAIL_FADE_MS)
  if (strike === undefined) {
    return undefined
  }
  const from = atMs < strike ? hammerAt(timeline, atMs - TRAIL_MS) : hammerAt(timeline, strike - TRAIL_MS)
  return { from, to: hammerAt(timeline, atMs), on: 1 - progress(atMs, strike, TRAIL_FADE_MS) }
}
