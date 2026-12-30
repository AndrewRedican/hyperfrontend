import type { LayersConfig } from '../models/layers'
import type { MediaProfile } from '../models/profile'
import type { Stage } from '../models/stage'
import type { MediaTheme } from '../models/theme'
import type { FigureMetrics } from '../stage/figure'
import { escapeHtml } from '../lib/escape-html'
import { defineStage } from '../stage/define-stage'
import { figureMetrics, figureStyles } from '../stage/figure'

/** A rectangle in figure coordinates. */
interface Box {
  /** Left edge. */
  x: number
  /** Top edge. */
  y: number
  /** Width. */
  w: number
  /** Height. */
  h: number
}

/** Where everything in the figure sits. */
interface LayersLayout {
  /** The process, drawn by the runner. */
  process: Box
  /** The listener, inside the process. */
  listener: Box
  /** One pane per step, inside the listener. */
  panes: readonly Box[]
  /** Height of the lane a request travels in on. */
  inY: number
  /** Height of the lane a response travels out on. */
  outY: number
  /** Radius of the turn from one lane to the other. */
  turnR: number
  /** Half the height of an opening in a wall. */
  doorHalf: number
  /** Horizontal position of the request and the response outside the process. */
  tokenX: number
  /** Horizontal position of the check on the way in and the timer on the way out. */
  gateX: number
  /** The box the exit codes stack in. */
  slot: Box
}

/** Radius of a request or a response. */
const TOKEN_R = 8

/** Height of one exit code's cell. */
const CELL_H = 26

/** Gap between two exit code cells. */
const CELL_GAP = 5

/**
 * Lay the figure out for one profile.
 *
 * The lanes enter and leave on the left, as they do in the package's
 * animation, so the request and the response sit outside the process on
 * that side. The exit codes hang off the right wall, where the runner reports
 * to whatever supervises it. The listener nests inside the process with a
 * strip left over at the foot for the schedules, and the steps sit at the
 * listener's far end, where the lanes turn.
 *
 * @param config - The layers as the scene configured them.
 * @param profile - The presentation target being composed for.
 * @returns Every position the renderer needs.
 */
function layersLayout(config: LayersConfig, profile: MediaProfile): LayersLayout {
  const top = 26
  const bottom = profile.height - 26
  const process: Box = { x: 96, y: top, w: 514, h: bottom - top }
  const listener: Box = { x: process.x + 34, y: process.y + 70, w: process.w - 62, h: process.h - 120 }
  const inY = listener.y + 82
  const outY = inY + 86
  const paneW = 68
  const paneGap = 8
  const count = config.steps.length
  const panesRight = listener.x + listener.w - 14
  const panes = config.steps.map((_, index) => ({
    x: panesRight - (count - index) * paneW - (count - 1 - index) * paneGap,
    y: listener.y + 36,
    w: paneW,
    h: listener.h - 70,
  }))
  const slotH = config.exitCodes.length * CELL_H + (config.exitCodes.length - 1) * CELL_GAP + 12
  return {
    process,
    listener,
    panes,
    inY,
    outY,
    turnR: (outY - inY) / 2,
    doorHalf: 13,
    tokenX: 48,
    gateX: listener.x + 56,
    slot: { x: process.x + process.w + 30, y: (inY + outY) / 2 - slotH / 2, w: 44, h: slotH },
  }
}

/**
 * The outline of a box with an opening in its left wall at each lane.
 *
 * @param box - The box being outlined.
 * @param r - Corner radius.
 * @param layout - Where the lanes run.
 * @returns The `d` of the wall: the long run from below the way out round to above the way in, then the short run between the two openings.
 */
function wallPath(box: Box, r: number, layout: LayersLayout): string {
  const { x, y, w, h } = box
  const { inY, outY, doorHalf } = layout
  const long = `M ${x} ${outY + doorHalf} L ${x} ${y + h - r} Q ${x} ${y + h} ${x + r} ${y + h} L ${x + w - r} ${y + h} Q ${x + w} ${y + h} ${x + w} ${y + h - r} L ${x + w} ${y + r} Q ${x + w} ${y} ${x + w - r} ${y} L ${x + r} ${y} Q ${x} ${y} ${x} ${y + r} L ${x} ${inY - doorHalf}`
  const short = `M ${x} ${inY + doorHalf} L ${x} ${outY - doorHalf}`
  return `${long} ${short}`
}

/**
 * Draw a layer's corner label: its name in capitals and the function that builds it.
 *
 * @param box - The layer's box.
 * @param name - What the layer is.
 * @param api - The function that builds it.
 * @returns SVG markup.
 */
function renderCorner(box: Box, name: string, api: string): string {
  const x = box.x + 22
  const y = box.y + 28
  return `<text class="fig-caps" x="${x}" y="${y}">${escapeHtml(name)}</text>
    <text class="fig-mono fig-mono--accent" x="${x}" y="${y + 17}">${escapeHtml(api)}</text>`
}

/**
 * Draw the boot checks, each a ticked badge, in the runner's header.
 *
 * @param config - The layers as the scene configured them.
 * @param layout - Where everything sits.
 * @param theme - The visual tokens this variant is drawn with.
 * @param metrics - The measurements this profile is drawn at.
 * @returns SVG markup.
 */
function renderBootChecks(config: LayersConfig, layout: LayersLayout, theme: MediaTheme, metrics: FigureMetrics): string {
  const y = layout.process.y + 36
  const right = layout.process.x + layout.process.w - 22
  const charW = metrics.notePx * 0.56
  const widths = config.bootChecks.map((check) => check.length * charW + 34)
  let x = right - widths.reduce((sum, width) => sum + width + 8, -8)
  const badges = config.bootChecks
    .map((check, index) => {
      const width = widths[index] ?? 0
      const badge = `<rect x="${x.toFixed(1)}" y="${y - 12}" width="${width.toFixed(1)}" height="24" rx="12" fill="${theme.surfaceRaised}" stroke="${theme.border}" stroke-width="1.2"/>
        <path d="M ${(x + 11).toFixed(1)} ${y} l 3.5 3.5 l 6.5 -7" fill="none" stroke="${theme.tones.success}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <text class="fig-note" x="${(x + 27).toFixed(1)}" y="${y + 4}">${escapeHtml(check)}</text>`
      x += width + 8
      return badge
    })
    .join('')
  const first = right - widths.reduce((sum, width) => sum + width + 8, -8)
  return `<text class="fig-faint" x="${(first - 10).toFixed(1)}" y="${y + 4}" text-anchor="end">${escapeHtml(config.bootCaption)}</text>${badges}`
}

/**
 * Draw the two lanes, the turn in every pane and the chevrons that say which way each lane runs.
 *
 * The turn in the last pane is solid because every request that reaches it
 * is answered there. The others are dashed: any step may answer, and the
 * turn it would answer through is drawn whether or not anything takes it.
 *
 * @param layout - Where everything sits.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderLanes(layout: LayersLayout, theme: MediaTheme): string {
  const { inY, outY, turnR, panes } = layout
  const last = panes[panes.length - 1]
  if (last === undefined) {
    return ''
  }
  const stroke = `fill="none" stroke="${theme.text.faint}" stroke-width="1.6" stroke-linecap="round"`
  const turnX = (pane: Box): number => pane.x + pane.w / 2 - turnR / 2
  const end = turnX(last)
  const lanes = [inY, outY].map((y) => `<line x1="${layout.tokenX + TOKEN_R + 8}" y1="${y}" x2="${end}" y2="${y}" ${stroke}/>`).join('')
  const turns = panes
    .map((pane) => {
      const x = turnX(pane)
      const dash = pane === last ? '' : ' stroke-dasharray="2.5 4.5"'
      return `<path d="M ${x} ${inY} A ${turnR} ${turnR} 0 0 1 ${x} ${outY}" ${stroke}${dash}/>`
    })
    .join('')
  const chevron = (x: number, y: number, turn: number): string =>
    `<path d="M -3 -4.5 L 2.5 0 L -3 4.5" ${stroke} stroke-linejoin="round" transform="translate(${x} ${y}) rotate(${turn})"/>`
  const midX = (layout.process.x + layout.listener.x) / 2
  return `${lanes}${turns}${chevron(midX, inY, 0)}${chevron(midX, outY, 180)}`
}

/**
 * Draw the steps as panes, each labelled at its top.
 *
 * @param config - The layers as the scene configured them.
 * @param layout - Where everything sits.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderPanes(config: LayersConfig, layout: LayersLayout, theme: MediaTheme): string {
  const panes = layout.panes
    .map((pane, index) => {
      const box = `x="${pane.x}" y="${pane.y}" width="${pane.w}" height="${pane.h}" rx="11"`
      return `<rect ${box} fill="${theme.surfaceRaised}"/>
        <rect ${box} fill="${theme.accent}" opacity="0.07"/>
        <rect ${box} fill="none" stroke="${theme.accent}" stroke-width="1.4" opacity="0.55"/>
        <text class="fig-mono fig-mono--strong" x="${pane.x + pane.w / 2}" y="${pane.y + 22}" text-anchor="middle">${escapeHtml(config.steps[index] ?? '')}</text>`
    })
    .join('')
  const first = layout.panes[0]
  const last = layout.panes[layout.panes.length - 1]
  if (first === undefined || last === undefined) {
    return panes
  }
  const captionY = first.y + first.h + 20
  return `${panes}<text class="fig-caps" x="${(first.x + last.x + last.w) / 2}" y="${captionY}" text-anchor="middle">${escapeHtml(config.stepsCaption)}</text>`
}

/**
 * Draw the check on the way in and the timer on the way out, each with its note.
 *
 * The check is a diamond on the lane in, with a dashed path bending back from
 * it to a cross: some requests are answered there and never reach a step. The
 * timer is an hourglass on the lane out: every wait while the response is
 * written has a limit.
 *
 * @param config - The layers as the scene configured them.
 * @param layout - Where everything sits.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderGates(config: LayersConfig, layout: LayersLayout, theme: MediaTheme): string {
  const { gateX: x, inY, outY } = layout
  const d = 9
  const diamond = `<path d="M ${x} ${inY - d} L ${x + d} ${inY} L ${x} ${inY + d} L ${x - d} ${inY} Z" fill="${theme.surfaceRaised}" stroke="${theme.tones.warning}" stroke-width="1.8" stroke-linejoin="round"/>`
  const back = `<path d="M ${x} ${inY + d + 2} C ${x} ${inY + 30}, ${x - 26} ${inY + 30}, ${x - 34} ${inY + 30}" fill="none" stroke="${theme.tones.warning}" stroke-width="1.5" stroke-dasharray="3 3.5" stroke-linecap="round"/>`
  const cx = x - 42
  const cy = inY + 30
  const cross = `<path d="M ${cx - 4} ${cy - 4} L ${cx + 4} ${cy + 4} M ${cx + 4} ${cy - 4} L ${cx - 4} ${cy + 4}" stroke="${theme.tones.warning}" stroke-width="2" stroke-linecap="round"/>`
  const h = 10
  const w = 7
  const glass = `<g transform="translate(${x} ${outY})">
      <rect x="${-w - 4}" y="${-h - 3}" width="${2 * w + 8}" height="${2 * h + 6}" rx="5" fill="${theme.surfaceRaised}" stroke="${theme.border}" stroke-width="1.2"/>
      <path d="M ${-w} ${-h} L ${w} ${-h} L 0 0 Z M ${-w} ${h} L ${w} ${h} L 0 0 Z" fill="none" stroke="${theme.text.muted}" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M ${-w + 3.5} ${h - 1} L ${w - 3.5} ${h - 1} L 0 ${h - 5} Z" fill="${theme.text.muted}"/>
    </g>`
  const notes = `<text class="fig-note" x="${x + 18}" y="${inY - 12}">${escapeHtml(config.refusalNote)}</text>
    <text class="fig-note" x="${x + 18}" y="${outY + 24}">${escapeHtml(config.boundNote)}</text>`
  return `${back}${cross}${diamond}${glass}${notes}`
}

/**
 * Draw the request entering the process and the response leaving it.
 *
 * A request is a ring with nothing in it; the response is the same ring
 * filled, as in the package's animation.
 *
 * @param config - The layers as the scene configured them.
 * @param layout - Where everything sits.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderTokens(config: LayersConfig, layout: LayersLayout, theme: MediaTheme): string {
  const { tokenX: x, inY, outY } = layout
  return `<circle cx="${x}" cy="${inY}" r="${TOKEN_R}" fill="${theme.surfaceRaised}" stroke="${theme.accent}" stroke-width="2.4"/>
    <circle cx="${x}" cy="${outY}" r="${TOKEN_R}" fill="${theme.accent}" stroke="${theme.accent}" stroke-width="2.4"/>
    <text class="fig-note" x="${x}" y="${inY - TOKEN_R - 10}" text-anchor="middle">${escapeHtml(config.request)}</text>
    <text class="fig-note" x="${x}" y="${outY + TOKEN_R + 19}" text-anchor="middle">${escapeHtml(config.response)}</text>`
}

/**
 * Draw the schedules: a clock in the strip between the listener and the foot of the process.
 *
 * @param config - The layers as the scene configured them.
 * @param layout - Where everything sits.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderSchedules(config: LayersConfig, layout: LayersLayout, theme: MediaTheme): string {
  const x = layout.listener.x + 10
  const y = (layout.listener.y + layout.listener.h + layout.process.y + layout.process.h) / 2
  const r = 9
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="${theme.surfaceRaised}" stroke="${theme.text.muted}" stroke-width="1.5"/>
    <path d="M ${x} ${y - 5.5} L ${x} ${y} L ${x + 4} ${y + 2.5}" fill="none" stroke="${theme.text.muted}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <text class="fig-plain" x="${x + r + 9}" y="${y + 4.5}">${escapeHtml(config.schedules)}</text>`
}

/**
 * Draw the exit codes, stacked in a slot hung off the process by a wire.
 *
 * @param config - The layers as the scene configured them.
 * @param layout - Where everything sits.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderExit(config: LayersConfig, layout: LayersLayout, theme: MediaTheme): string {
  const { slot, process } = layout
  const wireY = slot.y + slot.h / 2
  const wire = `<line x1="${process.x + process.w}" y1="${wireY}" x2="${slot.x}" y2="${wireY}" stroke="${theme.text.faint}" stroke-width="1.5" stroke-dasharray="2.5 4.5" stroke-linecap="round"/>`
  const frame = `<rect x="${slot.x}" y="${slot.y}" width="${slot.w}" height="${slot.h}" rx="10" fill="${theme.surface}" stroke="${theme.text.faint}" stroke-width="1.4" stroke-dasharray="4 3.5"/>`
  const cells = config.exitCodes
    .map((exit, index) => {
      const y = slot.y + 6 + index * (CELL_H + CELL_GAP)
      const tone = theme.tones[exit.tone]
      return `<rect x="${slot.x + 6}" y="${y}" width="${slot.w - 12}" height="${CELL_H}" rx="6" fill="${theme.surfaceRaised}" stroke="${tone}" stroke-width="1.6"/>
        <text class="ly-code" x="${slot.x + slot.w / 2}" y="${y + CELL_H / 2}" text-anchor="middle" dominant-baseline="central" fill="${tone}">${escapeHtml(exit.code)}</text>
        <text class="fig-note" x="${slot.x + slot.w + 12}" y="${y + CELL_H / 2 + 4}">${escapeHtml(exit.note)}</text>`
    })
    .join('')
  const caption = `<text class="fig-caps" x="${slot.x + slot.w / 2}" y="${slot.y - 12}" text-anchor="middle">${escapeHtml(config.exitCaption)}</text>`
  return `${wire}${frame}${cells}${caption}`
}

/**
 * Build the stylesheet for the figure, with its theme resolved into it.
 *
 * @param _config - The layers as the scene configured them.
 * @param profile - The presentation target being composed for.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns CSS for this figure.
 */
function layersStyles(_config: LayersConfig, profile: MediaProfile, theme: MediaTheme): string {
  const metrics = figureMetrics(profile)
  return `
${figureStyles(theme, metrics)}
.ly-code { font-family: ${theme.fonts.mono}; font-size: ${metrics.monoPx}px; font-weight: 700; }
`
}

/**
 * The three layers of a service, one inside the next.
 *
 * The process is the outer wall, drawn the way the package's animation draws
 * it: two openings on the left, a request entering as an empty ring and a
 * response leaving as a filled one. Inside it the listener is a second wall
 * with the same two openings, and inside that the steps are panes the lanes
 * turn in. What the runner adds sits in the process but outside the listener:
 * the checks it makes at boot, the schedules, and the exit codes hung off its
 * right wall. What the listener adds sits on its lanes: a check on the way in
 * that can turn a request away, and a timer on the way out. Nothing moves.
 */
export const layersStage: Stage<LayersConfig> = defineStage<LayersConfig>({
  id: 'layers',

  styles: layersStyles,

  durationMs(): number {
    return 0
  },

  frame({ config, profile, theme }): string {
    const metrics = figureMetrics(profile)
    const layout = layersLayout(config, profile)
    const { process, listener } = layout
    const wall = (box: Box, r: number, fill: string, opacity: number): string =>
      `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${r}" fill="${fill}" opacity="${opacity}"/>
      <path d="${wallPath(box, r, layout)}" fill="none" stroke="${theme.border}" stroke-width="1.8" stroke-linecap="round"/>`
    return `<div class="fig-frame">
      <svg class="fig-svg" viewBox="0 0 ${profile.width} ${profile.height}" width="${profile.width}" height="${profile.height}" aria-hidden="true">
        ${wall(process, 18, theme.surface, 0.55)}
        ${renderCorner(process, config.runner.name, config.runner.api)}
        ${renderBootChecks(config, layout, theme, metrics)}
        ${wall(listener, 14, theme.surface, 1)}
        ${renderCorner(listener, config.listener.name, config.listener.api)}
        ${renderPanes(config, layout, theme)}
        ${renderLanes(layout, theme)}
        ${renderGates(config, layout, theme)}
        ${renderTokens(config, layout, theme)}
        ${renderSchedules(config, layout, theme)}
        ${renderExit(config, layout, theme)}
      </svg>
    </div>`
  },
})
