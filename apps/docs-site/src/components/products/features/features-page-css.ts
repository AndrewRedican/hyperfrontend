import type { ProductId } from '@/lib/products'
import { themed } from '@/components/architecture/architecture-css'
import { cubePaletteCss } from '@/lib/brand-cube/palette'

/** The page element the stylesheet is scoped to. */
export const FEATURES_PAGE_SCOPE = 'features-page'

/** The scope as a selector. */
const SCOPE = `.${FEATURES_PAGE_SCOPE}`

/**
 * The rules of the host, shell and broker figure: a palette resolved per
 * theme so the drawing reads on either ground, the Features hue for the parts
 * that carry the relationship, and the dimming of the parts the reader is not
 * pointing at.
 *
 * @returns CSS text
 */
function figureRules(): string {
  return [
    `${SCOPE} .arch-figure{--arch-surface:rgb(255 255 255 / .9);--arch-chrome:var(--color-slate-100);--arch-stroke:var(--color-slate-300);--arch-bar:var(--color-slate-200);--arch-bar-feature:color-mix(in srgb,var(--fx-ink) 18%,var(--color-slate-100));--arch-muted:var(--color-slate-500);font-family:var(--font-sans)}`,
    `.dark ${SCOPE} .arch-figure{--arch-surface:rgb(15 23 42 / .72);--arch-chrome:rgb(30 41 59 / .9);--arch-stroke:var(--color-slate-700);--arch-bar:var(--color-slate-700);--arch-bar-feature:color-mix(in srgb,var(--fx-ink) 26%,var(--color-slate-800));--arch-muted:var(--color-slate-400)}`,
    '.arch-window{fill:var(--arch-surface);stroke:var(--arch-stroke);stroke-width:1.2}',
    '.arch-chrome{fill:var(--arch-chrome)}',
    '.arch-url{fill:var(--arch-surface);stroke:var(--arch-stroke);stroke-width:1}',
    '.arch-bar{fill:var(--arch-bar)}',
    '.arch-bar--feature{fill:var(--arch-bar-feature)}',
    '.arch-caps{font-size:9.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;fill:var(--arch-muted)}',
    '.arch-mono{font-family:var(--font-mono);font-size:10px;fill:var(--arch-muted)}',
    '.arch-label{font-size:11.5px;font-weight:600;fill:var(--fx-ink)}',
    '.arch-note{font-size:10.5px;font-weight:500;fill:var(--arch-muted)}',
    '.arch-shell,.arch-channel{fill:none;stroke:var(--fx-ink);stroke-width:1.6}',
    '.arch-pill{fill:var(--arch-surface);stroke:var(--fx-ink);stroke-width:1.4}',
    '.arch-port,.arch-node{fill:var(--arch-surface);stroke:var(--fx-ink);stroke-width:1.6}',
    '.arch-lock{fill:var(--arch-surface);stroke:var(--fx-ink);stroke-width:1.3}',
    '.arch-mark{color:var(--fx-ink);stroke:currentColor}',
    '.arch-boundary{fill:none;stroke:var(--arch-stroke);stroke-width:1.4;stroke-dasharray:5 4}',
    '.arch-pulse{fill:none;stroke:var(--fx-ink);stroke-width:1.2;opacity:0}',
    '.arch-msg{fill:var(--fx-ink)}',
    '.arch-part{transition:opacity 300ms ease,filter 300ms ease}',
    '.arch-figure[data-highlight] .arch-part{opacity:.42}',
    ".arch-figure[data-highlight='host'] .arch-part--host,.arch-figure[data-highlight='shell'] .arch-part--shell,.arch-figure[data-highlight='broker'] .arch-part--broker{opacity:1;filter:drop-shadow(0 0 10px color-mix(in srgb,var(--fx-ink) 30%,transparent))}",
    // why: on a phone the drawing is under half its size, where its labels would be a few pixels tall; the legend under it keeps the words
    '@media (max-width:639px){.arch-caps,.arch-mono,.arch-label,.arch-note{display:none}}',
    '@media (prefers-reduced-motion:reduce){.arch-part{transition:none}}',
  ].join('')
}

/**
 * The rules of the page's own parts: the tinted surfaces, the legend entries
 * the figure lifts, the wire between the two code panels, and the hero's
 * framed still.
 *
 * @returns CSS text
 */
function pageRules(): string {
  return [
    `${SCOPE}{--fx-ink:var(--cube-features-ink);--fx-soft:color-mix(in srgb,var(--fx-ink) 12%,transparent);--fx-line:color-mix(in srgb,var(--fx-ink) 40%,transparent)}`,
    '.fx-ink{color:var(--fx-ink)}',
    '.fx-soft{background-color:var(--fx-soft)}',
    '.fx-dot{background-color:var(--fx-ink)}',
    themed('.fx-card', 'border-color', 'var(--color-slate-200)', 'var(--color-slate-800)'),
    themed('.fx-card', 'background-color', 'rgb(255 255 255 / .72)', 'rgb(15 23 42 / .5)'),
    '.fx-card.is-lit,a.fx-card:hover,a.fx-card:focus-visible{border-color:var(--fx-line)}',
    themed(
      '.fx-card.is-lit',
      'background-color',
      'color-mix(in srgb,var(--fx-ink) 6%,#ffffff)',
      'color-mix(in srgb,var(--fx-ink) 10%,var(--color-slate-900))'
    ),
    '.fx-glow{background:radial-gradient(60% 60% at 50% 45%,color-mix(in srgb,var(--fx-ink) 22%,transparent),transparent 70%)}',
    themed('.fx-frame', 'border-color', 'var(--color-slate-200)', 'var(--color-slate-700)'),
    themed('.fx-frame', 'background-color', '#ffffff', 'var(--color-slate-900)'),
    themed('.fx-chrome', 'background-color', 'var(--color-slate-100)', 'var(--color-slate-800)'),
    '.fx-seat{outline:1.5px dashed var(--fx-line);outline-offset:5px}',
    '.fx-wire{border-color:var(--fx-line)}',
    '.fx-msg{border-color:var(--fx-line);background-color:var(--fx-soft);color:var(--fx-ink)}',
    themed('.fx-cost', 'border-color', 'var(--color-amber-300)', 'color-mix(in srgb,var(--color-amber-500) 40%,transparent)'),
    themed(
      '.fx-cost',
      'background-color',
      'color-mix(in srgb,var(--color-amber-100) 45%,#ffffff)',
      'color-mix(in srgb,var(--color-amber-500) 7%,var(--color-slate-900))'
    ),
  ].join('')
}

/**
 * The Features page's stylesheet: the cube palette in both themes, the
 * product's hue as `--fx-ink`, and the rules for the figure and the page's
 * own parts. The components name only these classes, so the server renders
 * one page and the theme class picks its colours.
 *
 * @param hues - Each product's hue in degrees
 * @returns CSS text
 */
export function featuresPageCss(hues: Record<ProductId, number>): string {
  return [cubePaletteCss(SCOPE, hues), pageRules(), figureRules()].join('')
}
