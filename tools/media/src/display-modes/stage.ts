import type { DisplayModePanel, DisplayModesConfig, DisplayModeSketch } from '../models/display-modes'
import type { MediaProfile } from '../models/profile'
import type { Stage } from '../models/stage'
import type { MediaTheme } from '../models/theme'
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
interface ModesLayout {
  /** The outline every mode sits inside. */
  frame: Box
  /** Left edge of each mode's column. */
  columns: readonly number[]
  /** Width every column shares. */
  columnW: number
  /** Baseline of every group's name. */
  groupY: number
  /** Height of the rule under a group's name, which spans the group's columns. */
  ruleY: number
  /** Baseline of every mode's name. */
  nameY: number
  /** Top of every sketch. */
  sketchY: number
  /** Baseline of every label under a sketch. */
  labelY: number
  /** Baseline of every note under a label. */
  noteY: number
}

/** Options of a sketched browser window. */
interface BrowserOptions {
  /** Whether the window belongs to the feature, which draws its outline in the accent. */
  feature: boolean
  /** Whether the chrome holds two tabs, the second one the feature's and in front. */
  tabs: boolean
}

/** A sketched browser window and the page under its chrome. */
interface SketchedBrowser {
  /** SVG markup of the window. */
  markup: string
  /** The page area under the chrome, where content is drawn. */
  page: Box
}

/** Margin between the outline and the edge of the image. */
const MARGIN_PX = 12

/** Padding between the outline and the columns. */
const PAD_PX = 24

/** Width of the gap between two columns. */
const GUTTER_PX = 20

/** Corner radius of the outline. */
const RADIUS_PX = 18

/** Distance from the outline's top to the baseline of every group's name. */
const GROUP_PX = 32

/** Distance from a group's baseline to the rule under it. */
const RULE_PX = 9

/** Distance from a group's rule to the baseline of every mode's name. */
const NAME_PX = 27

/** Distance from a mode's baseline to the top of its sketch. */
const SKETCH_PX = 12

/** Height of a sketch. */
const SKETCH_H = 108

/** Distance from a sketch's foot to the baseline of its label. */
const LABEL_PX = 25

/** Distance between the baselines of a label and its note. */
const NOTE_PX = 17

/** Height of a sketched window's chrome bar. */
const CHROME_PX = 15

/** Padding inside a sketched page. */
const PAGE_PAD = 9

/** Height of a placeholder line of content. */
const BAR_H = 5

/** Distance between the tops of two placeholder lines. */
const BAR_PITCH = 10

/**
 * Lay the figure out for one profile.
 *
 * Equal columns side by side, one per mode. Group names, mode names, sketches,
 * labels and notes each share one line across every column, so the modes read
 * as one row of pictures with a caption under each.
 *
 * @param config - The modes and groups as the scene configured them.
 * @param profile - The presentation target being composed for.
 * @returns Every position the renderer needs.
 */
function modesLayout(config: DisplayModesConfig, profile: MediaProfile): ModesLayout {
  const count = config.modes.length
  const x = MARGIN_PX
  const y = MARGIN_PX
  const w = profile.width - 2 * MARGIN_PX
  const columnW = (w - 2 * PAD_PX - (count - 1) * GUTTER_PX) / count
  const columns = config.modes.map((_, index) => x + PAD_PX + index * (columnW + GUTTER_PX))
  const groupY = y + GROUP_PX
  const ruleY = groupY + RULE_PX
  const nameY = ruleY + NAME_PX
  const sketchY = nameY + SKETCH_PX
  const labelY = sketchY + SKETCH_H + LABEL_PX
  const noteY = labelY + NOTE_PX
  const bottom = noteY + PAD_PX
  return { frame: { x, y, w, h: bottom - y }, columns, columnW, groupY, ruleY, nameY, sketchY, labelY, noteY }
}

/**
 * Draw placeholder lines of content, one under the next.
 *
 * @param box - The area the lines start in, from its top-left corner.
 * @param widths - Each line's width as a share of the area's width.
 * @param fill - Colour of the lines.
 * @returns SVG markup.
 */
function renderBars(box: Box, widths: readonly number[], fill: string): string {
  return widths
    .map(
      (share, index) =>
        `<rect x="${box.x.toFixed(1)}" y="${(box.y + index * BAR_PITCH).toFixed(1)}" width="${(box.w * share).toFixed(1)}" height="${BAR_H}" rx="2.5" fill="${fill}"/>`
    )
    .join('')
}

/**
 * Draw the lines of a feature's content, in the accent.
 *
 * @param box - The feature's area.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderFeatureBars(box: Box, theme: MediaTheme): string {
  const inset = { x: box.x + 8, y: box.y + 8, w: box.w - 16, h: box.h - 16 }
  const rows = box.h > 44 ? [0.7, 0.9, 0.55] : [0.7, 0.5]
  return `<g opacity="0.45">${renderBars(inset, rows, theme.accent)}</g>`
}

/**
 * Draw a browser window: its frame, its chrome bar and its three buttons.
 *
 * @param box - Where the window sits.
 * @param theme - The visual tokens this variant is drawn with.
 * @param options - Whose window it is, and whether its chrome holds tabs.
 * @returns SVG markup and the page area under the chrome.
 */
function renderBrowser(box: Box, theme: MediaTheme, options: BrowserOptions): SketchedBrowser {
  const stroke = options.feature ? theme.accent : theme.border
  const page = { x: box.x, y: box.y + CHROME_PX, w: box.w, h: box.h - CHROME_PX }
  const buttons = theme.chrome.buttons
    .map(
      (colour, index) =>
        `<circle cx="${(box.x + 8 + index * 6.5).toFixed(1)}" cy="${(box.y + CHROME_PX / 2).toFixed(1)}" r="2.2" fill="${colour}"/>`
    )
    .join('')
  const tabs = options.tabs
    ? `<path d="M ${box.x + 30} ${box.y + CHROME_PX} v -8 q 0 -3 3 -3 h 26 q 3 0 3 3 v 8" fill="none" stroke="${theme.border}" stroke-width="1"/>
       <path d="M ${box.x + 64} ${box.y + CHROME_PX} v -8 q 0 -3 3 -3 h 30 q 3 0 3 3 v 8 Z" fill="${theme.accentSoft}" stroke="${theme.accent}" stroke-width="1.2"/>`
    : ''
  const markup = `<rect x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" width="${box.w.toFixed(1)}" height="${box.h.toFixed(1)}" rx="7" fill="${theme.surfaceRaised}" stroke="${stroke}" stroke-width="1.3"/>
    <path d="M ${box.x.toFixed(1)} ${(box.y + CHROME_PX).toFixed(1)} h ${box.w.toFixed(1)}" stroke="${theme.border}" stroke-width="1"/>
    ${buttons}${tabs}`
  return { markup, page }
}

/**
 * Draw the feature's area: its accent-tinted ground, its outline and its lines.
 *
 * @param box - Where the feature is drawn.
 * @param theme - The visual tokens this variant is drawn with.
 * @param outlined - Whether the area carries an outline of its own; a whole window's page does not.
 * @returns SVG markup.
 */
function renderFeature(box: Box, theme: MediaTheme, outlined: boolean): string {
  const stroke = outlined ? `stroke="${theme.accent}" stroke-width="1.4"` : ''
  return `<rect x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" width="${box.w.toFixed(1)}" height="${box.h.toFixed(1)}" rx="${outlined ? 4 : 0}" fill="${theme.accentSoft}" ${stroke}/>
    ${renderFeatureBars(box, theme)}`
}

/**
 * Draw one sketch: where the feature appears in a mode.
 *
 * Inline, the feature fills a dashed container inside the host's page. In a
 * pane, a clear layer covers the host's page and the feature's box sits in the
 * middle of it. In a window, the feature's own browser window sits in front of
 * the host's. In a tab, the feature's tab is in front and the host's is behind.
 *
 * @param sketch - Which sketch.
 * @param box - Where the sketch sits.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderSketch(sketch: DisplayModeSketch, box: Box, theme: MediaTheme): string {
  const host = theme.rule
  if (sketch === 'window') {
    const back = renderBrowser({ x: box.x, y: box.y, w: box.w * 0.72, h: box.h * 0.74 }, theme, { feature: false, tabs: false })
    const front = renderBrowser({ x: box.x + box.w * 0.34, y: box.y + box.h * 0.3, w: box.w * 0.66, h: box.h * 0.7 }, theme, {
      feature: true,
      tabs: false,
    })
    const backBars = renderBars(
      { x: back.page.x + PAGE_PAD, y: back.page.y + PAGE_PAD, w: back.page.w - 2 * PAGE_PAD, h: 0 },
      [0.5, 0.8],
      host
    )
    const inner = { x: front.page.x + 1, y: front.page.y + 0.5, w: front.page.w - 2, h: front.page.h - 1.5 }
    return `${back.markup}${backBars}${front.markup}${renderFeature(inner, theme, false)}`
  }
  if (sketch === 'tab') {
    const browser = renderBrowser(box, theme, { feature: true, tabs: true })
    const inner = { x: browser.page.x + 1, y: browser.page.y + 0.5, w: browser.page.w - 2, h: browser.page.h - 1.5 }
    return `${browser.markup}${renderFeature(inner, theme, false)}`
  }
  const browser = renderBrowser(box, theme, { feature: false, tabs: false })
  const page = browser.page
  const lines = { x: page.x + PAGE_PAD, y: page.y + PAGE_PAD, w: page.w - 2 * PAGE_PAD, h: 0 }
  if (sketch === 'inline') {
    const slot = { x: page.x + PAGE_PAD, y: page.y + PAGE_PAD + 2 * BAR_PITCH + 2, w: page.w - 2 * PAGE_PAD, h: 0 }
    slot.h = page.y + page.h - PAGE_PAD - slot.y
    const seat = { x: slot.x + 3, y: slot.y + 3, w: slot.w - 6, h: slot.h - 6 }
    return `${browser.markup}${renderBars(lines, [0.45, 0.8], host)}
      <rect x="${slot.x.toFixed(1)}" y="${slot.y.toFixed(1)}" width="${slot.w.toFixed(1)}" height="${slot.h.toFixed(1)}" rx="5" fill="none" stroke="${theme.text.faint}" stroke-width="1.1" stroke-dasharray="3 3"/>
      ${renderFeature(seat, theme, true)}`
  }
  const pane = { x: page.x + 2, y: page.y + 2, w: page.w - 4, h: page.h - 4 }
  const dialog = { x: page.x + page.w * 0.21, y: page.y + page.h * 0.2, w: page.w * 0.58, h: page.h * 0.6 }
  return `${browser.markup}${renderBars(lines, [0.45, 0.8, 0.7, 0.85, 0.6, 0.75, 0.5, 0.8], host)}
    <rect x="${pane.x.toFixed(1)}" y="${pane.y.toFixed(1)}" width="${pane.w.toFixed(1)}" height="${pane.h.toFixed(1)}" rx="4" fill="${theme.accent}" fill-opacity="0.07" stroke="${theme.accent}" stroke-opacity="0.6" stroke-width="1.1" stroke-dasharray="3 3"/>
    <rect x="${dialog.x.toFixed(1)}" y="${dialog.y.toFixed(1)}" width="${dialog.w.toFixed(1)}" height="${dialog.h.toFixed(1)}" rx="5" fill="${theme.surfaceRaised}"/>
    ${renderFeature(dialog, theme, true)}`
}

/**
 * Draw one mode's column: its name, its sketch, and the two lines under it.
 *
 * @param mode - The mode as the scene configured it.
 * @param layout - Where everything sits.
 * @param x - Left edge of the mode's column.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderColumn(mode: DisplayModePanel, layout: ModesLayout, x: number, theme: MediaTheme): string {
  const mid = (x + layout.columnW / 2).toFixed(1)
  const box = { x, y: layout.sketchY, w: layout.columnW, h: SKETCH_H }
  return `<text class="fig-mono fig-mono--strong" x="${mid}" y="${layout.nameY}" text-anchor="middle">${escapeHtml(mode.name)}</text>
    ${renderSketch(mode.sketch, box, theme)}
    <text class="fig-plain" x="${mid}" y="${layout.labelY}" text-anchor="middle">${escapeHtml(mode.label)}</text>
    <text class="fig-note" x="${mid}" y="${layout.noteY}" text-anchor="middle">${escapeHtml(mode.note)}</text>`
}

/**
 * Draw every group's name and the rule that spans its columns.
 *
 * @param config - The modes and groups as the scene configured them.
 * @param layout - Where everything sits.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup.
 */
function renderGroups(config: DisplayModesConfig, layout: ModesLayout, theme: MediaTheme): string {
  let start = 0
  return config.groups
    .map((group) => {
      const first = layout.columns[start]
      const last = layout.columns[start + group.span - 1]
      start += group.span
      if (first === undefined || last === undefined) {
        return ''
      }
      const left = first
      const right = last + layout.columnW
      const y = layout.ruleY
      return `<text class="fig-caps" x="${((left + right) / 2).toFixed(1)}" y="${layout.groupY}" text-anchor="middle">${escapeHtml(group.name)}</text>
        <path d="M ${left.toFixed(1)} ${y + 5} V ${y} H ${right.toFixed(1)} V ${y + 5}" fill="none" stroke="${theme.text.faint}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`
    })
    .join('')
}

/**
 * Build the stylesheet for the figure, with its theme resolved into it.
 *
 * @param _config - The modes and groups as the scene configured them.
 * @param profile - The presentation target being composed for.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns CSS for this figure.
 */
function modesStyles(_config: DisplayModesConfig, profile: MediaProfile, theme: MediaTheme): string {
  return `${figureStyles(theme, figureMetrics(profile))}
#stage { background: none; border: 0; border-radius: 0; }
.dm-ground { position: absolute; background: ${theme.plate === '' ? theme.backdrop : theme.plate}; }
`
}

/**
 * The ways a host can show an embedded app, side by side.
 *
 * One column per mode, headed by the value the host passes and captioned with
 * what the mode is and who owns the app's size in it. Each column holds a
 * sketch in one vocabulary: the host's page in grey, the embedded app in the
 * accent. Groups above the columns name what neighbouring modes share, so the
 * split between a frame in the host's page and a window of its own is the
 * first thing the eye meets.
 *
 * The theme's ground fills the outline and nothing else: the image around it
 * is clear, so the page the figure sits on is the only ground outside it.
 * Nothing moves.
 */
export const displayModesStage: Stage<DisplayModesConfig> = defineStage<DisplayModesConfig>({
  id: 'display-modes',

  styles: modesStyles,

  durationMs(): number {
    return 0
  },

  frame({ config, profile, theme }): string {
    const layout = modesLayout(config, profile)
    const { frame } = layout
    const columns = config.modes
      .map((mode, index) => {
        const x = layout.columns[index]
        return x === undefined ? '' : renderColumn(mode, layout, x, theme)
      })
      .join('')
    return `<div class="fig-frame">
      <div class="dm-ground" style="left: ${frame.x}px; top: ${frame.y}px; width: ${frame.w}px; height: ${frame.h}px; border-radius: ${RADIUS_PX}px;"></div>
      <svg class="fig-svg" viewBox="0 0 ${profile.width} ${profile.height}" width="${profile.width}" height="${profile.height}" aria-hidden="true">
        <rect x="${frame.x}" y="${frame.y}" width="${frame.w}" height="${frame.h}" rx="${RADIUS_PX}" fill="none" stroke="${theme.border}" stroke-width="1.5"/>
        ${renderGroups(config, layout, theme)}
        ${columns}
      </svg>
    </div>`
  },
})
