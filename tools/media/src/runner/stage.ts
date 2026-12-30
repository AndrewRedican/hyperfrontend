import type { MediaProfile } from '../models/profile'
import type { RunnerConfig } from '../models/runner'
import type { Stage } from '../models/stage'
import type { MediaTheme } from '../models/theme'
import { escapeHtml } from '../lib/escape-html'
import { defineStage } from '../stage/define-stage'
import { figureMetrics, figureStyles } from '../stage/figure'

/** Margin between the outline and the edge of the image. */
const MARGIN_PX = 12

/** Corner radius of the outline. */
const RADIUS_PX = 18

/** Left edge of everything inside the outline. */
const LEFT_PX = 40

/** Height of the process's timeline. */
const LINE_Y = 104

/** Height of the zoomed stop's axis. */
const ZOOM_Y = 240

/** Height of one bar of the stop. */
const BAR_H = 26

/** Distance between the tops of two bars. */
const BAR_PITCH = 32

/** Height of a badge or a code cell. */
const CHIP_H = 24

/** Distance between the tops of two deployment-check badges. */
const CHECK_PITCH = 28

/** A horizontal span. */
interface Span {
  /** Left edge. */
  x: number
  /** Width. */
  w: number
}

/** Where each part of the process's timeline sits, left to right. */
interface RunnerLayout {
  /** Width of the deployment-check badges. */
  checkW: number
  /** Top of the first deployment-check badge. */
  checksY: number
  /** The start function's pane. */
  start: Span
  /** Where the started line is printed. */
  startedX: number
  /** Where the stop begins. */
  stopX: number
  /** Where the process ends and the exit code is read. */
  exitX: number
  /** Right edge of the zoomed stop's longest bar. */
  zoomRight: number
}

/**
 * Lay the figure out for one profile.
 *
 * @param config - What the scene configured.
 * @param profile - The presentation target being composed for.
 * @returns Every position the renderer needs.
 */
function runnerLayout(config: RunnerConfig, profile: MediaProfile): RunnerLayout {
  const right = profile.width - MARGIN_PX - 28
  const checksY = LINE_Y - (config.checks.length * CHECK_PITCH - (CHECK_PITCH - CHIP_H)) / 2
  return {
    checkW: 108,
    checksY,
    start: { x: LEFT_PX + 140, w: 92 },
    startedX: LEFT_PX + 262,
    stopX: LEFT_PX + 470,
    exitX: right - 26,
    zoomRight: right,
  }
}

/**
 * Draw a lightning bolt, the mark of a cause to stop.
 *
 * @param x - Centre of the bolt.
 * @param y - Centre of the bolt.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderBolt(x: number, y: number, theme: MediaTheme): string {
  return `<path d="M ${x + 2} ${y - 11} L ${x - 5} ${y + 1} L ${x} ${y + 1} L ${x - 2} ${y + 11} L ${x + 5} ${y - 1} L ${x} ${y - 1} Z" fill="${theme.tones.warning}" stroke="${theme.tones.warning}" stroke-width="1" stroke-linejoin="round"/>`
}

/**
 * Draw an exit code in its cell.
 *
 * @param code - The exit code, as printed.
 * @param x - Centre of the cell.
 * @param y - Top of the cell.
 * @param tone - The tone the cell is drawn in.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderCode(code: string, x: number, y: number, tone: string, theme: MediaTheme): string {
  return `<rect x="${x - 18}" y="${y}" width="36" height="${CHIP_H}" rx="6" fill="${theme.surfaceRaised}" stroke="${tone}" stroke-width="1.6"/>
    <text class="rn-code" x="${x}" y="${y + CHIP_H / 2}" text-anchor="middle" dominant-baseline="central" fill="${tone}">${escapeHtml(code)}</text>`
}

/**
 * Draw the process's timeline: the deployment checks, the start function, the
 * started line, the running span, the cause to stop, the stop and the exit
 * code, with the two early exits hanging below the parts that cause them.
 *
 * @param config - What the scene configured.
 * @param layout - Where everything sits.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderTimeline(config: RunnerConfig, layout: RunnerLayout, theme: MediaTheme): string {
  const y = LINE_Y
  const checksRight = LEFT_PX + layout.checkW
  const badges = config.checks
    .map((check, index) => {
      const top = layout.checksY + index * CHECK_PITCH
      return `<rect x="${LEFT_PX}" y="${top}" width="${layout.checkW}" height="${CHIP_H}" rx="12" fill="${theme.surfaceRaised}" stroke="${theme.border}" stroke-width="1.2"/>
        <path d="M ${LEFT_PX + 11} ${top + 12} l 3.5 3.5 l 6.5 -7" fill="none" stroke="${theme.tones.success}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <text class="fig-note" x="${LEFT_PX + 27}" y="${top + 16}">${escapeHtml(check)}</text>`
    })
    .join('')
  const caption = `<text class="fig-caps" x="${LEFT_PX}" y="${layout.checksY - 12}">${escapeHtml(config.checksCaption)}</text>`
  const { start } = layout
  const line = (x1: number, x2: number, extra = ''): string =>
    `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${theme.text.faint}" stroke-width="1.6" stroke-linecap="round"${extra}/>`
  const startPane = `<rect x="${start.x}" y="${y - 18}" width="${start.w}" height="36" rx="10" fill="${theme.surfaceRaised}" stroke="${theme.accent}" stroke-width="1.4"/>
    <text class="fig-mono fig-mono--strong" x="${start.x + start.w / 2}" y="${y + 4}" text-anchor="middle">${escapeHtml(config.start)}</text>`
  const started = `<circle cx="${layout.startedX}" cy="${y}" r="5" fill="${theme.accent}"/>
    <text class="fig-mono fig-mono--accent" x="${layout.startedX}" y="${y - 14}" text-anchor="middle">${escapeHtml(config.started)}</text>`
  const running = `<line x1="${layout.startedX}" y1="${y}" x2="${layout.stopX}" y2="${y}" stroke="${theme.accent}" stroke-width="3" stroke-linecap="round" opacity="0.55"/>
    <text class="fig-plain" x="${(layout.startedX + layout.stopX) / 2}" y="${y + 26}" text-anchor="middle">${escapeHtml(config.running)}</text>`
  const cause = `${renderBolt(layout.stopX, y, theme)}
    <text class="fig-note" x="${layout.stopX}" y="${y - 20}" text-anchor="middle">${escapeHtml(config.causes)}</text>`
  const stopping = `<line x1="${layout.stopX + 10}" y1="${y}" x2="${layout.exitX - 26}" y2="${y}" stroke="${theme.tones.warning}" stroke-width="3" stroke-linecap="round" opacity="0.55"/>
    <text class="fig-plain" x="${(layout.stopX + layout.exitX) / 2}" y="${y + 26}" text-anchor="middle">${escapeHtml(config.stopping)}</text>`
  const exitCaption = `<text class="fig-caps" x="${layout.exitX}" y="${y - 22}" text-anchor="middle">${escapeHtml(config.exitCaption)}</text>`
  const clean = renderCode(config.exits.clean, layout.exitX, y - CHIP_H / 2, theme.tones.success, theme)
  // why: the two early exits hang below what causes them, so a reader sees that a bad deployment never reaches the start function and a failed start never reaches running
  const dropY = y + 58
  const bootX = LEFT_PX + layout.checkW / 2
  const startX = start.x + start.w / 2
  const drop = (x: number, from: number): string =>
    `<line x1="${x}" y1="${from}" x2="${x}" y2="${dropY - 4}" stroke="${theme.text.faint}" stroke-width="1.4" stroke-dasharray="3 4" stroke-linecap="round"/>`
  const checksBottom = layout.checksY + config.checks.length * CHECK_PITCH - (CHECK_PITCH - CHIP_H)
  const early = `${drop(bootX, checksBottom + 4)}${renderCode(config.exits.boot, bootX, dropY, theme.tones.warning, theme)}
    ${drop(startX, y + 22)}${renderCode(config.exits.start, startX, dropY, theme.tones.danger, theme)}`
  return `${caption}${badges}${line(checksRight + 6, start.x - 6)}${startPane}${line(start.x + start.w + 6, layout.startedX)}${running}${started}${cause}${stopping}${line(layout.exitX - 26, layout.exitX - 20)}${exitCaption}${clean}${early}`
}

/**
 * Draw the stop again, zoomed to the full width: one bar for each timeout,
 * all starting where the stop begins, so their order is the figure.
 *
 * @param config - What the scene configured.
 * @param layout - Where everything sits.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderZoom(config: RunnerConfig, layout: RunnerLayout, theme: MediaTheme): string {
  const width = layout.zoomRight - LEFT_PX
  const axis = `<line x1="${LEFT_PX}" y1="${ZOOM_Y - 10}" x2="${LEFT_PX}" y2="${ZOOM_Y + 6 + (config.bars.length - 1) * BAR_PITCH + BAR_H}" stroke="${theme.tones.warning}" stroke-width="2" stroke-linecap="round"/>
    ${renderBolt(LEFT_PX, ZOOM_Y - 22, theme)}
    <text class="fig-note" x="${LEFT_PX + 14}" y="${ZOOM_Y - 18}">${escapeHtml(config.stopNote)}</text>`
  const bars = config.bars
    .map((bar, index) => {
      const top = ZOOM_Y + 6 + index * BAR_PITCH
      const x = LEFT_PX + 2 + (bar.from ?? 0) * (width - 2)
      const w = (bar.share - (bar.from ?? 0)) * (width - 2)
      const fill = bar.outside === true ? 'none' : theme.surfaceRaised
      const stroke = bar.outside === true ? theme.text.faint : theme.accent
      const dash = bar.outside === true ? ' stroke-dasharray="5 4"' : ''
      const tint =
        bar.outside === true
          ? ''
          : `<rect x="${x}" y="${top}" width="${w}" height="${BAR_H}" rx="7" fill="${theme.accent}" opacity="0.08"/>`
      return `<rect x="${x}" y="${top}" width="${w}" height="${BAR_H}" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="1.3"${dash}/>${tint}
        <text class="fig-mono fig-mono--strong" x="${x + 12}" y="${top + BAR_H / 2 + 4}">${escapeHtml(bar.name)}<tspan class="rn-note" dx="10">${escapeHtml(bar.note)}</tspan></text>`
    })
    .join('')
  return `${axis}${bars}`
}

/**
 * Build the stylesheet for the figure, with its theme resolved into it.
 *
 * @param _config - What the scene configured.
 * @param profile - The presentation target being composed for.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns CSS for this figure.
 */
function runnerStyles(_config: RunnerConfig, profile: MediaProfile, theme: MediaTheme): string {
  const metrics = figureMetrics(profile)
  return `${figureStyles(theme, metrics)}
#stage { background: none; border: 0; border-radius: 0; }
.rn-ground { position: absolute; background: ${theme.plate === '' ? theme.backdrop : theme.plate}; }
.rn-code { font-family: ${theme.fonts.mono}; font-size: ${metrics.monoPx}px; font-weight: 700; }
.rn-note { font-family: ${theme.fonts.sans}; font-size: ${metrics.notePx}px; font-weight: 500; fill: ${theme.text.muted}; }
`
}

/**
 * The life of a service's process, and the timeouts of its stop.
 *
 * The top row is the process from boot to exit: the deployment checks,
 * the start function, the started line, the running span, a cause to stop,
 * the stop, and the exit code. A deployment check that fails exits before the start
 * function runs, and a start that fails exits before the service runs; both
 * hang below what causes them. The bottom row draws the stop again across the
 * full width, one bar per timeout from the moment the stop begins, so the
 * only thing the bars say is their order: what must fit inside what. No value
 * is drawn, so the figure never goes stale when a default changes.
 *
 * The theme's ground fills the outline and nothing else; the image around it
 * is clear. Nothing moves.
 */
export const runnerStage: Stage<RunnerConfig> = defineStage<RunnerConfig>({
  id: 'runner',

  styles: runnerStyles,

  durationMs(): number {
    return 0
  },

  frame({ config, profile, theme }): string {
    const layout = runnerLayout(config, profile)
    const frame = { x: MARGIN_PX, y: MARGIN_PX, w: profile.width - 2 * MARGIN_PX, h: profile.height - 2 * MARGIN_PX }
    return `<div class="fig-frame">
      <div class="rn-ground" style="left: ${frame.x}px; top: ${frame.y}px; width: ${frame.w}px; height: ${frame.h}px; border-radius: ${RADIUS_PX}px;"></div>
      <svg class="fig-svg" viewBox="0 0 ${profile.width} ${profile.height}" width="${profile.width}" height="${profile.height}" aria-hidden="true">
        <rect x="${frame.x}" y="${frame.y}" width="${frame.w}" height="${frame.h}" rx="${RADIUS_PX}" fill="none" stroke="${theme.border}" stroke-width="1.5"/>
        ${renderTimeline(config, layout, theme)}
        ${renderZoom(config, layout, theme)}
      </svg>
    </div>`
  },
})
