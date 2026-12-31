import type { MediaProfile } from '../models/profile'
import type { Stage } from '../models/stage'
import type { MediaTheme } from '../models/theme'
import type { TraversalConfig, TraversalKind, TraversalNode } from '../models/traversal'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { escapeHtml } from '../lib/escape-html'
import { defineStage } from '../stage/define-stage'
import { figureMetrics, figureStyles, renderArrowhead } from '../stage/figure'

/** One box's place in the drawing. */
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

/** Where every box of the diagram sits. */
interface TraversalLayout {
  /** The configuration, top left. */
  config: Box
  /** The rules, top centre, over the traversal. */
  rules: Box
  /** The source file, first on the main row. */
  source: Box
  /** The parser. */
  parser: Box
  /** The traversal, the one tall box. */
  traversal: Box
  /** The reports and fixes, last on the main row. */
  output: Box
  /** Height of the main row's centre line. */
  rowY: number
  /** Height of the fix loop's return edge. */
  loopY: number
}

/** Gap between two boxes an edge runs across. */
const GAP = 44

/** Distance between two node-kind rows inside the traversal. */
const KIND_STEP = 26

/** How far each card of the rule stack sits behind the one in front. */
const STACK_OFFSET = 5

/**
 * Lay the diagram out across the frame.
 *
 * The main row runs left to right in the order a file goes through the
 * engine; the configuration and the rules sit over it, the rules directly
 * over the traversal their listeners join; the fix loop runs under it.
 *
 * @param config - The diagram as the scene configured it.
 * @param profile - The presentation target being composed for.
 * @returns Every box's place.
 */
function traversalLayout(config: TraversalConfig, profile: MediaProfile): TraversalLayout {
  const { insetPx } = figureMetrics(profile)
  const traversalH = 64 + config.kinds.length * KIND_STEP + 20
  const rowY = 116 + traversalH / 2
  const sideH = 70
  const source: Box = { x: insetPx, y: rowY - sideH / 2, w: 110, h: sideH }
  const parser: Box = { x: source.x + source.w + GAP, y: rowY - sideH / 2, w: 140, h: sideH }
  const traversal: Box = { x: parser.x + parser.w + GAP, y: 116, w: 230, h: traversalH }
  const outputX = traversal.x + traversal.w + GAP
  const output: Box = { x: outputX, y: rowY - sideH / 2, w: profile.width - insetPx - outputX, h: sideH }
  return {
    config: { x: insetPx, y: 22, w: 200, h: 62 },
    rules: { x: traversal.x, y: 22, w: traversal.w, h: 62 },
    source,
    parser,
    traversal,
    output,
    rowY,
    loopY: traversal.y + traversal.h + 34,
  }
}

/**
 * Draw one box with its name, and its note under it when it has one.
 *
 * @param box - Where the box sits.
 * @param node - What it says.
 * @param className - The card class it is drawn with.
 * @returns SVG markup for the box.
 */
function renderBox(box: Box, node: TraversalNode, className = 'fig-card'): string {
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  const title = `<text class="fig-label" x="${cx}" y="${node.note === undefined ? cy + 5 : cy - 3}" text-anchor="middle">${escapeHtml(node.title)}</text>`
  const note =
    node.note === undefined ? '' : `<text class="fig-note" x="${cx}" y="${cy + 15}" text-anchor="middle">${escapeHtml(node.note)}</text>`
  return `<rect class="${className}" x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="10"/>${title}${note}`
}

/**
 * Draw a straight edge with an arrowhead at its end.
 *
 * @param x1 - Start, horizontally.
 * @param y1 - Start, vertically.
 * @param x2 - End, horizontally.
 * @param y2 - End, vertically.
 * @returns SVG markup for the edge.
 */
function renderEdge(x1: number, y1: number, x2: number, y2: number): string {
  const angle = x1 === x2 ? (y2 > y1 ? 90 : -90) : x2 > x1 ? 0 : 180
  return `<g class="fig-edge"><path d="M ${x1} ${y1} L ${x2} ${y2}"/>${renderArrowhead(x2, y2, angle, 6)}</g>`
}

/**
 * Draw the rules as a short stack of cards, the front one named: many rules,
 * one set chosen.
 *
 * @param box - Where the front card sits.
 * @param node - What it says.
 * @returns SVG markup for the stack.
 */
function renderStack(box: Box, node: TraversalNode): string {
  const behind = [2, 1]
    .map(
      (depth) =>
        `<rect class="fig-card" x="${box.x + depth * STACK_OFFSET}" y="${box.y + depth * STACK_OFFSET}" width="${box.w}" height="${box.h}" rx="10"/>`
    )
    .join('')
  return `${behind}${renderBox(box, node, 'fig-card fig-card--raised')}`
}

/**
 * Draw the traversal: one box, the node kinds it dispatches to, and a dot for
 * every rule listening on each kind.
 *
 * @param box - Where the box sits.
 * @param node - Its name and the note under the rows.
 * @param kinds - The node kinds, top to bottom.
 * @returns SVG markup for the traversal.
 */
function renderTraversal(box: Box, node: TraversalNode, kinds: readonly TraversalKind[]): string {
  const rows = kinds
    .map((entry, index) => {
      const y = box.y + 62 + index * KIND_STEP
      const dots = from(
        { length: entry.listeners },
        (_, dot) => `<circle class="fig-accent" cx="${box.x + box.w - 20 - dot * 12}" cy="${y - 4}" r="4"/>`
      ).join('')
      return `<rect class="tv-row" x="${box.x + 12}" y="${y - 17}" width="${box.w - 24}" height="${KIND_STEP - 4}" rx="6"/><text class="fig-mono fig-mono--strong" x="${box.x + 22}" y="${y}">${escapeHtml(entry.kind)}</text>${dots}`
    })
    .join('')
  const note =
    node.note === undefined
      ? ''
      : `<text class="fig-note" x="${box.x + box.w / 2}" y="${box.y + box.h - 14}" text-anchor="middle">${escapeHtml(node.note)}</text>`
  return `<rect class="fig-card tv-focus" x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="10"/>
    <text class="fig-label" x="${box.x + box.w / 2}" y="${box.y + 28}" text-anchor="middle">${escapeHtml(node.title)}</text>${rows}${note}`
}

/**
 * Draw the fix loop: from the reports and fixes, under the row, back up into
 * the parser, dashed and in the accent so it reads apart from the one-way
 * edges.
 *
 * @param layout - Where every box sits.
 * @param label - What the return edge says.
 * @returns SVG markup for the loop.
 */
function renderLoop(layout: TraversalLayout, label: string): string {
  const fromX = layout.output.x + layout.output.w / 2
  const toX = layout.parser.x + layout.parser.w / 2
  const fromY = layout.output.y + layout.output.h
  const toY = layout.parser.y + layout.parser.h
  const r = 14
  const d = `M ${fromX} ${fromY} L ${fromX} ${layout.loopY - r} Q ${fromX} ${layout.loopY} ${fromX - r} ${layout.loopY} L ${toX + r} ${layout.loopY} Q ${toX} ${layout.loopY} ${toX} ${layout.loopY - r} L ${toX} ${toY + 2}`
  return `<g class="fig-edge fig-edge--accent fig-edge--dashed"><path d="${d}"/></g>
    <g class="fig-edge fig-edge--accent">${renderArrowhead(toX, toY + 2, -90, 6)}</g>
    <text class="fig-note tv-loop" x="${(fromX + toX) / 2}" y="${layout.loopY + 20}" text-anchor="middle">${escapeHtml(label)}</text>`
}

/**
 * Build the stylesheet for the diagram, with its theme resolved into it.
 *
 * @param _config - The diagram as the scene configured it.
 * @param profile - The presentation target being composed for.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns CSS for this diagram.
 */
function traversalStyles(_config: TraversalConfig, profile: MediaProfile, theme: MediaTheme): string {
  return `
${figureStyles(theme, figureMetrics(profile))}
.tv-focus { stroke: ${theme.accent}; stroke-width: 1.6; }
.tv-row { fill: ${theme.accentSoft}; }
.tv-loop { fill: ${theme.accent}; }
`
}

/**
 * How one lint run goes through the engine: the configuration picks the
 * rules, the source is parsed once, one walk of the tree hands each node to
 * the rules listening for its kind, and reports and fixes come out; a fix
 * that changes the text sends it round again, a bounded number of times.
 *
 * It holds still: the figure is the shape of the run, read at a glance.
 */
export const traversalStage: Stage<TraversalConfig> = defineStage<TraversalConfig>({
  id: 'traversal',

  styles: traversalStyles,

  durationMs(): number {
    return 0
  },

  frame({ config, profile }): string {
    const layout = traversalLayout(config, profile)
    const { config: settings, rules, source, parser, traversal, output, rowY } = layout
    const settingsRight = settings.x + settings.w
    const selectsY = settings.y + settings.h / 2
    return `<div class="fig-frame">
      <svg class="fig-svg" viewBox="0 0 ${profile.width} ${profile.height}" width="${profile.width}" height="${profile.height}" aria-hidden="true">
        ${renderBox(settings, config.config)}
        ${renderStack(rules, config.rules)}
        ${renderEdge(settingsRight + 6, selectsY, rules.x - 8, selectsY)}
        <text class="fig-note" x="${(settingsRight + rules.x) / 2}" y="${selectsY - 9}" text-anchor="middle">${escapeHtml(config.selects)}</text>
        ${renderEdge(rules.x + rules.w / 2, rules.y + rules.h + STACK_OFFSET * 2 + 4, rules.x + rules.w / 2, traversal.y - 6)}
        ${renderBox(source, config.source)}
        ${renderBox(parser, config.parser)}
        ${renderTraversal(traversal, config.traversal, config.kinds)}
        ${renderBox(output, config.output)}
        ${renderEdge(source.x + source.w + 6, rowY, parser.x - 8, rowY)}
        ${renderEdge(parser.x + parser.w + 6, rowY, traversal.x - 8, rowY)}
        ${renderEdge(traversal.x + traversal.w + 6, rowY, output.x - 8, rowY)}
        ${renderLoop(layout, config.loop)}
      </svg>
    </div>`
  },
})
