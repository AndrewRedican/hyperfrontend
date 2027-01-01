import type { ProductId } from '@/lib/products'
import { themed } from '@/components/architecture/architecture-css'
import { cubePaletteCss } from '@/lib/brand-cube/palette'

/** The page element the stylesheet is scoped to. */
export const WORKSPACE_SCOPE = '.workspace-product'

/**
 * The Workspace page's stylesheet: the cube palette in both themes, the
 * product's hue as `--wp-ink`, the tinted bands, and the rules for the line
 * a change travels, its stops, the command lines and the run card. The
 * components name only these classes, so the server renders one page and
 * the theme class picks its colours.
 *
 * @param hues - Each product's hue in degrees
 * @returns CSS text
 */
export function workspaceCss(hues: Record<ProductId, number>): string {
  const scope = WORKSPACE_SCOPE
  return [
    cubePaletteCss(scope, hues),
    `${scope}{--wp-ink:var(--cube-workspace-ink)}`,
    `${scope} .wp-ink{color:var(--wp-ink)}`,
    `${scope} .wp-dot{background-color:var(--wp-ink)}`,
    themed(
      `${scope} .wp-band`,
      'background-color',
      'color-mix(in srgb,var(--wp-ink) 4%,#f8fafc)',
      'color-mix(in srgb,var(--wp-ink) 6%,#0b1120)'
    ),

    `${scope} .wp-card{border:1px solid;border-radius:1rem}`,
    themed(`${scope} .wp-card`, 'border-color', 'var(--color-slate-200)', 'var(--color-slate-800)'),
    themed(`${scope} .wp-card`, 'background-color', '#ffffff', 'var(--color-slate-900)'),
    `${scope} a.wp-card{transition:border-color .15s}`,
    `${scope} a.wp-card:hover,${scope} a.wp-card:focus-visible{border-color:color-mix(in srgb,var(--wp-ink) 60%,transparent)}`,

    `${scope} .wp-command{font-family:var(--font-mono);border:1px solid;border-radius:.625rem}`,
    themed(`${scope} .wp-command`, 'border-color', 'var(--color-slate-200)', 'var(--color-slate-700)'),
    themed(`${scope} .wp-command`, 'background-color', 'var(--color-slate-50)', 'var(--color-slate-950)'),
    themed(`${scope} .wp-command`, 'color', 'var(--color-slate-800)', 'var(--color-slate-200)'),
    `${scope} .wp-prompt{color:var(--wp-ink);user-select:none}`,

    // how: the line runs through one stop per station, horizontal from md up and vertical below, ending at the last stop
    `${scope} .wp-rail{position:relative}`,
    `${scope} .wp-rail::before{content:"";position:absolute;background:var(--wp-ink);border-radius:9999px;left:.6875rem;top:.75rem;bottom:.75rem;width:4px}`,
    `@media (min-width:768px){${scope} .wp-rail::before{left:.8125rem;right:calc((100% - 3.75rem) / 4 - .8125rem);top:.6875rem;bottom:auto;width:auto;height:4px}}`,
    `${scope} .wp-stop{position:relative;z-index:1;width:1.625rem;height:1.625rem;border-radius:9999px;border:3px solid var(--wp-ink)}`,
    themed(`${scope} .wp-stop`, 'background-color', '#ffffff', 'var(--color-slate-950)'),
    `${scope} .wp-stop-now{background-color:var(--wp-ink)!important;box-shadow:0 0 0 5px color-mix(in srgb,var(--wp-ink) 22%,transparent)}`,
    `${scope} .wp-step{font-family:var(--font-mono);font-size:.6875rem;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--wp-ink)}`,

    `${scope} .wp-bump-major{color:var(--color-rose-600)}`,
    `.dark ${scope} .wp-bump-major{color:var(--color-rose-400)}`,
    `${scope} .wp-outcome-success{color:var(--color-emerald-600)}`,
    `.dark ${scope} .wp-outcome-success{color:var(--color-emerald-400)}`,
    `${scope} .wp-outcome-failure{color:var(--color-rose-600)}`,
    `.dark ${scope} .wp-outcome-failure{color:var(--color-rose-400)}`,
  ].join('')
}
