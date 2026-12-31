import type { CardConfig } from '../models/card'
import type { MediaProfile } from '../models/profile'
import type { Stage } from '../models/stage'
import type { MediaTheme } from '../models/theme'
import { floor, min, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { renderMark } from '../banner/mark'
import { escapeHtml } from '../lib/escape-html'
import { defineStage } from '../stage/define-stage'

/** How the card is sized for the frame it is drawn in. */
interface CardMetrics {
  /** Margin between the content and the edge of the frame. */
  insetPx: number
  /** Font size of the site's name, and the side of its mark. */
  sitePx: number
  /** Side of the tile the package's mark sits in. */
  tilePx: number
  /** Space between the tile and the text beside it. */
  gapPx: number
  /** Font size of the scope over the name. */
  prefixPx: number
  /** Font size of the name. */
  namePx: number
  /** Font size of the tagline. */
  taglinePx: number
  /** Font size of a facet pill. */
  facetPx: number
}

/** Width of an average character of the name's bold face, as a fraction of its size. */
const NAME_ADVANCE = 0.56

/**
 * Size the card for the frame it is drawn in, and the name for the room it has.
 *
 * Everything scales from the height, as a link preview is shown at one aspect
 * ratio and at many sizes. The name steps down only as far as it must to stay
 * on one line, so a short name is set at full size and a long one still fits.
 *
 * @param config - The card as the scene configured it.
 * @param profile - The presentation target being composed for.
 * @returns Every measurement the renderer needs.
 */
function cardMetrics(config: CardConfig, profile: MediaProfile): CardMetrics {
  const unit = profile.height / 630
  const insetPx = round(72 * unit)
  const tilePx = round(196 * unit)
  const gapPx = round(52 * unit)
  const room = profile.width - insetPx * 2 - tilePx - gapPx
  return {
    insetPx,
    sitePx: round(26 * unit),
    tilePx,
    gapPx,
    prefixPx: round(28 * unit),
    namePx: min(round(84 * unit), floor(room / (config.name.length * NAME_ADVANCE))),
    taglinePx: round(32 * unit),
    facetPx: round(22 * unit),
  }
}

/**
 * Build the stylesheet for one card, with its theme resolved into it.
 *
 * @param config - The card as the scene configured it.
 * @param profile - The presentation target being composed for.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns CSS for this card.
 */
function cardStyles(config: CardConfig, profile: MediaProfile, theme: MediaTheme): string {
  const metrics = cardMetrics(config, profile)
  return `
/* why: the same light the banner keeps behind its tile, held still, so the card and the readme strip read as one identity */
.cd-glow {
  position: absolute;
  left: ${round(metrics.insetPx + metrics.tilePx * 0.5 - profile.height * 0.6)}px;
  top: ${round(profile.height * 0.55 - profile.height * 0.6)}px;
  width: ${round(profile.height * 1.2)}px;
  height: ${round(profile.height * 1.2)}px;
  border-radius: 50%;
  background: radial-gradient(closest-side, color-mix(in srgb, ${theme.accent} 18%, transparent) 0%, transparent 100%);
}
.cd-site {
  position: absolute;
  left: ${metrics.insetPx}px;
  top: ${metrics.insetPx}px;
  display: flex;
  align-items: center;
  gap: ${round(metrics.sitePx * 0.5)}px;
  font-size: ${metrics.sitePx}px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: ${theme.text.muted};
}
.cd-site-mark { width: ${round(metrics.sitePx * 1.3)}px; height: ${round(metrics.sitePx * 1.3)}px; color: ${theme.accent}; }
.cd-frame {
  position: absolute;
  left: ${metrics.insetPx}px;
  right: ${metrics.insetPx}px;
  top: ${round(metrics.insetPx + metrics.sitePx * 1.3)}px;
  bottom: ${metrics.insetPx}px;
  display: flex;
  align-items: center;
  gap: ${metrics.gapPx}px;
}
.cd-tile {
  flex: none;
  width: ${metrics.tilePx}px;
  height: ${metrics.tilePx}px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: ${round(metrics.tilePx * 0.24)}px;
  background: ${theme.surfaceRaised};
  border: 1px solid ${theme.border};
  color: ${theme.accent};
  box-shadow: ${theme.shadow};
}
.cd-mark { width: ${round(metrics.tilePx * 0.58)}px; height: ${round(metrics.tilePx * 0.58)}px; }
.cd-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.cd-prefix {
  font-size: ${metrics.prefixPx}px;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: ${theme.text.muted};
  font-family: ${theme.fonts.mono};
}
.cd-name {
  font-size: ${metrics.namePx}px;
  line-height: 1.1;
  font-weight: 700;
  letter-spacing: -0.025em;
  color: ${theme.text.strong};
  white-space: nowrap;
}
.cd-tagline {
  margin-top: ${round(metrics.taglinePx * 0.6)}px;
  font-size: ${metrics.taglinePx}px;
  line-height: 1.38;
  color: ${theme.text.plain};
}
.cd-facets { display: flex; gap: ${round(metrics.facetPx * 0.6)}px; margin-top: ${round(metrics.taglinePx * 1.1)}px; }
.cd-facet {
  font-size: ${metrics.facetPx}px;
  line-height: 1;
  padding: ${round(metrics.facetPx * 0.5)}px ${round(metrics.facetPx * 0.85)}px;
  border-radius: 999px;
  border: 1px solid ${theme.border};
  background: ${theme.surface};
  color: ${theme.text.muted};
  font-family: ${theme.fonts.mono};
  white-space: nowrap;
}
`
}

/**
 * A package's identity, composed as the image a link to its documentation is
 * shared with.
 *
 * The banner's parts (the mark in a tile, the name under its scope, the
 * tagline and the runtime pills) laid out for the frame a link preview is
 * shown in, under the name of the site the link opens. It holds still: a
 * preview is one image.
 */
export const cardStage: Stage<CardConfig> = defineStage<CardConfig>({
  id: 'card',

  styles: cardStyles,

  durationMs(): number {
    return 0
  },

  frame({ config }): string {
    const facets = config.facets.map((facet) => `<span class="cd-facet">${escapeHtml(facet)}</span>`).join('')
    return `<div class="cd-glow"></div>
    <div class="cd-site">${renderMark(config.siteMark, 'cd-site-mark')}<span>${escapeHtml(config.site)}</span></div>
    <div class="cd-frame">
      <div class="cd-tile">${renderMark(config.mark, 'cd-mark')}</div>
      <div class="cd-text">
        <div class="cd-prefix">${escapeHtml(config.prefix)}</div>
        <div class="cd-name">${escapeHtml(config.name)}</div>
        <div class="cd-tagline">${escapeHtml(config.tagline)}</div>
        ${facets === '' ? '' : `<div class="cd-facets">${facets}</div>`}
      </div>
    </div>`
  },
})
