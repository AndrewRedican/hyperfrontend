import type { AnvilConfig, AnvilOutline } from '../models/anvil'
import type { Point } from '../stage/geometry'
import type { AnvilLayout } from './layout'
import { max, min, PI, sin } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { easeInOut, easeOut, progress } from '../lib/motion'
import { hammerPose, hopAt, outlineHeight } from './layout'
import { FLASH_MS, hammerAt, recoilAt } from './strike'

/** How long after a strike the next piece starts to come into the frame. */
const ARRIVE_DELAY_MS = 380

/** How long a piece is in the air between the edge of the frame and where it waits. */
const ARRIVE_MS = 400

/** How far above the floor a piece is when it comes into the frame, before scaling. */
const ARRIVE_FROM_PX = 70

/** How high over the straight line to where it waits a piece is thrown in, before scaling. */
const ARRIVE_LIFT_PX = 26

/** How far a piece is turned as it comes into the frame, in degrees; it lands square. */
const ARRIVE_TILT = -38

/** How long a piece is in the air between the floor and the face. */
const HOP_MS = 380

/** How long a piece sits on the face before the hammer lands. */
const SETTLE_MS = 150

/** How high over the face a piece is thrown, before scaling. */
const HOP_LIFT_PX = 58

/** How long a bar stays on the face after the strike that made it. */
const DWELL_MS = 520

/** How long the bar bound for the nearest place in the row is in the air. */
const TOSS_MS = 440

/** How much longer a bar is in the air for each place further along the row. */
const TOSS_STEP_MS = 50

/** How high over the straight line to its place a bar is thrown, before scaling. */
const TOSS_LIFT_PX = 30

/** How long something bounces once it lands. */
const BOUNCE_MS = 140

/** How high something bounces when it lands, before scaling. */
const BOUNCE_PX = 4

/** How long after the loop starts again the finished row begins to move off. */
const SHIP_DELAY_MS = 40

/** How much later each bar behind the first is thrown out. */
const SHIP_STAGGER_MS = 110

/** How long the bar nearest the edge is in the air on its way out of the frame. */
const SHIP_MS = 380

/** How much longer each bar further from the edge is in the air on its way out. */
const SHIP_STEP_MS = 70

/** How high over the straight line out of the frame a bar is thrown, before scaling. */
const SHIP_LIFT_PX = 34

/** How far a bar turns on its way out of the frame, in degrees. */
const SHIP_TILT = 40

/** How long after the strike a bar keeps its heat before it starts to cool. */
const HOT_MS = 100

/** How long a bar takes to cool once it starts. */
const COOL_MS = 380

/** How long a host's name takes to appear. */
const NAME_MS = 200

/** How long a host's name takes to go at the strike; one frame, so it goes with the blow and not after it. */
const NAME_GONE_MS = 90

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
  /** How far it is turned about its middle, in degrees. */
  tilt: number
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
 * Where a piece that has not been struck yet is.
 *
 * It is thrown in from beyond the edge of the frame, turning, and lands
 * square where it waits; it is thrown up onto the face in time for its
 * strike, and gives under the hammer once the hammer reaches it.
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
  const arrived = arriveAt(timeline, index) + ARRIVE_MS
  const hopFrom = strike - SETTLE_MS - HOP_MS
  const landedAt = strike - SETTLE_MS
  const waiting = { x: layout.stationX, y: layout.floorY }
  const resting = { x: layout.restX, y: layout.faceY }
  const cold = { outline, struck: false, squash: 1, heat: 0, flash: 0 }
  if (atMs < arrived) {
    const t = progress(atMs, arriveAt(timeline, index), ARRIVE_MS)
    const from = { x: layout.edgeX, y: layout.floorY - ARRIVE_FROM_PX * layout.unit }
    return { ...cold, at: hopAt(from, waiting, ARRIVE_LIFT_PX * layout.unit, t), tilt: ARRIVE_TILT * (1 - t) }
  }
  if (atMs < hopFrom) {
    return { ...cold, at: { x: waiting.x, y: waiting.y - bounceAt(atMs, arrived, layout.unit) }, tilt: 0 }
  }
  if (atMs < landedAt) {
    const t = progress(atMs, hopFrom, HOP_MS)
    // why: a slight turn in the air and none on landing, so it reads as thrown and still lies square under the hammer
    return { ...cold, at: hopAt(waiting, resting, HOP_LIFT_PX * layout.unit, t), tilt: 14 * sin(PI * t) }
  }
  const height = outlineHeight(outline, layout.unit)
  const room = layout.faceY - hammerPose(layout, hammerAt(timeline, atMs)).face.y
  return {
    ...cold,
    at: { x: resting.x, y: resting.y - bounceAt(atMs, landedAt, layout.unit) },
    tilt: 0,
    squash: min(1, room / height),
  }
}

/**
 * Where a bar is, from the strike that made it until it has left the frame.
 *
 * It sits on the face through the anvil's recoil while it cools, is thrown
 * to its place in the row, rests there for the remainder of the loop, and is
 * thrown out of the frame, turning, once the next loop has begun.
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
  // why: the bar nearest the edge leaves first, so no bar on its way out passes through one still at rest
  const shipFrom = timeline.durationMs + SHIP_DELAY_MS + index * SHIP_STAGGER_MS
  const shipMs = SHIP_MS + index * SHIP_STEP_MS
  if (atMs >= shipFrom + shipMs) {
    return undefined
  }
  const state = {
    outline,
    struck: true,
    squash: 1,
    heat: 1 - easeInOut(progress(atMs, strike + HOT_MS, COOL_MS)),
    flash: (1 - progress(atMs, strike, FLASH_MS)) ** 2,
  }
  if (atMs < tossFrom) {
    return { ...state, at: { x: layout.restX, y: layout.faceY + recoilAt(layout, timeline, atMs) }, tilt: 0 }
  }
  const resting = { x: slotX, y: layout.floorY }
  if (atMs < tossFrom + tossMs) {
    const from = { x: layout.restX, y: layout.faceY }
    return { ...state, at: hopAt(from, resting, TOSS_LIFT_PX * layout.unit, progress(atMs, tossFrom, tossMs)), tilt: 0 }
  }
  if (atMs < shipFrom) {
    return { ...state, at: { x: resting.x, y: resting.y - bounceAt(atMs, tossFrom + tossMs, layout.unit) }, tilt: 0 }
  }
  const shipped = progress(atMs, shipFrom, shipMs)
  const gone = { x: layout.exitX, y: layout.floorY }
  return { ...state, at: hopAt(resting, gone, SHIP_LIFT_PX * layout.unit, shipped), tilt: SHIP_TILT * shipped }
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
        const shown = easeOut(progress(at, arriveAt(timeline, index) + 80, NAME_MS)) * (1 - progress(at, piece.strikeAtMs, NAME_GONE_MS))
        return max(strongest, shown)
      }, 0)
      return { host: piece.host, on }
    })
    .filter((name) => name.on > 0)
}
