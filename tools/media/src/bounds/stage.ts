import type { BoundsConfig, BoundsRow } from '../models/bounds'
import type { MediaProfile } from '../models/profile'
import type { Stage } from '../models/stage'
import type { MediaTheme } from '../models/theme'
import type { FigureMetrics } from '../stage/figure'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { escapeHtml } from '../lib/escape-html'
import { defineStage } from '../stage/define-stage'
import { figureMetrics, figureStyles } from '../stage/figure'

/** Margin between the outline and the edge of the image. */
const MARGIN_PX = 12

/** Corner radius of the outline. */
const RADIUS_PX = 18

/** Left edge of the option names. */
const LEFT_PX = 40

/** Left edge of the timeline. */
const AXIS_LEFT_PX = 300

/** Space between the timeline's right edge and the outline. */
const AXIS_RIGHT_GAP_PX = 32

/** Baseline of the phase names. */
const PHASE_Y = 52

/** Top of the first row. */
const ROWS_TOP = 76

/** Distance between the tops of two rows. */
const ROW_PITCH = 44

/** Height of one bar. */
const BAR_H = 18

/** Gap left between a bar and the guide at either end of its stretch. */
const BAR_INSET = 4

/** Where a phase's column starts and ends. */
interface Column {
  /** Left edge. */
  left: number
  /** Right edge. */
  right: number
}

/**
 * Turn the phases' shares into columns across the timeline.
 *
 * @param config - What the scene configured.
 * @param profile - The presentation target being composed for.
 * @returns One column per phase, left to right.
 */
function columns(config: BoundsConfig, profile: MediaProfile): Column[] {
  const width = profile.width - MARGIN_PX - AXIS_RIGHT_GAP_PX - AXIS_LEFT_PX
  const total = config.phases.reduce((sum, phase) => sum + phase.share, 0)
  let left = AXIS_LEFT_PX
  return config.phases.map((phase) => {
    const right = left + (phase.share / total) * width
    const column = { left, right }
    left = right
    return column
  })
}

/**
 * Draw the phase names over their columns, with a faint guide down each
 * boundary so a reader can follow a bar's ends up to the stretch it covers.
 *
 * @param config - What the scene configured.
 * @param cols - Where each phase sits.
 * @param bottom - Where the guides stop.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderAxis(config: BoundsConfig, cols: readonly Column[], bottom: number, theme: MediaTheme): string {
  const names = config.phases
    .map(
      (phase, index) =>
        `<text class="fig-caps" x="${(cols[index].left + cols[index].right) / 2}" y="${PHASE_Y}" text-anchor="middle">${escapeHtml(phase.label)}</text>`
    )
    .join('')
  const edges = [cols[0].left, ...cols.map((col) => col.right)]
  const guides = edges
    .map(
      (x) =>
        `<line x1="${x}" y1="${PHASE_Y + 10}" x2="${x}" y2="${bottom}" stroke="${theme.rule}" stroke-width="1" stroke-dasharray="2 4"/>`
    )
    .join('')
  return `${guides}${names}`
}

/**
 * Draw one limit: its option and note on the left, and its bar under the
 * stretch it limits. A limit on each pause is drawn dashed, with small ticks
 * inside for the bytes that arrive between the pauses.
 *
 * @param row - The limit.
 * @param top - Where the row starts, measured down from the image's top edge.
 * @param cols - Where each phase sits.
 * @param config - What the scene configured.
 * @param theme - The visual tokens this variant is drawn with.
 * @param metrics - The measurements this profile is drawn at.
 * @returns SVG markup.
 */
function renderRow(
  row: BoundsRow,
  top: number,
  cols: readonly Column[],
  config: BoundsConfig,
  theme: MediaTheme,
  metrics: FigureMetrics
): string {
  const label = `<text class="fig-mono fig-mono--strong" x="${LEFT_PX}" y="${top + 14}">${escapeHtml(row.name)}</text>
    <text class="fig-note" x="${LEFT_PX}" y="${top + 32}">${escapeHtml(row.note)}</text>`
  const x = cols[row.from].left + BAR_INSET
  const w = cols[row.to].right - BAR_INSET - x
  const y = top + (ROW_PITCH - BAR_H) / 2 - 4
  const bar =
    row.pause === true
      ? `<rect x="${x}" y="${y}" width="${w}" height="${BAR_H}" rx="6" fill="none" stroke="${theme.accent}" stroke-width="1.4" stroke-dasharray="5 4"/>
        ${renderTicks(x, y, w, theme)}`
      : `<rect x="${x}" y="${y}" width="${w}" height="${BAR_H}" rx="6" fill="${theme.accent}" opacity="0.18"/>
        <rect x="${x}" y="${y}" width="${w}" height="${BAR_H}" rx="6" fill="none" stroke="${theme.accent}" stroke-width="1.4"/>`
  const pill = row.route === true ? renderPill(LEFT_PX + row.name.length * metrics.monoPx * 0.6 + 12, top + 1, config.routeTag, theme) : ''
  return `${label}${bar}${pill}`
}

/**
 * Draw the bytes that arrive between pauses, as short ticks inside a bar.
 *
 * @param x - Left edge of the bar.
 * @param y - Top of the bar.
 * @param w - Width of the bar.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderTicks(x: number, y: number, w: number, theme: MediaTheme): string {
  // why: uneven gaps between the ticks say that what is limited is each silence, however long the stretch runs
  const shares = [0.12, 0.3, 0.42, 0.7, 0.86]
  return shares
    .map(
      (share) =>
        `<line x1="${x + share * w}" y1="${y + 5}" x2="${x + share * w}" y2="${y + BAR_H - 5}" stroke="${theme.accent}" stroke-width="2" stroke-linecap="round"/>`
    )
    .join('')
}

/**
 * Draw the pill that marks a limit a route can set for itself.
 *
 * @param left - Left edge of the pill.
 * @param top - Where the pill starts, measured down from the image's top edge.
 * @param text - The word set inside the pill.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderPill(left: number, top: number, text: string, theme: MediaTheme): string {
  const width = 14 + text.length * 7.4
  return `<rect x="${left}" y="${top}" width="${width}" height="18" rx="9" fill="${theme.accentSoft}"/>
    <text class="bd-pill" x="${left + width / 2}" y="${top + 9}" text-anchor="middle" dominant-baseline="central">${escapeHtml(text)}</text>`
}

/**
 * Draw the legend under the rows: a whole stretch, each pause, and the pill.
 *
 * @param config - What the scene configured.
 * @param top - Where the legend starts, measured down from the image's top edge.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderLegend(config: BoundsConfig, top: number, theme: MediaTheme): string {
  const [whole, pause, route] = config.legend
  const swatch = (x: number, extra: string): string =>
    `<rect x="${x}" y="${top}" width="34" height="14" rx="5" fill="none" stroke="${theme.accent}" stroke-width="1.3"${extra}/>`
  const solidX = LEFT_PX
  const dashedX = LEFT_PX + 230
  const pillX = LEFT_PX + 460
  return `<rect x="${solidX}" y="${top}" width="34" height="14" rx="5" fill="${theme.accent}" opacity="0.18"/>${swatch(solidX, '')}
    <text class="fig-note" x="${solidX + 44}" y="${top + 11}">${escapeHtml(whole)}</text>
    ${swatch(dashedX, ' stroke-dasharray="4 3"')}
    <text class="fig-note" x="${dashedX + 44}" y="${top + 11}">${escapeHtml(pause)}</text>
    ${renderPill(pillX, top - 2, config.routeTag, theme)}
    <text class="fig-note" x="${pillX + 62}" y="${top + 11}">${escapeHtml(route)}</text>`
}

/**
 * Build the stylesheet for the figure, with its theme resolved into it.
 *
 * @param _config - What the scene configured.
 * @param profile - The presentation target being composed for.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns CSS for this figure.
 */
function boundsStyles(_config: BoundsConfig, profile: MediaProfile, theme: MediaTheme): string {
  const metrics = figureMetrics(profile)
  return `${figureStyles(theme, metrics)}
#stage { background: none; border: 0; border-radius: 0; }
.bd-ground { position: absolute; background: ${theme.plate === '' ? theme.backdrop : theme.plate}; }
.bd-pill { font-family: ${theme.fonts.mono}; font-size: ${round(metrics.notePx * 0.85)}px; font-weight: 600; fill: ${theme.tones.accent}; }
`
}

/**
 * The limits on one exchange, each under the stretch it waits on.
 *
 * The columns are the stretches of one exchange on a kept-alive connection,
 * in order: the head arrives, the body arrives, the steps answer, the
 * response goes out, the connection waits for the next request. Each row is
 * one option, and its bar covers the stretches it limits. A solid bar limits
 * the whole stretch; a dashed bar limits each pause within it, however long
 * the stretch runs. A pill marks the limits a route can set for its own
 * requests. No value is drawn, so the figure never goes stale when a default
 * changes.
 *
 * The theme's ground fills the outline and nothing else; the image around it
 * is clear. Nothing moves.
 */
export const boundsStage: Stage<BoundsConfig> = defineStage<BoundsConfig>({
  id: 'bounds',

  styles: boundsStyles,

  durationMs(): number {
    return 0
  },

  frame({ config, profile, theme }): string {
    const cols = columns(config, profile)
    const rowsBottom = ROWS_TOP + config.rows.length * ROW_PITCH
    const frame = { x: MARGIN_PX, y: MARGIN_PX, w: profile.width - 2 * MARGIN_PX, h: profile.height - 2 * MARGIN_PX }
    const rows = config.rows
      .map((row, index) => renderRow(row, ROWS_TOP + index * ROW_PITCH, cols, config, theme, figureMetrics(profile)))
      .join('')
    return `<div class="fig-frame">
      <div class="bd-ground" style="left: ${frame.x}px; top: ${frame.y}px; width: ${frame.w}px; height: ${frame.h}px; border-radius: ${RADIUS_PX}px;"></div>
      <svg class="fig-svg" viewBox="0 0 ${profile.width} ${profile.height}" width="${profile.width}" height="${profile.height}" aria-hidden="true">
        <rect x="${frame.x}" y="${frame.y}" width="${frame.w}" height="${frame.h}" rx="${RADIUS_PX}" fill="none" stroke="${theme.border}" stroke-width="1.5"/>
        ${renderAxis(config, cols, rowsBottom - 6, theme)}
        ${rows}
        ${renderLegend(config, rowsBottom + 14, theme)}
      </svg>
    </div>`
  },
})
