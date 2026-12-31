import type { MediaProfile } from '../models/profile'
import type { Stage } from '../models/stage'
import type { MediaTheme } from '../models/theme'
import type { WorkshopConfig, WorkshopModule } from '../models/workshop'
import { cos, PI, sin } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { defineStage } from '../stage/define-stage'

/** Width of the grid the drawing is laid out on; the frame scales it. */
const GRID_W = 832

/** Height of the grid the drawing is laid out on. */
const GRID_H = 440

/** Where the floor runs. */
const FLOOR_Y = 400

/**
 * The `d` of a gear: teeth around a rim, closed.
 *
 * @param cx - Centre, horizontally.
 * @param cy - Centre, vertically.
 * @param r - Radius at the tips of the teeth.
 * @param teeth - How many teeth.
 * @returns The path data.
 */
function gearPath(cx: number, cy: number, r: number, teeth: number): string {
  const inner = r * 0.78
  const points: string[] = []
  for (let index = 0; index < teeth * 4; index++) {
    const angle = (index / (teeth * 4)) * 2 * PI
    const radius = index % 4 < 2 ? r : inner
    points.push(`${(cx + radius * cos(angle)).toFixed(1)} ${(cy + radius * sin(angle)).toFixed(1)}`)
  }
  return `M ${points.join(' L ')} Z`
}

/**
 * Draw a gear with its hub.
 *
 * @param cx - Centre, horizontally.
 * @param cy - Centre, vertically.
 * @param r - Radius at the tips of the teeth.
 * @param teeth - How many teeth.
 * @param className - What it is drawn with.
 * @returns SVG markup for the gear.
 */
function renderGear(cx: number, cy: number, r: number, teeth: number, className: string): string {
  return `<path class="${className}" d="${gearPath(cx, cy, r, teeth)}"/><circle class="${className}" cx="${cx}" cy="${cy}" r="${(r * 0.3).toFixed(1)}"/>`
}

/**
 * Draw a small key, bow to the left.
 *
 * @param x - Centre of the bow, horizontally.
 * @param y - Centre of the bow, vertically.
 * @returns SVG markup for the key.
 */
function renderKey(x: number, y: number): string {
  return `<g class="ws-key"><circle cx="${x}" cy="${y}" r="5"/><path d="M ${x + 5} ${y} L ${x + 19} ${y} M ${x + 15} ${y} L ${x + 15} ${y + 4} M ${x + 19} ${y} L ${x + 19} ${y + 5}"/></g>`
}

/**
 * Draw one module of the machine, with its key when it carries one.
 *
 * @param module - The module's place and mark.
 * @returns SVG markup for the module.
 */
function renderModule(module: WorkshopModule): string {
  const face = `<rect class="ws-module" x="${module.x}" y="${module.y}" width="${module.w}" height="${module.h}" rx="5"/>`
  const seam =
    module.h > 46 ? `<path class="ws-detail" d="M ${module.x + 8} ${module.y + 12} L ${module.x + module.w - 8} ${module.y + 12}"/>` : ''
  return `${face}${seam}${module.key === true ? renderKey(module.x + module.w / 2 - 7, module.y + module.h / 2 + 4) : ''}`
}

/**
 * The workshop: a small house-shaped room, the floor and the pitched roof
 * the article's opening image drew from outside, with one window on the back
 * wall.
 *
 * @returns SVG markup for the room.
 */
function renderRoom(): string {
  return `<path class="ws-room" d="M 112 ${FLOOR_Y} L 112 146 L 416 46 L 720 146 L 720 ${FLOOR_Y}"/>
    <path class="ws-floor" d="M 64 ${FLOOR_Y} L 768 ${FLOOR_Y}"/>
    <rect class="ws-room ws-thin" x="140" y="188" width="46" height="40" rx="3"/>
    <path class="ws-room ws-thin" d="M 163 188 L 163 228 M 140 208 L 186 208"/>`
}

/**
 * What runs behind the machine's faces: a chimney forced up through the roof,
 * pipes run into the walls, and a gear rising over the top.
 *
 * @returns SVG markup for the fittings behind the modules.
 */
function renderBehind(): string {
  const pipes = [
    'M 470 120 L 470 14',
    'M 336 130 L 336 78 L 466 78',
    'M 712 214 L 744 214',
    'M 300 386 L 286 386 L 286 400',
    'M 612 300 L 620 300',
  ]
    .map((d) => `<path class="ws-pipe" d="${d}"/>`)
    .join('')
  return `${pipes}<rect class="ws-module" x="458" y="6" width="24" height="10" rx="2"/>${renderGear(440, 97, 22, 10, 'ws-gear')}`
}

/**
 * What sits on the machine's faces: gauges and a gear.
 *
 * @returns SVG markup for the fittings in front of the modules.
 */
function renderFaces(): string {
  const gauges = [
    [420, 330, 12],
    [662, 262, 10],
    [552, 200, 9],
  ]
    .map(
      ([x = 0, y = 0, r = 0]) =>
        `<circle class="ws-module" cx="${x}" cy="${y}" r="${r}"/><path class="ws-detail" d="M ${x} ${y} L ${x + r * 0.6} ${y - r * 0.55}"/>`
    )
    .join('')
  return `${renderGear(572, 344, 16, 8, 'ws-gear')}${gauges}`
}

/**
 * The engineer: small beside the machine, holding up a plaque too small to
 * name it, and blank.
 *
 * @returns SVG markup for the figure.
 */
function renderEngineer(): string {
  return `<g class="ws-figure">
      <circle cx="252" cy="304" r="12"/>
      <path d="M 252 316 L 252 362 M 252 362 L 240 ${FLOOR_Y - 1} M 252 362 L 264 ${FLOOR_Y - 1} M 252 328 L 238 352 M 252 328 L 270 338"/>
    </g>
    <rect class="ws-plaque" x="268" y="326" width="20" height="13" rx="2"/>`
}

/**
 * The workbench, and the modest mechanism on it: two gears and a crank, the
 * one part of the drawing in the accent.
 *
 * @returns SVG markup for the bench.
 */
function renderBench(): string {
  return `<path class="ws-room" d="M 124 352 L 214 352 M 132 352 L 132 ${FLOOR_Y} M 206 352 L 206 ${FLOOR_Y}"/>
    ${renderGear(150, 334, 12, 8, 'ws-small')}${renderGear(172, 341, 7, 6, 'ws-small')}
    <path class="ws-small" d="M 172 341 L 187 327"/><circle class="ws-small" cx="188" cy="326" r="2.5"/>`
}

/**
 * Build the stylesheet for the workshop, with its theme resolved into it.
 *
 * @param _config - The workshop as the scene configured it.
 * @param _profile - The presentation target being composed for.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns CSS for this workshop.
 */
function workshopStyles(_config: WorkshopConfig, _profile: MediaProfile, theme: MediaTheme): string {
  return `
.ws-frame { position: absolute; inset: 0; }
.ws-svg { position: absolute; inset: 0; }
.ws-room { fill: none; stroke: ${theme.text.muted}; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
.ws-thin { stroke-width: 1.4; }
.ws-floor { stroke: ${theme.text.faint}; stroke-width: 2; stroke-linecap: round; }
.ws-module { fill: ${theme.surface}; stroke: ${theme.text.faint}; stroke-width: 1.4; }
.ws-detail { fill: none; stroke: ${theme.border}; stroke-width: 1.2; stroke-linecap: round; }
.ws-pipe { fill: none; stroke: ${theme.text.faint}; stroke-width: 5; stroke-linecap: round; stroke-linejoin: round; }
.ws-gear { fill: ${theme.surfaceRaised}; stroke: ${theme.text.faint}; stroke-width: 1.4; stroke-linejoin: round; }
.ws-key { fill: none; stroke: ${theme.text.muted}; stroke-width: 1.6; stroke-linecap: round; }
.ws-figure { fill: none; stroke: ${theme.text.strong}; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
.ws-plaque { fill: ${theme.surfaceRaised}; stroke: ${theme.accent}; stroke-width: 1.8; }
.ws-small { fill: none; stroke: ${theme.accent}; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
`
}

/**
 * "Ownership without simplification": an engineer beside a machine that
 * fills a small workshop to the roof, holding a tiny blank plaque, with a
 * modest mechanism on the workbench.
 *
 * Nothing is labelled. The machine is drawn in the page's quiet greys and
 * crowds the room until its chimney goes through the roof; the only colour
 * is on the plaque the engineer holds and on the small mechanism on the
 * bench, which is the drawing's answer.
 */
export const workshopStage: Stage<WorkshopConfig> = defineStage<WorkshopConfig>({
  id: 'workshop',

  styles: workshopStyles,

  durationMs(): number {
    return 0
  },

  frame({ config, profile }): string {
    return `<div class="ws-frame">
      <svg class="ws-svg" viewBox="0 0 ${GRID_W} ${GRID_H}" width="${profile.width}" height="${profile.height}" aria-hidden="true">
        ${renderRoom()}
        ${renderBehind()}
        ${config.modules.map(renderModule).join('')}
        ${renderFaces()}
        <rect class="ws-module" x="296" y="370" width="420" height="30" rx="4"/>
        ${renderBench()}
        ${renderEngineer()}
      </svg>
    </div>`
  },
})
