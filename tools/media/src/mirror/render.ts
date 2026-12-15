import type { MirrorConfig } from '../models/mirror'
import type { MediaTheme } from '../models/theme'
import type { Point } from '../stage/geometry'
import type { HostLayout, MirrorLayout } from './layout'
import type { Commit, MirrorTimeline } from './timeline'
import { ceil, PI, sin } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { clamp01, easeOut, lerp, progress } from '../lib/motion'
import { laneOf, onBranch, ROWS, travelAt, wireAt, wirePath } from './layout'
import { COPY_MS, gainedAt, presenceAt, PUSH_MS, QUEUE_MS } from './timeline'

/** Where on its wire the first waiting copy stands, and how far behind it the next. */
const WAIT_AT = 0.46
const WAIT_STEP = 0.2

/** How long the ring round a landed commit takes to open and go. */
const RING_MS = 420

/** Everything the render helpers need at one instant. */
export interface MirrorFrame {
  /** The scene's configuration. */
  config: MirrorConfig
  /** Where everything sits. */
  layout: MirrorLayout
  /** Every moment of the stage. */
  timeline: MirrorTimeline
  /** The visual tokens this variant is drawn with. */
  theme: MediaTheme
  /** Offset from the start of the loop. */
  atMs: number
}

/** The look of one host's history. */
interface HistoryLook {
  /** Colour of the commits. */
  dot: string
  /** Colour of the lines between them. */
  line: string
  /** Identifier of the clip that keeps the history in its panel. */
  clip: string
  /** How strongly the history is drawn, from 0 to 1. */
  opacity: number
}

/**
 * Draw one commit.
 *
 * @param at - Where it is.
 * @param radius - Its radius.
 * @param colour - Its colour.
 * @returns SVG markup.
 */
function dot(at: Point, radius: number, colour: string): string {
  return `<circle cx="${at.x.toFixed(1)}" cy="${at.y.toFixed(1)}" r="${radius.toFixed(1)}" fill="${colour}"/>`
}

/**
 * Draw the line from one commit to the one before it, level where it changes lanes.
 *
 * @param from - The later commit.
 * @param to - The earlier one.
 * @param stroke - The attributes of the line.
 * @returns SVG markup.
 */
function link(from: Point, to: Point, stroke: string): string {
  const middle = (from.y + to.y) / 2
  return `<path d="M${from.x.toFixed(1)} ${from.y.toFixed(1)}C${from.x.toFixed(1)} ${middle.toFixed(1)} ${to.x.toFixed(1)} ${middle.toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}" ${stroke}/>`
}

/**
 * Draw a history: its commits newest first, the branch one in three sits on, and the line through the rest.
 *
 * @param at - The host that holds it.
 * @param landings - When each of the loop's commits lands in it.
 * @param look - How it is drawn.
 * @param atMs - Offset from the start of the loop.
 * @returns SVG markup.
 */
function renderHistory(at: HostLayout, landings: readonly number[], look: HistoryLook, atMs: number): string {
  const gained = gainedAt(landings, atMs)
  const newest = ceil(gained) - 1
  const place = (index: number): Point => ({ x: laneOf(at, index), y: at.topY + (gained - 1 - index) * at.gap })
  const links: string[] = []
  const dots: string[] = []
  for (let index = newest; index > newest - ROWS; index -= 1) {
    const landedAtMs = landings[index] ?? -RING_MS
    // how: a commit's line to its parent draws as the history makes room for it, and the commit itself is the one in flight until it lands
    const grown = index < 0 ? 1 : clamp01(gained - index)
    const stroke = `fill="none" stroke="${look.line}" stroke-width="${(at.dot * 0.4).toFixed(1)}" opacity="${grown.toFixed(2)}"`
    links.push(link(place(index), place(index - 1), stroke))
    if (onBranch(index - 1)) links.push(link(place(index), place(index - 2), stroke))
    if (atMs >= landedAtMs) dots.push(dot(place(index), at.dot, look.dot))
  }
  return `<g clip-path="url(#${look.clip})" opacity="${look.opacity.toFixed(2)}">${links.join('')}${dots.join('')}</g>`
}

/**
 * Draw the rings that open round the commits that have just landed.
 *
 * @param at - The host they landed in.
 * @param landings - When each lands.
 * @param colour - Colour of the ring.
 * @param atMs - Offset from the start of the loop.
 * @returns SVG markup.
 */
function renderRings(at: HostLayout, landings: readonly number[], colour: string, atMs: number): string {
  return landings
    .map((landAtMs, index) => {
      const open = progress(atMs, landAtMs, RING_MS)
      if (open <= 0 || open >= 1) return ''
      const radius = at.dot * lerp(1, 2.6, easeOut(open))
      return `<circle cx="${laneOf(at, index).toFixed(1)}" cy="${at.topY.toFixed(1)}" r="${radius.toFixed(1)}" fill="none" stroke="${colour}" stroke-width="${(at.dot * 0.28).toFixed(1)}" opacity="${(1 - open).toFixed(2)}"/>`
    })
    .join('')
}

/**
 * Draw the floor everything stands on: one rule that thins out towards both edges.
 *
 * @param frame - The instant being drawn.
 * @returns SVG markup.
 */
export function renderGround(frame: MirrorFrame): string {
  const { layout, theme } = frame
  const width = 640 * layout.unit
  const stop = (offset: number, opacity: number): string =>
    `<stop offset="${offset}" stop-color="${theme.text.faint}" stop-opacity="${opacity}"/>`
  return `<defs><linearGradient id="mr-floor" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${width.toFixed(1)}" y2="0">${stop(0, 0)}${stop(0.12, 1)}${stop(0.88, 1)}${stop(1, 0)}</linearGradient></defs>
    <line x1="0" y1="${layout.floorY.toFixed(1)}" x2="${width.toFixed(1)}" y2="${layout.floorY.toFixed(1)}" stroke="url(#mr-floor)" stroke-width="${(1.5 * layout.unit).toFixed(1)}" opacity="0.7"/>`
}

/**
 * Draw the machine the commits are pushed from: a laptop with a prompt on its screen.
 *
 * @param frame - The instant being drawn.
 * @returns SVG markup.
 */
export function renderMachine(frame: MirrorFrame): string {
  const { layout, theme } = frame
  const { machine, unit } = layout
  const screen = { x: machine.x + 10 * unit, y: machine.y, w: machine.w - 20 * unit, h: machine.h - 9 * unit }
  const line = `stroke="${theme.text.muted}" stroke-width="${(1.8 * unit).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"`
  const promptX = screen.x + 13 * unit
  const promptY = screen.y + screen.h / 2
  return `<rect x="${screen.x.toFixed(1)}" y="${screen.y.toFixed(1)}" width="${screen.w.toFixed(1)}" height="${screen.h.toFixed(1)}" rx="${(5 * unit).toFixed(1)}" fill="${theme.surface}" ${line}/>
    <rect x="${machine.x.toFixed(1)}" y="${(screen.y + screen.h).toFixed(1)}" width="${machine.w.toFixed(1)}" height="${(8 * unit).toFixed(1)}" rx="${(3 * unit).toFixed(1)}" fill="${theme.surface}" ${line}/>
    <path d="M${promptX.toFixed(1)} ${(promptY - 6 * unit).toFixed(1)}l${(6 * unit).toFixed(1)} ${(6 * unit).toFixed(1)}l${(-6 * unit).toFixed(1)} ${(6 * unit).toFixed(1)}M${(promptX + 12 * unit).toFixed(1)} ${(promptY + 6 * unit).toFixed(1)}h${(10 * unit).toFixed(1)}" fill="none" ${line}/>`
}

/**
 * Draw the two wires. The one to the copy ends where the first copy waits while the other host is dark.
 *
 * @param frame - The instant being drawn.
 * @returns SVG markup.
 */
export function renderWires(frame: MirrorFrame): string {
  const { config, layout, theme, atMs } = frame
  const { copyWire, pushWire, unit } = layout
  const reach = lerp(WAIT_AT, 1, presenceAt(config, atMs))
  const stroke = `fill="none" stroke="${theme.border}" stroke-width="${(1.8 * unit).toFixed(1)}" stroke-linecap="round"`
  return `<path d="${wirePath(pushWire)}" ${stroke}/>
    <path d="${wirePath(copyWire)}" pathLength="1" stroke-dasharray="${reach.toFixed(3)} 2" ${stroke}/>`
}

/**
 * Draw both hosts: the home in the accent and filled, the copy smaller, plain, and an empty dashed outline while it is dark.
 *
 * @param frame - The instant being drawn.
 * @returns SVG markup.
 */
export function renderHosts(frame: MirrorFrame): string {
  const { config, layout, timeline, theme, atMs } = frame
  const { home, mirror, unit } = layout
  const here = presenceAt(config, atMs)
  const homeLandings = timeline.commits.map((commit) => commit.homeAtMs)
  const mirrorLandings = timeline.commits.map((commit) => commit.mirrorAtMs)
  const box = ({ panel, radius }: HostLayout): string =>
    `x="${panel.x.toFixed(1)}" y="${panel.y.toFixed(1)}" width="${panel.w.toFixed(1)}" height="${panel.h.toFixed(1)}" rx="${radius.toFixed(1)}"`
  const dash = here < 1 ? `stroke-dasharray="${(5 * unit).toFixed(1)} ${(5 * unit * (1 - here)).toFixed(1)}"` : ''
  return `<defs><clipPath id="mr-home"><rect ${box(home)}/></clipPath><clipPath id="mr-copy"><rect ${box(mirror)}/></clipPath></defs>
    <rect ${box(home)} fill="${theme.surface}"/>
    ${renderHistory(home, homeLandings, { dot: theme.accent, line: theme.accent, clip: 'mr-home', opacity: 1 }, atMs)}
    <rect ${box(home)} fill="none" stroke="${theme.accent}" stroke-width="${(2.2 * unit).toFixed(1)}"/>
    ${renderRings(home, homeLandings, theme.accent, atMs)}
    <rect ${box(mirror)} fill="${theme.surface}" opacity="${here.toFixed(2)}"/>
    ${renderHistory(mirror, mirrorLandings, { dot: theme.text.muted, line: theme.text.faint, clip: 'mr-copy', opacity: here }, atMs)}
    <rect ${box(mirror)} fill="none" stroke="${here > 0.5 ? theme.text.muted : theme.text.faint}" stroke-width="${(1.8 * unit).toFixed(1)}" ${dash}/>
    ${renderRings(mirror, mirrorLandings, theme.text.muted, atMs)}`
}

/**
 * Where the copy of a commit is between the two hosts.
 *
 * @param commit - The commit being copied.
 * @param index - Which commit of the loop it is, the first being 0.
 * @param layout - Where everything sits.
 * @param atMs - Offset from the start of the loop, while the copy is under way.
 * @returns The point.
 */
function copyAt(commit: Commit, index: number, layout: MirrorLayout, atMs: number): Point {
  const { copyWire, mirror } = layout
  if (commit.resumeAtMs === null) {
    return travelAt(copyWire, mirror, index, progress(atMs, commit.copyAtMs, COPY_MS))
  }
  const waitAt = WAIT_AT - WAIT_STEP * commit.ahead
  if (atMs < commit.resumeAtMs) {
    return wireAt(copyWire, waitAt * easeOut(progress(atMs, commit.copyAtMs, QUEUE_MS)))
  }
  const t = progress(atMs, commit.resumeAtMs, commit.mirrorAtMs - commit.resumeAtMs)
  return t < 0.6
    ? wireAt(copyWire, lerp(waitAt, 1, t / 0.6))
    : { x: lerp(copyWire.to.x, laneOf(mirror, index), (t - 0.6) / 0.4), y: mirror.topY }
}

/**
 * Draw the commits between the machine, the home and the copy. One that waits beats until it can go on.
 *
 * @param frame - The instant being drawn.
 * @returns SVG markup.
 */
export function renderTravellers(frame: MirrorFrame): string {
  const { layout, timeline, theme, atMs } = frame
  return timeline.commits
    .map((commit, index) => {
      const marks: string[] = []
      if (atMs >= commit.pushAtMs && atMs < commit.homeAtMs) {
        const at = travelAt(layout.pushWire, layout.home, index, progress(atMs, commit.pushAtMs, PUSH_MS))
        marks.push(dot(at, layout.home.dot, theme.accent))
      }
      if (atMs >= commit.copyAtMs && atMs < commit.mirrorAtMs) {
        const waits = commit.resumeAtMs !== null && atMs >= commit.copyAtMs + QUEUE_MS && atMs < commit.resumeAtMs
        const beat = waits ? 1 + 0.16 * sin((2 * PI * (atMs - commit.copyAtMs - QUEUE_MS)) / 700) : 1
        marks.push(dot(copyAt(commit, index, layout, atMs), layout.mirror.dot * beat, theme.accent))
      }
      return marks.join('')
    })
    .join('')
}
