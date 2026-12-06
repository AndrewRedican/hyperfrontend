import type { AnvilConfig } from '../models/anvil'
import type { MediaTheme } from '../models/theme'
import type { AnvilLayout } from './layout'
import type { AnvilTimeline, Piece } from './timeline'
import { cos, PI, round, sin } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { easeOut, progress } from '../lib/motion'
import { anvilPath, outlinePath } from './layout'
import { flashAt, hammerAt, recoilAt, SPARK_MS } from './timeline'

/** One spark of a strike. */
interface Spark {
  /** Which end of the bar it leaves from: -1 for the left, 1 for the right. */
  side: number
  /** The angle it leaves at, in degrees above the face. */
  angle: number
  /** How far it flies, before scaling. */
  reach: number
}

/** The sparks every strike throws; each strike turns them a little so no two strikes look stamped. */
const SPARKS: readonly Spark[] = [
  { side: -1, angle: 18, reach: 34 },
  { side: -1, angle: 47, reach: 42 },
  { side: -1, angle: 74, reach: 27 },
  { side: 1, angle: 24, reach: 40 },
  { side: 1, angle: 52, reach: 30 },
  { side: 1, angle: 70, reach: 38 },
]

/** How far the sparks of each strike are turned from the strike before, in degrees. */
const SPARK_TURN = 7

/** How far a spark falls over its flight, before scaling. */
const SPARK_FALL_PX = 14

/** Everything the render helpers need at one instant. */
export interface AnvilFrame {
  /** The pieces as the scene configured them. */
  config: AnvilConfig
  /** Where everything sits. */
  layout: AnvilLayout
  /** Every moment of the stage. */
  timeline: AnvilTimeline
  /** The visual tokens this variant is drawn with. */
  theme: MediaTheme
  /** Offset from the start of the loop. */
  atMs: number
}

/**
 * Draw the floor: one rule across the frame that thins out towards both edges.
 *
 * @param frame - The instant being drawn.
 * @returns SVG markup.
 */
export function renderFloor(frame: AnvilFrame): string {
  const { layout, theme } = frame
  const width = 640 * layout.unit
  const stops = [
    [0, 0],
    [0.14, 1],
    [0.86, 1],
    [1, 0],
  ]
    .map(([offset, opacity]) => `<stop offset="${offset}" stop-color="${theme.text.faint}" stop-opacity="${opacity}"/>`)
    .join('')
  return `<defs><linearGradient id="av-floor" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${width.toFixed(1)}" y2="0">${stops}</linearGradient></defs>
    <line x1="0" y1="${layout.floorY.toFixed(1)}" x2="${width.toFixed(1)}" y2="${layout.floorY.toFixed(1)}" stroke="url(#av-floor)" stroke-width="${(1.5 * layout.unit).toFixed(1)}" opacity="0.7"/>`
}

/**
 * Draw the anvil, pressed down by a strike and ringing back, with the strike's light along its face.
 *
 * @param frame - The instant being drawn.
 * @returns SVG markup.
 */
export function renderAnvil(frame: AnvilFrame): string {
  const { layout, timeline, theme, atMs } = frame
  const { unit, grid } = layout
  const sink = recoilAt(layout, timeline, atMs)
  const flash = flashAt(timeline, atMs)
  const d = anvilPath(layout, sink)
  const faceY = (layout.faceY + sink).toFixed(1)
  const face = `x1="${(layout.anvilX - 12 * grid).toFixed(1)}" y1="${faceY}" x2="${(layout.anvilX + 12 * grid).toFixed(1)}" y2="${faceY}" stroke-linecap="round"`
  return `<path d="${d}" fill="${theme.surfaceRaised}" stroke="${theme.accent}" stroke-width="${(2 * unit).toFixed(1)}" stroke-linejoin="round"/>
    <path d="${d}" fill="${theme.tones.warning}" opacity="${(0.16 * flash).toFixed(3)}"/>
    <line ${face} stroke="${theme.tones.warning}" stroke-width="${(3 * unit).toFixed(1)}" opacity="${flash.toFixed(3)}"/>`
}

/**
 * Draw one piece: a raw silhouette in outline, or a bar filled in.
 *
 * A raw piece is hollow and drawn in the plain tone, as something that is
 * not the package's. A bar is the package mark's filled piece: solid, the
 * warning tone while it is hot and the accent once it has cooled, with the
 * strike's white on it for an instant. A raw piece under the hammer gives in
 * height and spreads a little, so the strike presses it and does not swap it.
 *
 * @param piece - The piece at this instant.
 * @param frame - The instant being drawn.
 * @returns SVG markup.
 */
export function renderPiece(piece: Piece, frame: AnvilFrame): string {
  const { layout, theme } = frame
  const x = piece.at.x.toFixed(1)
  if (!piece.struck) {
    const spread = 1 + 0.35 * (1 - piece.squash)
    const pressed = piece.squash < 1 ? ` scale(${spread.toFixed(3)} ${piece.squash.toFixed(3)})` : ''
    return `<path d="${outlinePath(piece.outline, layout.unit)}" transform="translate(${x} ${piece.at.y.toFixed(1)})${pressed}" fill="${theme.surfaceRaised}" stroke="${theme.text.plain}" stroke-width="${(2 * layout.unit).toFixed(1)}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`
  }
  const box = `x="${(piece.at.x - layout.barW / 2).toFixed(1)}" y="${(piece.at.y - layout.barH).toFixed(1)}" width="${layout.barW.toFixed(1)}" height="${layout.barH.toFixed(1)}" rx="${layout.barR.toFixed(1)}"`
  const fill = `color-mix(in oklab, ${theme.tones.warning} ${round(piece.heat * 100)}%, ${theme.accent})`
  const white = piece.flash > 0 ? `<rect ${box} fill="${theme.text.strong}" opacity="${(0.85 * piece.flash).toFixed(3)}"/>` : ''
  return `<rect ${box} style="fill: ${fill}"/>${white}`
}

/**
 * Draw the hammer: a head on a rod that runs up out of the frame.
 *
 * @param frame - The instant being drawn.
 * @returns SVG markup.
 */
export function renderHammer(frame: AnvilFrame): string {
  const { layout, timeline, theme, atMs } = frame
  const { unit } = layout
  const faceY = hammerAt(layout, timeline, atMs)
  const top = faceY - layout.headH
  const stroke = `stroke="${theme.text.muted}" stroke-width="${(2 * unit).toFixed(1)}" stroke-linejoin="round"`
  const rod = `<rect x="${(layout.restX - layout.rodW / 2).toFixed(1)}" y="${(-10 * unit).toFixed(1)}" width="${layout.rodW.toFixed(1)}" height="${(top + 10 * unit).toFixed(1)}" fill="${theme.surface}" ${stroke}/>`
  const head = `<rect x="${(layout.restX - layout.headW / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${layout.headW.toFixed(1)}" height="${layout.headH.toFixed(1)}" rx="${(5 * unit).toFixed(1)}" fill="${theme.surfaceRaised}" ${stroke}/>`
  return `${rod}${head}`
}

/**
 * Draw the sparks of every strike still in flight.
 *
 * Each spark leaves an upper corner of the bar, flies out fast and slows,
 * sags as it goes and thins to nothing.
 *
 * @param frame - The instant being drawn.
 * @returns SVG markup.
 */
export function renderSparks(frame: AnvilFrame): string {
  const { layout, timeline, theme, atMs } = frame
  const { unit } = layout
  return timeline.strikes
    .map((strike, index) => {
      if (atMs < strike || atMs >= strike + SPARK_MS) {
        return ''
      }
      const flown = progress(atMs, strike, SPARK_MS)
      const out = easeOut(flown)
      return SPARKS.map((spark) => {
        const angle = ((spark.angle + (index % 3) * SPARK_TURN * spark.side) * PI) / 180
        const dx = spark.side * cos(angle)
        const dy = -sin(angle)
        const fromX = layout.restX + (spark.side * layout.barW) / 2
        const fromY = layout.faceY - layout.barH
        const head = (6 + spark.reach * out) * unit
        const tail = head - (3 + 9 * (1 - flown)) * unit
        const fall = SPARK_FALL_PX * unit * flown * flown
        return `<line x1="${(fromX + dx * tail).toFixed(1)}" y1="${(fromY + dy * tail + fall).toFixed(1)}" x2="${(fromX + dx * head).toFixed(1)}" y2="${(fromY + dy * head + fall).toFixed(1)}" stroke="${theme.tones.warning}" stroke-width="${(1.8 * unit).toFixed(1)}" stroke-linecap="round" opacity="${(1 - flown * flown).toFixed(3)}"/>`
      }).join('')
    })
    .join('')
}
