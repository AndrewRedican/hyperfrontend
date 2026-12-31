import type { ProductId } from '@/lib/products'
import { cubePaletteCss } from '@/lib/brand-cube/palette'

/**
 * Light and dark values for one property, as two rules.
 *
 * @param selector - What the rule applies to, one selector or a comma-separated list
 * @param property - The CSS property both rules set
 * @param light - Its value in the light theme
 * @param dark - Its value in the dark theme
 * @returns CSS text
 */
export function themed(selector: string, property: string, light: string, dark: string): string {
  const darkSelector = selector
    .split(',')
    .map((part) => `.dark ${part.trim()}`)
    .join(',')
  return `${selector}{${property}:${light}}${darkSelector}{${property}:${dark}}`
}

/**
 * The rules that colour a face in its product's hue while its face or its
 * label is pointed at or focused.
 *
 * @param products - Every product id
 * @returns CSS text
 */
function faceHighlights(products: readonly ProductId[]): string {
  return products
    .map(
      (id) =>
        [
          `.eco-assembly:has(.eco-label-${id}:hover) .eco-face-${id} .eco-face-hue`,
          `.eco-assembly:has(.eco-label-${id}:focus-visible) .eco-face-${id} .eco-face-hue`,
          `.eco-face-${id}:hover .eco-face-hue`,
        ].join(',') + '{opacity:1}'
    )
    .join('')
}

/**
 * The architecture page's stylesheet: the cube palette the home page uses, in
 * both themes, and the strokes and fills of the page's drawings. The drawings
 * name only these classes and custom properties, so the server renders one
 * drawing and the theme class on the root element picks its colours.
 *
 * @param hues - Each product's hue in degrees
 * @returns CSS text
 */
export function architectureCss(hues: Record<ProductId, number>): string {
  return [
    cubePaletteCss('.architecture-page', hues),
    themed('.eco-floor line', 'stroke', 'var(--color-slate-200)', 'var(--color-slate-800)'),
    '.eco-floor line{stroke-width:1}',
    '.eco-face-hue{opacity:0;transition:opacity .35s ease}',
    themed('.eco-faces', 'filter', 'drop-shadow(0 14px 22px rgb(15 23 42 / .14))', 'drop-shadow(0 0 22px rgb(59 130 246 / .18))'),
    faceHighlights(['workspace', 'forge', 'features']),
    themed('.eco-lib-top', 'fill', 'var(--color-slate-200)', 'var(--color-slate-600)'),
    themed('.eco-lib-left', 'fill', 'var(--color-slate-300)', 'var(--color-slate-700)'),
    themed('.eco-lib-right', 'fill', 'var(--color-slate-100)', 'var(--color-slate-500)'),
    '.eco-cluster polygon{transition:filter .3s ease}',
    '.eco-cluster:hover polygon,.eco-assembly:has(.eco-label-libraries:hover) .eco-cluster polygon{filter:brightness(1.06)}',
    '.eco-label{display:inline-flex;align-items:center;gap:.4rem;white-space:nowrap}',
    themed('.eco-leader line', 'stroke', 'var(--color-slate-400)', 'var(--color-slate-500)'),
    themed('.eco-leader circle', 'fill', '#ffffff', 'var(--color-slate-950)'),
    themed('.eco-leader circle', 'stroke', 'var(--color-slate-700)', 'var(--color-slate-200)'),
    '.eco-leader line{stroke-width:1}.eco-leader circle{stroke-width:1.5}',
    themed('.eco-ghost', 'stroke', 'var(--color-slate-300)', 'var(--color-slate-700)'),
    '.eco-ghost{fill:none;stroke-width:1.5;stroke-dasharray:4 4;stroke-linejoin:round}',
    '.eco-plate:hover{border-color:color-mix(in srgb,var(--plate-ink) 45%,transparent)}',
    themed('.eco-figure-name', 'fill', 'var(--color-slate-700)', 'var(--color-slate-200)'),
    '.eco-figure-name{font-family:var(--font-display);font-size:13px;font-weight:600}',
    themed('.eco-figure-chip', 'fill', '#ffffff', 'var(--color-slate-900)'),
    themed('.eco-figure-chip', 'stroke', 'var(--color-slate-300)', 'var(--color-slate-700)'),
    themed('.eco-figure-chip-text', 'fill', 'var(--color-slate-700)', 'var(--color-slate-200)'),
    '.eco-figure-chip-text{font-family:var(--font-mono);font-size:12px;font-weight:600}',
    '.eco-figure-link{fill:none;stroke-width:1.5;stroke-linecap:round}',
    themed('.eco-figure-import', 'stroke', 'var(--color-slate-400)', 'var(--color-slate-500)'),
    '.eco-figure-import{stroke-width:1.5;stroke-dasharray:5 4}',
    themed('.eco-figure-head', 'fill', 'var(--color-slate-400)', 'var(--color-slate-500)'),
    themed('.eco-figure-verb', 'fill', 'var(--color-slate-500)', 'var(--color-slate-400)'),
    '.eco-figure-verb{font-family:var(--font-mono);font-size:10px;letter-spacing:.12em;text-transform:uppercase}',
    themed('.eco-glyph', 'color', 'var(--color-slate-700)', 'var(--color-slate-300)'),
    themed('.eco-glyph-face', 'fill', '#ffffff', 'var(--color-slate-900)'),
    '.eco-glyph-face,.eco-glyph-accent,.eco-glyph-line,.eco-glyph-ghost,.eco-glyph-dash{stroke:currentColor;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}',
    '.eco-glyph-accent{fill:var(--color-primary-500)}',
    '.eco-glyph-line,.eco-glyph-dash,.eco-glyph-ghost{fill:none}',
    '.eco-glyph-ghost{stroke-dasharray:2.5 3;opacity:.55}',
    '.eco-glyph-dash{stroke-dasharray:2 3}',
    '@media (prefers-reduced-motion:reduce){.eco-face-hue,.eco-cluster polygon{transition:none}}',
  ].join('')
}
