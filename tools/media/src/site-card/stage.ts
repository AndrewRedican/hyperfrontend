import type { MediaProfile } from '../models/profile'
import type { SiteCardConfig, SiteSolution } from '../models/site-card'
import type { Stage } from '../models/stage'
import type { MediaTheme } from '../models/theme'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { cos, PI, round, sin } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { renderMark } from '../banner/mark'
import { escapeHtml } from '../lib/escape-html'
import { defineStage } from '../stage/define-stage'

/** The display face the headline is set in, with the theme's sans behind it. */
const DISPLAY = "'Lexend', 'Inter', 'Liberation Sans', 'DejaVu Sans', Helvetica, Arial, sans-serif"

/** The card's own dark ground, the same the solution cards are drawn on, which the cube's outline is cut in. */
const GROUND = '#0b1220'

/** The fill of a plate no solution holds. */
const PLAIN_PLATE = '#334155'

/** The colours a solution's hue gives the card. */
interface HueColours {
  /** The first stop of its plate's gradient. */
  from: string
  /** The last stop of its plate's gradient. */
  to: string
  /** The colour its name is set in. */
  ink: string
}

/** How the card is sized for the frame it is drawn in. */
interface SiteCardMetrics {
  /** Margin between the content and the edge of the frame. */
  insetPx: number
  /** Font size of the site's name, and the side of its mark. */
  sitePx: number
  /** Font size of the headline. */
  headlinePx: number
  /** Width the words may take before they wrap. */
  wordsWidthPx: number
  /** Font size of the line under the headline. */
  leadPx: number
  /** Font size of each solution's name and descriptor. */
  solutionPx: number
  /** Side of the small cube beside each solution. */
  glyphPx: number
  /** Left edge of the large cube's column. */
  cubeLeftPx: number
  /** Width of the large cube's column. */
  cubeWidthPx: number
}

/**
 * Size the card for the frame it is drawn in.
 *
 * Everything scales from the height, as the solution cards do, so the card
 * keeps its proportions at any size a preview is drawn at. The words take the
 * left and the cube the right, both clear of the strip a 2:1 preview crops
 * from the top and the bottom.
 *
 * @param profile - The presentation target being composed for.
 * @returns Every measurement the renderer needs.
 */
function cardMetrics(profile: MediaProfile): SiteCardMetrics {
  const unit = profile.height / 630
  const insetPx = round(64 * unit)
  const cubeWidthPx = round(420 * unit)
  return {
    insetPx,
    sitePx: round(24 * unit),
    headlinePx: round(76 * unit),
    wordsWidthPx: round(600 * unit),
    leadPx: round(24 * unit),
    solutionPx: round(20 * unit),
    glyphPx: round(34 * unit),
    cubeLeftPx: profile.width - insetPx - cubeWidthPx,
    cubeWidthPx,
  }
}

/**
 * The colours one hue gives the card: the same three stops the solution cards
 * and the documentation site's cube palette give a solution on a dark ground.
 *
 * @param hue - The solution's hue in degrees.
 * @returns The plate's two gradient stops and the ink its name is set in.
 */
function hueColours(hue: number): HueColours {
  return { from: `hsl(${hue} 72% 46%)`, to: `hsl(${hue} 80% 66%)`, ink: `hsl(${hue} 72% 66%)` }
}

/**
 * Build the stylesheet for the card, with its theme resolved into it.
 *
 * @param config - The card as the scene configured it.
 * @param profile - The presentation target being composed for.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns CSS for the card.
 */
function cardStyles(config: SiteCardConfig, profile: MediaProfile, theme: MediaTheme): string {
  const m = cardMetrics(profile)
  const centreX = m.cubeLeftPx + m.cubeWidthPx / 2
  const glowPx = round(profile.height * 0.62)
  // why: one soft light per solution, set around the cube in the order its plates face, so the ground behind it carries all three hues without a hard edge between them
  const glows = config.solutions
    .map((solution, index) => {
      const angle = (index / config.solutions.length) * 2 * PI - PI / 2
      const x = round(centreX + cos(angle) * profile.height * 0.16 - glowPx / 2)
      const y = round(profile.height / 2 + sin(angle) * profile.height * 0.16 - glowPx / 2)
      return `.st-glow-${solution.id} { left: ${x}px; top: ${y}px; background: radial-gradient(closest-side, color-mix(in srgb, ${hueColours(solution.hue).ink} 15%, transparent) 0%, transparent 100%); }`
    })
    .join('\n')
  return `
.st-glow { position: absolute; width: ${glowPx}px; height: ${glowPx}px; border-radius: 50%; }
${glows}
.st-site {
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
.st-site-mark { width: ${round(m.sitePx * 1.3)}px; height: ${round(m.sitePx * 1.3)}px; color: ${theme.accent}; }
.st-words {
  position: absolute;
  left: ${m.insetPx}px;
  top: ${round(m.insetPx + m.sitePx * 1.3)}px;
  bottom: ${m.insetPx}px;
  width: ${m.wordsWidthPx}px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.st-headline {
  font-family: ${DISPLAY};
  font-size: ${m.headlinePx}px;
  line-height: 1.04;
  font-weight: 700;
  letter-spacing: -0.025em;
  color: ${theme.text.strong};
  text-wrap: balance;
}
.st-lead {
  margin-top: ${round(m.leadPx * 0.8)}px;
  font-size: ${m.leadPx}px;
  line-height: 1.35;
  color: ${theme.text.muted};
}
.st-solutions {
  margin-top: ${round(m.leadPx * 1.5)}px;
  display: flex;
  flex-direction: column;
  gap: ${round(m.solutionPx * 0.7)}px;
}
.st-solution {
  display: flex;
  align-items: center;
  gap: ${round(m.solutionPx * 0.7)}px;
  font-family: ${theme.fonts.mono};
  font-size: ${m.solutionPx}px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: ${theme.text.muted};
}
.st-glyph { width: ${m.glyphPx}px; height: ${m.glyphPx}px; flex: none; }
.st-dot { color: ${theme.text.faint}; }
.st-cube {
  position: absolute;
  left: ${m.cubeLeftPx}px;
  top: ${m.insetPx}px;
  bottom: ${m.insetPx}px;
  width: ${m.cubeWidthPx}px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.st-cube svg { width: 80%; height: auto; overflow: visible; }
`
}

/**
 * A gradient for one solution's plate, running the way its role's gradient runs on the site.
 *
 * @param id - What the plates filled with it refer to it by.
 * @param hue - The solution's hue.
 * @param vector - The gradient's direction.
 * @returns SVG markup for the gradient.
 */
function plateGradient(id: string, hue: number, vector: readonly [number, number, number, number]): string {
  const { from, to } = hueColours(hue)
  const [x1, y1, x2, y2] = vector
  return `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`
}

/**
 * A plate as a polygon of its projected corners.
 *
 * @param points - The plate's corners.
 * @param fill - What it is filled with.
 * @param outline - The width of the ground-coloured cut around it.
 * @returns SVG markup for the plate.
 */
function plate(points: readonly (readonly [number, number])[], fill: string, outline: number): string {
  const corners = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  return `<polygon points="${corners}" fill="${fill}" stroke="${GROUND}" stroke-width="${outline}" stroke-linejoin="round"/>`
}

/**
 * The brand cube drawn large, every solution's plate in its own hue: the cube
 * the home page opens with, a face for each solution.
 *
 * @param config - The card, for its cube and its solutions' hues.
 * @returns SVG markup for the cube.
 */
function renderCube(config: SiteCardConfig): string {
  const hueOf = createMap(config.solutions.map((solution) => [solution.id, solution.hue] as const))
  const gradients = config.cube.faces
    .map((face) => {
      const hue = face.solution === null ? undefined : hueOf.get(face.solution)
      return hue === undefined ? '' : plateGradient(`st-plate-${face.solution}`, hue, face.vector)
    })
    .join('')
  const plates = config.cube.faces
    .map((face) => {
      const lit = face.solution !== null && hueOf.has(face.solution)
      return plate(face.points, lit ? `url(#st-plate-${face.solution})` : PLAIN_PLATE, 10)
    })
    .join('')
  return `<svg viewBox="${config.cube.viewBox}" aria-hidden="true"><defs>${gradients}</defs>${plates}</svg>`
}

/**
 * One solution's line: the small cube with its plate lit, its name in its
 * ink, and what kind of thing it is.
 *
 * @param solution - The solution the line names, with its hue and its small cube.
 * @returns HTML for the line.
 */
function renderSolution(solution: SiteSolution): string {
  const { ink } = hueColours(solution.hue)
  const lit = solution.cube.faces.find((face) => face.lit)
  const gradient = plateGradient(`st-glyph-${solution.id}`, solution.hue, lit?.vector ?? [0, 1, 1, 0])
  const plates = solution.cube.faces.map((face) => plate(face.points, face.lit ? `url(#st-glyph-${solution.id})` : PLAIN_PLATE, 6)).join('')
  const glyph = `<svg class="st-glyph" viewBox="${solution.cube.viewBox}" aria-hidden="true"><defs>${gradient}</defs>${plates}</svg>`
  return `<div class="st-solution">${glyph}<span style="color: ${ink}">${escapeHtml(solution.name)}</span><span class="st-dot">·</span><span>${escapeHtml(solution.descriptor)}</span></div>`
}

/**
 * The site, composed as the image a link to any of its pages without a card
 * of its own is shared with.
 *
 * The words on the left are the claim the home page opens with, what the
 * project is, and the three solutions it offers, each in its hue. The cube on
 * the right is the one the home page draws, a plate for each solution. It
 * holds still: a preview is one image.
 */
export const siteCardStage: Stage<SiteCardConfig> = defineStage<SiteCardConfig>({
  id: 'site-card',

  styles: cardStyles,

  durationMs(): number {
    return 0
  },

  frame({ config }): string {
    return `${config.solutions.map((solution) => `<div class="st-glow st-glow-${solution.id}"></div>`).join('')}
    <div class="st-site">${renderMark(config.siteMark, 'st-site-mark')}<span>${escapeHtml(config.site)}</span></div>
    <div class="st-words">
      <div class="st-headline">${escapeHtml(config.headline)}</div>
      <div class="st-lead">${escapeHtml(config.lead)}</div>
      <div class="st-solutions">${config.solutions.map(renderSolution).join('')}</div>
    </div>
    <div class="st-cube">${renderCube(config)}</div>`
  },
})
