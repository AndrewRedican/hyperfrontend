import type { MediaProfile } from '../models/profile'
import type { Point, Rect } from '../stage/geometry'
import { easeInOut, lerp } from '../lib/motion'

/** Width of the frame every measurement below is written for. */
const DESIGN_WIDTH = 640

/** How many commits back the branch repeats: one commit in three sits on it. */
const PERIOD = 3

/** How many rows of a history are drawn, the last of them already under the panel's lower edge. */
export const ROWS = 7

/** One host: its panel, and the history inside it. */
export interface HostLayout {
  /** The panel. */
  panel: Rect
  /** Corner radius of the panel. */
  radius: number
  /** Horizontal place of the main line. */
  mainX: number
  /** Horizontal place of the branch beside it. */
  sideX: number
  /** Vertical place of the newest commit. */
  topY: number
  /** Distance between two commits. */
  gap: number
  /** Radius of a commit. */
  dot: number
}

/** A curve between two places, with level ends. */
export interface Wire {
  /** Where it starts. */
  from: Point
  /** Where it ends. */
  to: Point
}

/** Where everything sits. */
export interface MirrorLayout {
  /** Scale against the frame the measurements are written for. */
  unit: number
  /** The machine the commits are pushed from. */
  machine: Rect
  /** The host in the middle. */
  home: HostLayout
  /** The host that holds the copy. */
  mirror: HostLayout
  /** From the machine to the home. */
  pushWire: Wire
  /** From the home to the copy. */
  copyWire: Wire
  /** Vertical place of the floor. */
  floorY: number
  /** Vertical centre of the names. */
  captionY: number
  /** Font size of the names. */
  chipPx: number
}

/**
 * Place a history inside a panel of its own.
 *
 * @param centreX - Horizontal centre of the panel.
 * @param floorY - Where the panel stands.
 * @param scale - Size of this host against the home.
 * @returns The panel and the places inside it.
 */
function host(centreX: number, floorY: number, scale: number): HostLayout {
  const w = 132 * scale
  const h = 196 * scale
  const panel = { x: centreX - w / 2, y: floorY - h, w, h }
  return {
    panel,
    radius: 14 * scale,
    mainX: centreX - 15 * scale,
    sideX: centreX + 17 * scale,
    topY: panel.y + 32 * scale,
    gap: 37 * scale,
    dot: 7.5 * scale,
  }
}

/**
 * Size and place the stage for the surface it is drawn for.
 *
 * @param profile - The presentation target being composed for.
 * @returns Every place the renderer needs.
 */
export function mirrorLayout(profile: MediaProfile): MirrorLayout {
  const unit = profile.width / DESIGN_WIDTH
  const floorY = 270 * unit
  const home = host(320 * unit, floorY, unit)
  const mirror = host(532 * unit, floorY, 0.68 * unit)
  const machine = { x: 62 * unit, y: floorY - 62 * unit, w: 92 * unit, h: 62 * unit }
  return {
    unit,
    machine,
    home,
    mirror,
    pushWire: { from: { x: machine.x + machine.w - 8 * unit, y: machine.y + 26 * unit }, to: { x: home.panel.x, y: home.topY } },
    copyWire: { from: { x: home.panel.x + home.panel.w, y: home.topY }, to: { x: mirror.panel.x, y: mirror.topY } },
    floorY,
    captionY: 302 * unit,
    chipPx: 12.5 * unit,
  }
}

/**
 * Tell whether a commit sits on the branch.
 *
 * @param index - The commit's place in the history, negative for those made before the loop starts.
 * @returns `true` for one commit in three.
 */
export function onBranch(index: number): boolean {
  return ((index % PERIOD) + PERIOD) % PERIOD === 1
}

/**
 * The horizontal place of a commit.
 *
 * @param at - The host that holds it.
 * @param index - The commit's place in the history.
 * @returns Its lane.
 */
export function laneOf(at: HostLayout, index: number): number {
  return onBranch(index) ? at.sideX : at.mainX
}

/**
 * The control points of a wire, as a path draws them.
 *
 * @param wire - Where it starts and ends.
 * @returns SVG path data.
 */
export function wirePath(wire: Wire): string {
  const { from, to } = wire
  const middle = (from.x + to.x) / 2
  return `M${from.x.toFixed(1)} ${from.y.toFixed(1)}C${middle.toFixed(1)} ${from.y.toFixed(1)} ${middle.toFixed(1)} ${to.y.toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}`
}

/**
 * The point a share of the way along a wire.
 *
 * @param wire - Where it starts and ends.
 * @param t - The share, from 0 to 1.
 * @returns The point.
 */
export function wireAt(wire: Wire, t: number): Point {
  const { from, to } = wire
  const middle = (from.x + to.x) / 2
  const u = 1 - t
  return {
    x: u ** 3 * from.x + 3 * u * t * middle + t ** 3 * to.x,
    y: (u ** 3 + 3 * u * u * t) * from.y + (3 * u * t * t + t ** 3) * to.y,
  }
}

/**
 * Where a commit is on its way over a wire and into its place.
 *
 * @param wire - The wire it travels.
 * @param into - The host it lands in.
 * @param index - The commit's place in the history.
 * @param t - How far it is, from 0 to 1.
 * @returns The point.
 */
export function travelAt(wire: Wire, into: HostLayout, index: number, t: number): Point {
  const entry = 0.78
  if (t < entry) {
    return wireAt(wire, easeInOut(t / entry))
  }
  return { x: lerp(wire.to.x, laneOf(into, index), (t - entry) / (1 - entry)), y: into.topY }
}
