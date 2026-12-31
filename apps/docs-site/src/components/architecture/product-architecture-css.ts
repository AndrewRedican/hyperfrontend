import type { ProductId } from '@/lib/products'
import { cubePaletteCss } from '@/lib/brand-cube/palette'
import { themed } from './architecture-css'

/** The page element the stylesheet is scoped to. */
const SCOPE = '.product-architecture'

/**
 * The rules for the figures' parts: cards, wires, the transit lines, the
 * timeline, the sockets and plugs, the stack's layers and the sealed hops.
 *
 * @returns CSS text
 */
function figureRules(): string {
  return [
    themed('.pa-station', 'border-color', 'var(--color-slate-200)', 'var(--color-slate-700)'),
    themed('.pa-station', 'background-color', '#ffffff', 'var(--color-slate-900)'),
    '.pa-own{border-color:color-mix(in srgb,var(--pa-ink) 50%,transparent)!important;background-color:color-mix(in srgb,var(--pa-ink) 9%,transparent)!important}',
    '.pa-band{border-color:color-mix(in srgb,var(--pa-ink) 35%,transparent);background-color:color-mix(in srgb,var(--pa-ink) 6%,transparent)}',
    themed('.pa-wire,.pa-head', 'stroke', 'var(--color-slate-400)', 'var(--color-slate-500)'),
    themed('.pa-wire-line', 'border-color', 'var(--color-slate-400)', 'var(--color-slate-500)'),
    '.pa-wire,.pa-head{fill:none;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}',
    '.pa-wire-dashed{stroke-dasharray:3 4}',
    themed('.pa-divider', 'border-color', 'var(--color-slate-200)', 'var(--color-slate-800)'),

    '.pa-line-affected,.pa-line-run{fill:none;stroke-width:6;stroke-linecap:round;stroke-linejoin:round}',
    '.pa-line-affected{stroke:var(--pa-ink)}',
    themed('.pa-line-run', 'stroke', 'var(--color-slate-700)', 'var(--color-slate-300)'),
    themed('.pa-stop', 'fill', '#ffffff', 'var(--color-slate-950)'),
    themed('.pa-stop', 'stroke', 'var(--color-slate-800)', 'var(--color-slate-100)'),
    '.pa-stop{stroke-width:2.5}',
    '.pa-svg-title{font-family:var(--font-display);font-size:13px;font-weight:600}',
    '.pa-svg-mono{font-family:var(--font-mono);font-size:12.5px;font-weight:600}',
    '.pa-svg-note{font-size:11.5px}',
    themed('.pa-svg-title,.pa-svg-mono', 'fill', 'var(--color-slate-900)', '#ffffff'),
    themed('.pa-svg-note', 'fill', 'var(--color-slate-500)', 'var(--color-slate-400)'),

    '.pa-rail::before{content:"";position:absolute;left:.8125rem;top:.75rem;bottom:.75rem;width:2px;background:color-mix(in srgb,var(--pa-ink) 30%,transparent)}',
    '.pa-rung-dot{border:2px solid var(--pa-ink);color:var(--pa-ink)}',
    themed('.pa-rung-dot', 'background-color', '#ffffff', 'var(--color-slate-900)'),
    '.pa-part{color:var(--pa-ink);background-color:color-mix(in srgb,var(--pa-ink) 12%,transparent)}',
    '.pa-answer{color:var(--pa-ink)}',
    '.pa-exit{fill:none;stroke:currentColor;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}',
    '.pa-task-passed{border-color:color-mix(in srgb,var(--color-emerald-500) 45%,transparent);color:var(--color-emerald-700)}',
    '.dark .pa-task-passed{color:var(--color-emerald-300)}',
    '.pa-task-failed{border-color:color-mix(in srgb,var(--color-rose-500) 50%,transparent);color:var(--color-rose-700);background-color:color-mix(in srgb,var(--color-rose-500) 8%,transparent)}',
    '.dark .pa-task-failed{color:var(--color-rose-300)}',
    '.pa-task-skipped{border-style:dashed;text-decoration:line-through;opacity:.6}',
    themed('.pa-task-skipped', 'border-color', 'var(--color-slate-300)', 'var(--color-slate-600)'),

    themed('.pa-entry', 'border-color', 'var(--color-slate-300)', 'var(--color-slate-600)'),
    themed('.pa-entry', 'background-color', '#ffffff', 'var(--color-slate-950)'),
    '.pa-entry:hover,.pa-entry:focus-visible{border-color:var(--pa-ink)}',
    '.pa-entry-mark{fill:none;stroke:var(--pa-ink);stroke-width:1.2;stroke-linejoin:round;stroke-linecap:round}',
    '.pa-team-feature{color:var(--pa-ink)}',

    themed('.pa-layer', 'border-color', 'var(--color-slate-200)', 'var(--color-slate-700)'),
    themed('.pa-layer', 'background-color', '#ffffff', 'var(--color-slate-900)'),
    '.pa-slab-optional path{stroke:currentColor;stroke-width:1;stroke-dasharray:2 2;stroke-linejoin:round}',

    '.pa-sealed,.pa-key-sealed{border-color:color-mix(in srgb,var(--pa-ink) 45%,transparent)!important;background-color:color-mix(in srgb,var(--pa-ink) 10%,transparent)!important}',
    themed('.pa-key-plain', 'border-color', 'var(--color-slate-300)', 'var(--color-slate-600)'),
    '.pa-lock{fill:none;stroke:var(--pa-ink);stroke-width:1.3;stroke-linejoin:round}',
    '.pa-file{fill:none;stroke:var(--pa-ink);stroke-width:1.1;stroke-linejoin:round}',
  ].join('')
}

/**
 * The rules for the document around the figures: principles as numbered
 * cards, the numbered principles that are their own headings, good and bad
 * examples, and table headers tinted in the product's hue.
 *
 * @returns CSS text
 */
function documentRules(): string {
  const principles = `${SCOPE} .pa-doc h2[id="design-principles"] + ol`
  const steps = `${SCOPE} .pa-doc h2[id="data-flow"] ~ ol:not(h2[id="data-flow"] ~ h2 ~ ol)`
  return [
    `${principles}{list-style:none;padding:0;margin-left:0;counter-reset:principle;display:grid;gap:.75rem}`,
    `${principles} > li{counter-increment:principle;position:relative;margin:0;padding:1rem 1.25rem 1rem 3.5rem;border:1px solid;border-radius:1rem}`,
    `${principles} > li::marker{content:none}`,
    `${principles} > li > p{margin:0}`,
    `${principles} > li > p + p{margin-top:.75rem}`,
    `${principles} > li::before{content:counter(principle,decimal-leading-zero);position:absolute;left:1.15rem;top:1.05rem;font-family:var(--font-mono);font-size:.8rem;font-weight:600;color:var(--pa-ink)}`,
    themed(`${principles} > li`, 'border-color', 'var(--color-slate-200)', 'var(--color-slate-800)'),
    themed(`${principles} > li`, 'background-color', 'rgb(255 255 255 / .7)', 'rgb(15 23 42 / .5)'),
    `${steps}{list-style:none;counter-reset:step;margin:2rem 0;padding:1.25rem;border:1px solid;border-radius:1rem}`,
    themed(steps, 'border-color', 'var(--color-slate-200)', 'var(--color-slate-800)'),
    themed(steps, 'background-color', 'rgb(255 255 255 / .7)', 'rgb(15 23 42 / .5)'),
    `${steps} > li{counter-increment:step;position:relative;margin:0;padding:0 0 1.25rem 2.5rem}`,
    `${steps} > li:last-child{padding-bottom:0}`,
    `${steps} > li::marker{content:none}`,
    `${steps} > li::before{content:counter(step);position:absolute;z-index:1;left:0;top:0;display:flex;align-items:center;justify-content:center;width:1.75rem;height:1.75rem;border:2px solid var(--pa-ink);border-radius:9999px;color:var(--pa-ink);font-family:var(--font-mono);font-size:.7rem;font-weight:600;line-height:1;font-variant-numeric:tabular-nums}`,
    themed(`${steps} > li::before`, 'background-color', '#ffffff', 'var(--color-slate-900)'),
    `${steps} > li:not(:last-child)::after{content:"";position:absolute;left:.8125rem;top:1.75rem;bottom:0;width:2px;background:color-mix(in srgb,var(--pa-ink) 30%,transparent)}`,
    `${SCOPE} .pa-doc thead th{background-color:color-mix(in srgb,var(--pa-ink) 8%,transparent)}`,
    `${SCOPE} .pa-doc tbody td:first-child{font-weight:500}`,
    themed(`${SCOPE} .pa-doc tbody td:first-child`, 'color', 'var(--color-slate-900)', 'var(--color-slate-100)'),
  ].join('')
}

/**
 * A product architecture page's stylesheet: the cube palette in both themes,
 * the product's hue as `--pa-ink`, and the rules for the figures and the
 * document. The figures name only these classes and properties, so the server
 * renders one page and the theme class picks its colours.
 *
 * @param product - Whose page
 * @param hues - Each product's hue in degrees
 * @returns CSS text
 */
export function productArchitectureCss(product: ProductId, hues: Record<ProductId, number>): string {
  return [
    cubePaletteCss(SCOPE, hues),
    `${SCOPE}{--pa-ink:var(--cube-${product}-ink)}`,
    themed('.eco-ghost', 'stroke', 'var(--color-slate-300)', 'var(--color-slate-700)'),
    '.eco-ghost{fill:none;stroke-width:1.5;stroke-dasharray:4 4;stroke-linejoin:round}',
    figureRules(),
    documentRules(),
  ].join('')
}
