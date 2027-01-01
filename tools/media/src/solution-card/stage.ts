import type { MediaProfile } from '../models/profile'
import type { SolutionCardConfig, SolutionModel, SolutionNode, SolutionTone } from '../models/solution-card'
import type { Stage } from '../models/stage'
import type { MediaTheme } from '../models/theme'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { floor, min, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { renderMark, renderMarkAt } from '../banner/mark'
import { escapeHtml } from '../lib/escape-html'
import { defineStage } from '../stage/define-stage'

/** The display face the headline is set in, with the theme's sans behind it. */
const DISPLAY = "'Lexend', 'Inter', 'Liberation Sans', 'DejaVu Sans', Helvetica, Arial, sans-serif"

/** The card's own dark ground, which every box is backed with so no wire shows through it. */
const GROUND = '#0b1220'

/** Width of a box whose width the model does not state, in model units. */
const NODE_WIDTH = 140

/** Width of an average character of the headline's bold display face, as a fraction of its size. */
const HEADLINE_ADVANCE = 0.6

/** Width of one character of the monospaced face, as a fraction of its size. */
const MONO_ADVANCE = 0.6

/** The most lines the headline may take, so a long claim steps down in size rather than pushing into the corner. */
const HEADLINE_LINES = 3

/** Height of a one-line box, in model units. */
const NODE_HEIGHT = 50

/** Height a note under the label adds to a box, in model units. */
const NOTE_HEIGHT = 26

/** The colours a solution's hue gives its card. */
interface HueColours {
  /** The first stop of its face's gradient. */
  from: string
  /** The last stop of its face's gradient. */
  to: string
  /** The colour its name and lit boxes are drawn in. */
  ink: string
}

/** How one box is painted. */
interface NodePaint {
  /** Its outline colour. */
  stroke: string
  /** Its fill. */
  fill: string
  /** Its label's colour. */
  text: string
  /** Its outline's width, in model units. */
  width: number
  /** Its outline's dash pattern, or empty for a whole line. */
  dash: string
}

/** How one wire is painted. */
interface LinkPaint {
  /** Its colour. */
  stroke: string
  /** Its width, in model units. */
  width: number
}

/** How the card is sized for the frame it is drawn in. */
interface SolutionCardMetrics {
  /** Margin between the content and the edge of the frame. */
  insetPx: number
  /** Font size of the site's name, and the side of its mark. */
  sitePx: number
  /** Font size of the name and descriptor over the headline. */
  eyebrowPx: number
  /** Side of the cube glyph beside the eyebrow. */
  cubePx: number
  /** Font size of the headline. */
  headlinePx: number
  /** Width the headline may take before it wraps. */
  headlineWidthPx: number
  /** Font size of the install command. */
  installPx: number
  /** Left edge of the model. */
  modelLeftPx: number
  /** Width of the model. */
  modelWidthPx: number
}

/**
 * Size the card for the frame it is drawn in.
 *
 * Everything scales from the height, as the package card does, so the card
 * keeps its proportions at any size a preview is drawn at. The words take the
 * left half and the model the right, and both stay clear of the strip a 2:1
 * preview crops from the top and the bottom. The headline steps down in size
 * only as far as it must to stay within three lines.
 *
 * @param config - The card as the scene configured it.
 * @param profile - The presentation target being composed for.
 * @returns Every measurement the renderer needs.
 */
function cardMetrics(config: SolutionCardConfig, profile: MediaProfile): SolutionCardMetrics {
  const unit = profile.height / 630
  const insetPx = round(64 * unit)
  const modelWidthPx = round(500 * unit)
  const headlineWidthPx = round(560 * unit)
  return {
    insetPx,
    sitePx: round(24 * unit),
    eyebrowPx: round(21 * unit),
    cubePx: round(40 * unit),
    headlinePx: min(round(62 * unit), floor((HEADLINE_LINES * headlineWidthPx) / (config.headline.length * HEADLINE_ADVANCE))),
    headlineWidthPx,
    // why: the chip keeps to the words' column, so a long command is set smaller rather than running under the model
    installPx: min(round(19 * unit), floor(headlineWidthPx / ((config.install.length + 4) * MONO_ADVANCE))),
    modelLeftPx: profile.width - insetPx - modelWidthPx,
    modelWidthPx,
  }
}

/**
 * The colours one hue gives the card: the same three stops the documentation
 * site's cube palette gives a solution on its dark ground.
 *
 * @param hue - The solution's hue in degrees.
 * @returns The face's two gradient stops and the ink text is set in.
 */
function hueColours(hue: number): HueColours {
  return { from: `hsl(${hue} 72% 46%)`, to: `hsl(${hue} 80% 66%)`, ink: `hsl(${hue} 72% 66%)` }
}

/**
 * Build the stylesheet for one card, with its theme resolved into it.
 *
 * @param config - The card as the scene configured it.
 * @param profile - The presentation target being composed for.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns CSS for this card.
 */
function cardStyles(config: SolutionCardConfig, profile: MediaProfile, theme: MediaTheme): string {
  const m = cardMetrics(config, profile)
  const { ink } = hueColours(config.hue)
  return `
.sc-glow {
  position: absolute;
  left: ${round(m.modelLeftPx + m.modelWidthPx * 0.5 - profile.height * 0.55)}px;
  top: ${round(profile.height * 0.5 - profile.height * 0.55)}px;
  width: ${round(profile.height * 1.1)}px;
  height: ${round(profile.height * 1.1)}px;
  border-radius: 50%;
  background: radial-gradient(closest-side, color-mix(in srgb, ${ink} 16%, transparent) 0%, transparent 100%);
}
.sc-site {
  position: absolute;
  left: ${m.insetPx}px;
  top: ${m.insetPx}px;
  display: flex;
  align-items: center;
  gap: ${round(m.sitePx * 0.5)}px;
  font-size: ${m.sitePx}px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: ${theme.text.muted};
}
.sc-site-mark { width: ${round(m.sitePx * 1.3)}px; height: ${round(m.sitePx * 1.3)}px; color: ${theme.accent}; }
.sc-words {
  position: absolute;
  left: ${m.insetPx}px;
  top: ${round(m.insetPx + m.sitePx * 1.3)}px;
  bottom: ${m.insetPx}px;
  width: ${m.headlineWidthPx}px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.sc-eyebrow {
  display: flex;
  align-items: center;
  gap: ${round(m.eyebrowPx * 0.7)}px;
  font-family: ${theme.fonts.mono};
  font-size: ${m.eyebrowPx}px;
  font-weight: 600;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: ${theme.text.muted};
}
.sc-cube { width: ${m.cubePx}px; height: ${m.cubePx}px; flex: none; }
.sc-name { color: ${ink}; }
.sc-dot { color: ${theme.text.faint}; }
.sc-headline {
  margin-top: ${round(m.headlinePx * 0.42)}px;
  font-family: ${DISPLAY};
  font-size: ${m.headlinePx}px;
  line-height: 1.08;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: ${theme.text.strong};
  text-wrap: balance;
}
.sc-install {
  align-self: flex-start;
  margin-top: ${round(m.headlinePx * 0.62)}px;
  padding: ${round(m.installPx * 0.55)}px ${round(m.installPx * 0.85)}px;
  border-radius: ${round(m.installPx * 0.6)}px;
  background: ${theme.surface};
  border: 1px solid ${theme.border};
  font-family: ${theme.fonts.mono};
  font-size: ${m.installPx}px;
  color: ${theme.text.plain};
  white-space: nowrap;
}
.sc-install-prompt { color: ${theme.text.faint}; margin-right: ${round(m.installPx * 0.6)}px; }
.sc-model {
  position: absolute;
  left: ${m.modelLeftPx}px;
  top: ${m.insetPx}px;
  bottom: ${m.insetPx}px;
  width: ${m.modelWidthPx}px;
  display: flex;
  align-items: center;
}
.sc-model svg { width: 100%; height: auto; overflow: visible; }
`
}

/**
 * The stroke, fill and label colour a tone gives a box.
 *
 * @param tone - How much the box stands out.
 * @param ink - The solution's ink.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns The box's paint.
 */
function nodePaint(tone: SolutionTone, ink: string, theme: MediaTheme): NodePaint {
  if (tone === 'core')
    return { stroke: ink, fill: `color-mix(in srgb, ${ink} 16%, ${GROUND})`, text: theme.text.strong, width: 2.5, dash: '' }
  if (tone === 'lit')
    return { stroke: ink, fill: `color-mix(in srgb, ${ink} 10%, ${GROUND})`, text: theme.text.strong, width: 1.6, dash: '' }
  if (tone === 'plain') return { stroke: theme.border, fill: theme.surface, text: theme.text.plain, width: 1.4, dash: '' }
  return { stroke: theme.border, fill: GROUND, text: theme.text.faint, width: 1.4, dash: '5 5' }
}

/**
 * The colour and weight a tone gives a wire.
 *
 * @param tone - How much the wire stands out.
 * @param ink - The solution's ink.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns The wire's stroke and width.
 */
function linkPaint(tone: SolutionTone, ink: string, theme: MediaTheme): LinkPaint {
  if (tone === 'core' || tone === 'lit') return { stroke: ink, width: 2.2 }
  if (tone === 'plain') return { stroke: theme.text.faint, width: 1.6 }
  return { stroke: theme.border, width: 1.4 }
}

/**
 * One box of the model, with its label, its note and, for the central box,
 * the solution's mark.
 *
 * @param node - The box.
 * @param config - The card, for its mark and hue.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup for the box.
 */
function renderNode(node: SolutionNode, config: SolutionCardConfig, theme: MediaTheme): string {
  const { ink } = hueColours(config.hue)
  const paint = nodePaint(node.tone, ink, theme)
  const width = node.width ?? NODE_WIDTH
  const height = node.height ?? NODE_HEIGHT + (node.note === undefined ? 0 : NOTE_HEIGHT)
  const left = node.x - width / 2
  const top = node.y - height / 2
  const markSize = 26
  const labelY = node.note === undefined ? node.y + 6 : node.y - 4
  const labelX = node.mark ? node.x + markSize / 2 + 4 : node.x
  const parts = [
    // why: the wires run centre to centre beneath the boxes, so every box is backed opaque before its own, possibly translucent, fill
    `<rect x="${left}" y="${top}" width="${width}" height="${height}" rx="12" fill="${GROUND}"/>`,
    `<rect x="${left}" y="${top}" width="${width}" height="${height}" rx="12" fill="${paint.fill}" stroke="${paint.stroke}" stroke-width="${paint.width}"${paint.dash === '' ? '' : ` stroke-dasharray="${paint.dash}"`}/>`,
  ]
  if (node.mark) {
    parts.push(renderMarkAt(config.mark, labelX - node.label.length * 5.4 - markSize / 2 - 6, labelY - 6, markSize, ink))
  }
  parts.push(
    `<text x="${labelX}" y="${labelY}" text-anchor="middle" font-family="${theme.fonts.mono}" font-size="17" font-weight="600" fill="${paint.text}">${escapeHtml(node.label)}</text>`
  )
  if (node.note !== undefined) {
    parts.push(
      `<text x="${node.x}" y="${node.y + 20}" text-anchor="middle" font-family="${theme.fonts.mono}" font-size="13" fill="${node.tone === 'dim' ? theme.text.faint : theme.text.muted}">${escapeHtml(node.note)}</text>`
    )
  }
  if (node.flag) {
    parts.push(`<circle cx="${left + width - 10}" cy="${top + 10}" r="5" fill="${theme.tones.warning}"/>`)
  }
  return parts.join('')
}

/**
 * How the solution works, drawn as boxes and wires on the model's own grid,
 * scaled as one piece into the right half of the card.
 *
 * @param model - The picture.
 * @param config - The card, for its mark and hue.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns SVG markup for the model.
 */
function renderModel(model: SolutionModel, config: SolutionCardConfig, theme: MediaTheme): string {
  const { ink } = hueColours(config.hue)
  const byId = createMap(model.nodes.map((node) => [node.id, node] as const))
  const frames = model.frames.map(
    (frame) =>
      `<rect x="${frame.x}" y="${frame.y}" width="${frame.width}" height="${frame.height}" rx="16" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1.4"/>` +
      `<line x1="${frame.x}" y1="${frame.y + 40}" x2="${frame.x + frame.width}" y2="${frame.y + 40}" stroke="${theme.rule}" stroke-width="1.2"/>` +
      [0, 1, 2]
        .map((i) => `<circle cx="${frame.x + 22 + i * 16}" cy="${frame.y + 20}" r="4.5" fill="${theme.chrome.buttons[i]}" opacity=".85"/>`)
        .join('') +
      `<rect x="${frame.x + 82}" y="${frame.y + 9}" width="${frame.width - 104}" height="22" rx="11" fill="${theme.surfaceRaised}"/>` +
      `<text x="${frame.x + 96}" y="${frame.y + 25}" font-family="${theme.fonts.mono}" font-size="13" fill="${theme.text.muted}">${escapeHtml(frame.label)}</text>`
  )
  const links = model.links.map((link) => {
    const from = byId.get(link.from)
    const to = byId.get(link.to)
    if (from === undefined || to === undefined) return ''
    const paint = linkPaint(link.tone, ink, theme)
    return `<line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" stroke="${paint.stroke}" stroke-width="${paint.width}" stroke-linecap="round"${link.dashed ? ' stroke-dasharray="6 6"' : ''}/>`
  })
  const caption =
    model.caption === undefined
      ? ''
      : `<text x="0" y="14" font-family="${theme.fonts.mono}" font-size="15" fill="${theme.text.muted}">${escapeHtml(model.caption)}</text>`
  const footnote =
    model.footnote === undefined
      ? ''
      : `<text x="${model.width / 2}" y="${model.height - 4}" text-anchor="middle" font-family="${theme.fonts.sans}" font-size="15" fill="${theme.text.muted}">${escapeHtml(model.footnote)}</text>`
  return `<svg viewBox="0 0 ${model.width} ${model.height}" aria-hidden="true">${caption}${frames.join('')}${links.join('')}${model.nodes.map((node) => renderNode(node, config, theme)).join('')}${footnote}</svg>`
}

/**
 * The brand cube, small, with the solution's face in its hue and the other
 * two plain: the same glyph the site's solution pages open with.
 *
 * @param config - The card, for its cube and hue.
 * @returns SVG markup for the glyph.
 */
function renderCube(config: SolutionCardConfig): string {
  const { from, to } = hueColours(config.hue)
  const lit = config.cube.faces.find((face) => face.lit)
  const [x1, y1, x2, y2] = lit?.vector ?? [0, 1, 1, 0]
  const faces = config.cube.faces
    .map((face) => {
      const points = face.points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
      return `<polygon points="${points}" fill="${face.lit ? 'url(#sc-face)' : '#334155'}" stroke="${GROUND}" stroke-width="6" stroke-linejoin="round"/>`
    })
    .join('')
  return `<svg class="sc-cube" viewBox="${config.cube.viewBox}" aria-hidden="true"><defs><linearGradient id="sc-face" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>${faces}</svg>`
}

/**
 * A solution, composed as the image a link to its page is shared with.
 *
 * The words on the left say what it is and what it does in one line large
 * enough to read in a chat thumbnail, over the command that installs it. The
 * model on the right shows how it works, drawn in the solution's hue with the
 * same boxes and wires its page draws. It holds still: a preview is one image.
 */
export const solutionCardStage: Stage<SolutionCardConfig> = defineStage<SolutionCardConfig>({
  id: 'solution-card',

  styles: cardStyles,

  durationMs(): number {
    return 0
  },

  frame({ config, theme }): string {
    return `<div class="sc-glow"></div>
    <div class="sc-site">${renderMark(config.siteMark, 'sc-site-mark')}<span>${escapeHtml(config.site)}</span></div>
    <div class="sc-words">
      <div class="sc-eyebrow">${renderCube(config)}<span class="sc-name">${escapeHtml(config.name)}</span><span class="sc-dot">·</span><span>${escapeHtml(config.descriptor)}</span></div>
      <div class="sc-headline">${escapeHtml(config.headline)}</div>
      <div class="sc-install"><span class="sc-install-prompt">$</span>${escapeHtml(config.install)}</div>
    </div>
    <div class="sc-model">${renderModel(config.model, config, theme)}</div>`
  },
})
