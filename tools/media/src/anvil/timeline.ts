import type { AnvilConfig, AnvilOutline } from '../models/anvil'
import type { Point } from '../stage/geometry'
import type { AnvilLayout } from './layout'
import { cos, exp, max, min, PI, sin } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { easeIn, easeOut, lerp, progress } from '../lib/motion'
import { hopAt, outlineHeight } from './layout'

/** How long after a strike the next piece starts to come into the frame. */
const ARRIVE_DELAY_MS = 150

/** How long a piece takes to slide from the edge of the frame to where it waits. */
const ARRIVE_MS = 420

/** How long a piece is in the air between the floor and the face. */
const HOP_MS = 460

/** How long a piece sits on the face before the hammer lands. */
const SETTLE_MS = 230

/** How high over the face a piece is thrown, before scaling. */
const HOP_LIFT_PX = 58

/** How long the hammer draws back before it falls. */
const WINDUP_MS = 250

/** How far the hammer draws back, before scaling. */
const WINDUP_PX = 10

/** How long the hammer takes to fall. */
const DROP_MS = 150

/** How long the hammer takes to come back up after a strike. */
const REBOUND_MS = 480

/** How long a bar stays on the face after the strike that made it. */
const DWELL_MS = 280

/** How long the bar bound for the nearest place in the row is in the air. */
const TOSS_MS = 500

/** How much longer a bar is in the air for each place further along the row. */
const TOSS_STEP_MS = 50

/** How high over the straight line to its place a bar is thrown, before scaling. */
const TOSS_LIFT_PX = 30

/** How long something bounces once it lands. */
const BOUNCE_MS = 140

/** How high something bounces when it lands, before scaling. */
const BOUNCE_PX = 4

/** How long after the loop starts again the finished row begins to move off. */
const SHIP_DELAY_MS = 80

/** How much later each bar behind the first moves off. */
const SHIP_STAGGER_MS = 60

/** How long a bar takes to leave the frame. */
const SHIP_MS = 520

/** How long a bar takes to cool. */
const COOL_MS = 1500

/** How long the white of a strike lasts on the bar and on the face. */
export const FLASH_MS = 300

/** How long the sparks of a strike fly. */
export const SPARK_MS = 420

/** How long the anvil takes to come to rest after a strike. */
const RECOIL_MS = 420

/** How far a strike presses the anvil down, before scaling. */
const RECOIL_PX = 3.5

/** How long a host's name takes to appear, and to go at the strike. */
const NAME_MS = 200

/** Every moment of the stage. */
export interface AnvilTimeline {
  /** When the hammer lands on each piece, in order. */
  strikes: readonly number[]
  /** How long the loop runs. */
  durationMs: number
}

/** One piece at one instant: raw on its way to the face, or a bar on its way from it. */
export interface Piece {
  /** The silhouette it arrived with. */
  outline: AnvilOutline
  /** The middle of its foot. */
  at: Point
  /** Whether the hammer has landed on it. */
  struck: boolean
  /** How much of its height is left under the hammer, from 1 for untouched. */
  squash: number
  /** How hot it is, from 1 at the strike to 0 once it has cooled. */
  heat: number
  /** How much of the strike's white is still on it, from 0 to 1. */
  flash: number
}

/** A host's name at one instant. */
export interface HostName {
  /** The name. */
  host: string
  /** How strongly it is drawn, from 0 to 1. */
  on: number
}

/**
 * Work out every moment of the stage.
 *
 * The loop runs until the last bar has landed and the piece that opens the
 * next loop has reached its place, then rests.
 *
 * @param config - The pieces as the scene configured them.
 * @returns The strikes and the length of the loop.
 */
export function anvilTimeline(config: AnvilConfig): AnvilTimeline {
  const strikes = config.pieces.map((piece) => piece.strikeAtMs)
  const last = strikes[strikes.length - 1] ?? 0
  const settled = max(last + DWELL_MS + TOSS_MS + BOUNCE_MS, last + ARRIVE_DELAY_MS + ARRIVE_MS)
  return { strikes, durationMs: settled + (config.restMs ?? 200) }
}

/**
 * When a piece starts to come into the frame.
 *
 * Each piece arrives just after the strike before it. The first one arrives
 * after the last strike of the loop before, which is what puts it in its
 * place on the frame the loop both starts and ends on.
 *
 * @param timeline - Every moment of the stage.
 * @param index - The piece, in the order struck.
 * @returns The moment, which is before the start of the loop for the first piece.
 */
function arriveAt(timeline: AnvilTimeline, index: number): number {
  const count = timeline.strikes.length
  const before = index > 0 ? (timeline.strikes[index - 1] ?? 0) : (timeline.strikes[count - 1] ?? 0) - timeline.durationMs
  return before + ARRIVE_DELAY_MS
}

/**
 * How far something that has just landed is off the surface it landed on.
 *
 * @param atMs - The moment being drawn.
 * @param landedAt - When it landed.
 * @param unit - How many frame pixels one compact pixel is.
 * @returns The height of the bounce, in frame pixels.
 */
function bounceAt(atMs: number, landedAt: number, unit: number): number {
  return BOUNCE_PX * unit * sin(PI * progress(atMs, landedAt, BOUNCE_MS))
}

/**
 * Where the hammer's face is.
 *
 * It waits over the anvil, draws back a little before each strike, falls
 * faster the further it has fallen, stops on the bar it has just made and
 * comes back up slowing.
 *
 * @param layout - Where everything sits.
 * @param timeline - Every moment of the stage.
 * @param atMs - The moment being drawn.
 * @returns The height of the hammer's face.
 */
export function hammerAt(layout: AnvilLayout, timeline: AnvilTimeline, atMs: number): number {
  const raised = layout.hammerY
  const drawn = raised - WINDUP_PX * layout.unit
  const contact = layout.faceY - layout.barH
  for (const strike of timeline.strikes) {
    if (atMs >= strike - DROP_MS - WINDUP_MS && atMs < strike - DROP_MS) {
      return lerp(raised, drawn, easeOut(progress(atMs, strike - DROP_MS - WINDUP_MS, WINDUP_MS)))
    }
    if (atMs >= strike - DROP_MS && atMs < strike) {
      return lerp(drawn, contact, easeIn(progress(atMs, strike - DROP_MS, DROP_MS)))
    }
    if (atMs >= strike && atMs < strike + REBOUND_MS) {
      return lerp(contact, raised, easeOut(progress(atMs, strike, REBOUND_MS)))
    }
  }
  return raised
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
  return RECOIL_PX * layout.unit * exp(-since / 110) * cos((2 * PI * since) / 260)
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

/**
 * Where a piece that has not been struck yet is.
 *
 * It slides in along the floor to where it waits, is thrown up onto the face
 * in time for its strike, and gives under the hammer once the hammer reaches
 * it.
 *
 * @param config - The pieces as the scene configured them.
 * @param layout - Where everything sits.
 * @param timeline - Every moment of the stage.
 * @param index - The piece, in the order struck.
 * @param atMs - The moment being drawn, which may lie outside the loop.
 * @returns The piece.
 */
function rawAt(config: AnvilConfig, layout: AnvilLayout, timeline: AnvilTimeline, index: number, atMs: number): Piece {
  const outline = config.pieces[index]?.outline ?? 'shard'
  const strike = timeline.strikes[index] ?? 0
  const hopFrom = strike - SETTLE_MS - HOP_MS
  const landedAt = strike - SETTLE_MS
  const waiting = { x: layout.stationX, y: layout.floorY }
  const resting = { x: layout.restX, y: layout.faceY }
  if (atMs < hopFrom) {
    const slid = easeOut(progress(atMs, arriveAt(timeline, index), ARRIVE_MS))
    return { outline, at: { x: lerp(layout.edgeX, waiting.x, slid), y: waiting.y }, struck: false, squash: 1, heat: 0, flash: 0 }
  }
  if (atMs < landedAt) {
    const at = hopAt(waiting, resting, HOP_LIFT_PX * layout.unit, progress(atMs, hopFrom, HOP_MS))
    return { outline, at, struck: false, squash: 1, heat: 0, flash: 0 }
  }
  const height = outlineHeight(outline, layout.unit)
  const room = layout.faceY - hammerAt(layout, timeline, atMs)
  return {
    outline,
    at: { x: resting.x, y: resting.y - bounceAt(atMs, landedAt, layout.unit) },
    struck: false,
    squash: min(1, room / height),
    heat: 0,
    flash: 0,
  }
}

/**
 * Where a bar is, from the strike that made it until it has left the frame.
 *
 * It sits on the face through the anvil's recoil, is thrown to its place in
 * the row, rests there cooling for the remainder of the loop, and moves off
 * with the others once the next loop has begun.
 *
 * @param config - The pieces as the scene configured them.
 * @param layout - Where everything sits.
 * @param timeline - Every moment of the stage.
 * @param index - The piece, in the order struck.
 * @param atMs - The moment being drawn, which may lie outside the loop.
 * @returns The bar, or undefined once it has left the frame.
 */
function barAt(config: AnvilConfig, layout: AnvilLayout, timeline: AnvilTimeline, index: number, atMs: number): Piece | undefined {
  const outline = config.pieces[index]?.outline ?? 'shard'
  const strike = timeline.strikes[index] ?? 0
  const slotX = layout.slots[index] ?? layout.rowX
  const tossFrom = strike + DWELL_MS
  const tossMs = TOSS_MS + (timeline.strikes.length - 1 - index) * TOSS_STEP_MS
  const shipFrom = timeline.durationMs + SHIP_DELAY_MS + index * SHIP_STAGGER_MS
  if (atMs >= shipFrom + SHIP_MS) {
    return undefined
  }
  const state = {
    outline,
    struck: true,
    squash: 1,
    heat: 1 - easeOut(progress(atMs, strike, COOL_MS)),
    flash: (1 - progress(atMs, strike, FLASH_MS)) ** 2,
  }
  if (atMs < tossFrom) {
    return { ...state, at: { x: layout.restX, y: layout.faceY + recoilAt(layout, timeline, atMs) } }
  }
  const resting = { x: slotX, y: layout.floorY }
  if (atMs < tossFrom + tossMs) {
    const from = { x: layout.restX, y: layout.faceY }
    return { ...state, at: hopAt(from, resting, TOSS_LIFT_PX * layout.unit, progress(atMs, tossFrom, tossMs)) }
  }
  const shipped = easeIn(progress(atMs, shipFrom, SHIP_MS))
  return {
    ...state,
    at: { x: lerp(resting.x, layout.exitX, shipped), y: resting.y - bounceAt(atMs, tossFrom + tossMs, layout.unit) },
  }
}

/**
 * One piece at one moment of its own life.
 *
 * @param config - The pieces as the scene configured them.
 * @param layout - Where everything sits.
 * @param timeline - Every moment of the stage.
 * @param index - The piece, in the order struck.
 * @param atMs - The moment being drawn, which may lie outside the loop.
 * @returns The piece, or undefined while it is not in the frame.
 */
function pieceAt(config: AnvilConfig, layout: AnvilLayout, timeline: AnvilTimeline, index: number, atMs: number): Piece | undefined {
  if (atMs < arriveAt(timeline, index)) {
    return undefined
  }
  return atMs < (timeline.strikes[index] ?? 0) ? rawAt(config, layout, timeline, index, atMs) : barAt(config, layout, timeline, index, atMs)
}

/**
 * Every piece in the frame at one instant.
 *
 * A piece's life is longer than the loop at both ends: the first piece is
 * already waiting when the loop starts, and the finished row is still
 * moving off after it has started again. So every piece is asked for at
 * this moment, one loop earlier and one loop later, and whichever of the
 * three is in the frame is drawn. Nothing is remembered between frames.
 *
 * @param config - The pieces as the scene configured them.
 * @param layout - Where everything sits.
 * @param timeline - Every moment of the stage.
 * @param atMs - Offset from the start of the loop.
 * @returns The pieces to draw.
 */
export function piecesAt(config: AnvilConfig, layout: AnvilLayout, timeline: AnvilTimeline, atMs: number): readonly Piece[] {
  return config.pieces
    .flatMap((_piece, index) => [-1, 0, 1].map((turn) => pieceAt(config, layout, timeline, index, atMs + turn * timeline.durationMs)))
    .filter((piece): piece is Piece => piece !== undefined)
}

/**
 * The host's name under the place a piece waits, at one instant.
 *
 * A name comes with its piece and goes at the strike: what leaves the anvil
 * is no longer any one host's.
 *
 * @param config - The pieces as the scene configured them.
 * @param timeline - Every moment of the stage.
 * @param atMs - Offset from the start of the loop.
 * @returns Every name that is showing, with how strongly.
 */
export function namesAt(config: AnvilConfig, timeline: AnvilTimeline, atMs: number): readonly HostName[] {
  return config.pieces
    .map((piece, index) => {
      const on = [-1, 0].reduce((strongest, turn) => {
        const at = atMs + turn * timeline.durationMs
        const shown = easeOut(progress(at, arriveAt(timeline, index) + 80, NAME_MS)) * (1 - progress(at, piece.strikeAtMs, NAME_MS))
        return max(strongest, shown)
      }, 0)
      return { host: piece.host, on }
    })
    .filter((name) => name.on > 0)
}
