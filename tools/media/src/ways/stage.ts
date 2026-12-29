import type { MediaProfile } from '../models/profile'
import type { Stage } from '../models/stage'
import type { MediaTheme } from '../models/theme'
import type { WayGlyph, WaysConfig } from '../models/ways'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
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
interface WaysLayout {
  /** The outline every way sits inside. */
  frame: Box
  /** Left edge of each way's column, the simplest first. */
  columns: readonly number[]
  /** Width every column, and every row in it, shares. */
  columnW: number
  /** Baseline of every way's name. */
  nameY: number
  /** Top of the first row in every column. */
  rowsY: number
}

/** Margin between the outline and the edge of the image. */
const MARGIN_PX = 12

/** Padding between the outline and the columns. */
const PAD_PX = 26

/** Width of the gap between two columns, which holds the brace and the plus sign. */
const GUTTER_PX = 52

/** Corner radius of the outline. */
const RADIUS_PX = 18

/** Distance from the outline's top to the baseline of every name. */
const NAME_PX = 44

/** Distance from a name's baseline to the first row under it. */
const ROWS_PX = 20

/** Height of a row. */
const ROW_H = 26

/** Distance between the tops of two rows. */
const ROW_PITCH = 34

/** Where a column's text starts: its name and the words of every row share this edge. */
const TEXT_PX = 28

/** Centre of the slot a way's glyph sits in, from the column's edge; every glyph is at most 22 pixels wide, so it ends clear of the text. */
const GLYPH_CX = 10

/** Height above a name's baseline of the middle of its capitals, where every glyph is centred so the names read level. */
const CAPS_MID_PX = 4

/** Height above a name's baseline of the top of its capitals, where a brace starts. */
const CAPS_TOP_PX = 9

/** How far a brace's ends curl before it runs straight. */
const BRACE_CURL_PX = 8

/** Strength of the wash behind the simplest way; each band after it is a step fainter. */
const BAND_PEAK = 0.075

/** Width of a brace, from its ends to its point. */
const BRACE_W_PX = 12

/**
 * Lay the figure out for one profile.
 *
 * Three equal columns side by side, read left to right from the simplest
 * way. Every name sits on one baseline and every column's rows start on one
 * line, so a row sits level with the rows beside it. The outline closes a
 * padding below the longest column.
 *
 * @param config - The ways as the scene configured them.
 * @param profile - The presentation target being composed for.
 * @returns Every position the renderer needs.
 */
function waysLayout(config: WaysConfig, profile: MediaProfile): WaysLayout {
  const count = config.ways.length
  const x = MARGIN_PX
  const y = MARGIN_PX
  const w = profile.width - 2 * MARGIN_PX
  const columnW = (w - 2 * PAD_PX - (count - 1) * GUTTER_PX) / count
  const columns = config.ways.map((_, index) => x + PAD_PX + index * (columnW + GUTTER_PX))
  const nameY = y + NAME_PX
  const rowsY = nameY + ROWS_PX
  const longest = max(...config.ways.map((way) => way.adds.length), 1)
  const bottom = rowsY + (longest - 1) * ROW_PITCH + ROW_H + PAD_PX
  return { frame: { x, y, w, h: bottom - y }, columns, columnW, nameY, rowsY }
}

/**
 * The bottom of a column's last row.
 *
 * @param layout - Where everything sits.
 * @param rows - How many rows the column has.
 * @returns Vertical position.
 */
function lastRowBottom(layout: WaysLayout, rows: number): number {
  return layout.rowsY + (rows - 1) * ROW_PITCH + ROW_H
}

/**
 * Draw the glyph beside a way's name.
 *
 * A page for the handler that answers with one file; a stack of pages for the
 * server that answers with a whole site; an empty ring and a filled one for
 * the service, the request and the response of the package's animation.
 *
 * @param glyph - Which glyph.
 * @param x - Centre of the glyph.
 * @param y - Centre of the glyph.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderGlyph(glyph: WayGlyph, x: number, y: number, theme: MediaTheme): string {
  const stroke = `fill="${theme.surfaceRaised}" stroke="${theme.accent}" stroke-width="1.6" stroke-linejoin="round"`
  const page = (px: number, py: number): string =>
    `<path d="M ${px - 6} ${py - 8} L ${px + 2} ${py - 8} L ${px + 6} ${py - 4} L ${px + 6} ${py + 8} L ${px - 6} ${py + 8} Z M ${px + 2} ${py - 8} L ${px + 2} ${py - 4} L ${px + 6} ${py - 4}" ${stroke}/>`
  if (glyph === 'file') {
    return page(x, y)
  }
  if (glyph === 'files') {
    return `${page(x + 2, y - 2)}${page(x - 2, y + 2)}`
  }
  return `<circle cx="${x - 5.5}" cy="${y}" r="4.6" fill="${theme.surfaceRaised}" stroke="${theme.accent}" stroke-width="1.8"/>
    <circle cx="${x + 5.5}" cy="${y}" r="4.6" fill="${theme.accent}" stroke="${theme.accent}" stroke-width="1.8"/>`
}

/**
 * Draw one way's column: its glyph, its name and a row for each thing it adds.
 *
 * @param config - The ways as the scene configured them.
 * @param layout - Where everything sits.
 * @param index - Which way, the simplest first.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderColumn(config: WaysConfig, layout: WaysLayout, index: number, theme: MediaTheme): string {
  const way = config.ways[index]
  const x = layout.columns[index]
  if (way === undefined || x === undefined) {
    return ''
  }
  const rows = way.adds
    .map((add, row) => {
      const y = layout.rowsY + row * ROW_PITCH
      const mid = y + ROW_H / 2
      return `<rect x="${x.toFixed(1)}" y="${y}" width="${layout.columnW.toFixed(1)}" height="${ROW_H}" rx="7" fill="${theme.surfaceRaised}" stroke="${theme.border}" stroke-width="1.1"/>
        <path d="M ${(x + 10).toFixed(1)} ${mid} h 8 M ${(x + 14).toFixed(1)} ${mid - 4} v 8" stroke="${theme.accent}" stroke-width="1.7" stroke-linecap="round"/>
        <text class="fig-note wy-row" x="${(x + TEXT_PX).toFixed(1)}" y="${mid + 4}">${escapeHtml(add)}</text>`
    })
    .join('')
  return `${renderGlyph(way.glyph, x + GLYPH_CX, layout.nameY - CAPS_MID_PX, theme)}
    <text class="fig-caps wy-name" x="${(x + TEXT_PX).toFixed(1)}" y="${layout.nameY}">${escapeHtml(way.name)}</text>
    ${rows}`
}

/**
 * Draw the brace and plus sign between a column and the next.
 *
 * The brace gathers the whole column on its left, from the top of its name to
 * the foot of its last row, and points at a plus sign: the next way is all of
 * that, and the rows that follow.
 *
 * @param config - The ways as the scene configured them.
 * @param layout - Where everything sits.
 * @param index - The column the brace gathers.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderJoin(config: WaysConfig, layout: WaysLayout, index: number, theme: MediaTheme): string {
  const way = config.ways[index]
  const column = layout.columns[index]
  if (way === undefined || column === undefined) {
    return ''
  }
  const x = column + layout.columnW + 10
  const top = layout.nameY - CAPS_TOP_PX
  const bottom = lastRowBottom(layout, way.adds.length)
  const mid = (top + bottom) / 2
  const half = x + BRACE_W_PX / 2
  const tip = x + BRACE_W_PX
  const r = BRACE_CURL_PX
  const brace = `M ${x} ${top} Q ${half} ${top} ${half} ${top + r} L ${half} ${mid - r} Q ${half} ${mid} ${tip} ${mid} Q ${half} ${mid} ${half} ${mid + r} L ${half} ${bottom - r} Q ${half} ${bottom} ${x} ${bottom}`
  const plusX = tip + 13
  return `<path d="${brace}" fill="none" stroke="${theme.text.faint}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M ${plusX - 6} ${mid} h 12 M ${plusX} ${mid - 6} v 12" stroke="${theme.accent}" stroke-width="2.2" stroke-linecap="round"/>`
}

/**
 * The stops of the wash: one band per way, each the full height of the
 * outline, a step fainter than the band before it.
 *
 * A band holds its strength across its column and hands over to the next
 * across the gap between them, where the brace sits, so no edge is drawn
 * between two ways and the change from one to the next is only a change of
 * light.
 *
 * @param config - The ways as the scene configured them.
 * @param layout - Where everything sits.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns The `<stop>` elements of a horizontal gradient across the outline.
 */
function renderBands(config: WaysConfig, layout: WaysLayout, theme: MediaTheme): string {
  const { frame, columns, columnW } = layout
  const count = config.ways.length
  const at = (x: number): string => ((x - frame.x) / frame.w).toFixed(4)
  const strength = (index: number): string => ((BAND_PEAK * (count - index)) / count).toFixed(4)
  const stop = (x: number, index: number): string =>
    `<stop offset="${at(x)}" stop-color="${theme.accent}" stop-opacity="${strength(index)}"/>`
  return columns
    .map((x, index) => {
      const from = index === 0 ? frame.x : x - 6
      const to = index === count - 1 ? frame.x + frame.w : x + columnW + 6
      return `${stop(from, index)}${stop(to, index)}`
    })
    .join('')
}

/**
 * Build the stylesheet for the figure, with its theme resolved into it.
 *
 * @param _config - The ways as the scene configured them.
 * @param profile - The presentation target being composed for.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns CSS for this figure.
 */
function waysStyles(_config: WaysConfig, profile: MediaProfile, theme: MediaTheme): string {
  return `${figureStyles(theme, figureMetrics(profile))}
#stage { background: none; border: 0; border-radius: 0; }
.wy-ground { position: absolute; background: ${theme.plate === '' ? theme.backdrop : theme.plate}; }
.wy-name { fill: ${theme.text.strong}; }
.wy-row { fill: ${theme.text.plain}; }
`
}

/**
 * Ways of doing a job, each built on the last, set side by side in three
 * equal columns.
 *
 * Each column is headed by a glyph and the way's name and lists one row for
 * each thing the way adds. Between two columns a brace gathers the column on
 * its left and points at a plus sign: the next way is everything before it,
 * and its own rows. Names share one baseline and rows share one grid, so the
 * columns read as one table. Behind each column runs a band of the accent,
 * the full height of the outline and barely there, a step fainter for each
 * way, handing over to the next across the gap.
 *
 * The theme's ground, its tinted backdrop or a portable plate, fills the
 * outline and nothing else: the image around it is clear, so the page the
 * figure sits on is the only ground outside it and the figure never reads as
 * a box drawn inside a box. Nothing moves.
 */
export const waysStage: Stage<WaysConfig> = defineStage<WaysConfig>({
  id: 'ways',

  styles: waysStyles,

  durationMs(): number {
    return 0
  },

  frame({ config, profile, theme }): string {
    const layout = waysLayout(config, profile)
    const { frame } = layout
    const outline = `x="${frame.x}" y="${frame.y}" width="${frame.w}" height="${frame.h}" rx="${RADIUS_PX}"`
    const columns = config.ways.map((_, index) => renderColumn(config, layout, index, theme)).join('')
    const joins = config.ways
      .slice(0, -1)
      .map((_, index) => renderJoin(config, layout, index, theme))
      .join('')
    return `<div class="fig-frame">
      <div class="wy-ground" style="left: ${frame.x}px; top: ${frame.y}px; width: ${frame.w}px; height: ${frame.h}px; border-radius: ${RADIUS_PX}px;"></div>
      <svg class="fig-svg" viewBox="0 0 ${profile.width} ${profile.height}" width="${profile.width}" height="${profile.height}" aria-hidden="true">
        <defs>
          <linearGradient id="wy-wash" x1="0" y1="0" x2="1" y2="0">${renderBands(config, layout, theme)}</linearGradient>
        </defs>
        <rect ${outline} fill="url(#wy-wash)"/>
        <rect ${outline} fill="none" stroke="${theme.border}" stroke-width="1.5"/>
        ${joins}
        ${columns}
      </svg>
    </div>`
  },
})
