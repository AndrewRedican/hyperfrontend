import type { OverlayConfig } from '../models/overlay'
import type { MediaProfile } from '../models/profile'
import type { Stage } from '../models/stage'
import type { MediaTheme } from '../models/theme'
import type { OverlayState } from './timeline'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { escapeHtml } from '../lib/escape-html'
import { lerp } from '../lib/motion'
import { highlight } from '../panel/syntax'
import { apiChipStyles, renderApiChip } from '../stage/api-chip'
import { defineStage } from '../stage/define-stage'
import { overlayStateAt, settledAt } from './timeline'

/** The frame width every measurement below is written for. */
const BASE_WIDTH = 640

/** A bar of the page's own text, in base pixels. */
interface Bar {
  /** Its left edge. */
  x: number
  /** Its top edge. */
  y: number
  /** Its width. */
  width: number
  /** Its height. */
  height: number
}

/** Where the widget sits in the page's content, and how big it is before and after it grows. */
const WIDGET = { x: 18, y: 66, width: 150, height: 66, grownWidth: 196, grownHeight: 96 } as const

/** How far the page scrolls. */
const SCROLL_PX = 46

/** The page's own text, as bars: left edge, width and height. */
const ABOVE: readonly Bar[] = [
  { x: 18, y: 18, width: 132, height: 9 },
  { x: 18, y: 36, width: 268, height: 5 },
  { x: 18, y: 47, width: 214, height: 5 },
]

/** Bars beside the widget, which its growth never reaches. */
const BESIDE: readonly Bar[] = [0, 11, 22, 33, 44].map((offset, index) => ({
  x: 232,
  y: WIDGET.y + offset + 2,
  width: index === 4 ? 40 : 66,
  height: 5,
}))

/** Bars under the widget, offset from its bottom edge, so they move down as it grows. */
const BELOW: readonly Bar[] = [16, 27, 38, 56, 67, 78, 89].map((offset, index) => ({
  x: 18,
  y: offset,
  width: index % 3 === 2 ? 180 : 268,
  height: 5,
}))

/**
 * Scale a measurement written for the base width to the profile.
 *
 * @param profile - The presentation target being composed for.
 * @returns A function turning base pixels into this profile's pixels.
 */
function scaler(profile: MediaProfile): (px: number) => number {
  const ratio = profile.width / BASE_WIDTH
  return (px) => round(px * ratio * 10) / 10
}

/**
 * Draw one bar of the page's own text.
 *
 * @param bar - Where the bar sits.
 * @param px - The profile's scaler.
 * @returns Markup for the bar.
 */
function renderBar(bar: Bar, px: (n: number) => number): string {
  return `<span class="ov-bar" style="left:${px(bar.x)}px; top:${px(bar.y)}px; width:${px(bar.width)}px; height:${px(bar.height)}px"></span>`
}

/**
 * Draw one node in a tray.
 *
 * @param name - The node as the tray names it.
 * @param ours - Whether the code added it, rather than the page.
 * @param arrived - How far it has arrived, 0 when it is not there.
 * @returns Markup for the node, or nothing when it is not there.
 */
function renderNode(name: string, ours: boolean, arrived: number): string {
  if (arrived <= 0) {
    return ''
  }
  const style = arrived < 1 ? ` style="opacity:${arrived.toFixed(2)}; transform: scale(${(0.85 + 0.15 * arrived).toFixed(3)})"` : ''
  return `<span class="ov-node${ours ? ' ov-node--ours' : ''}"${style}>${escapeHtml(name)}</span>`
}

/**
 * Draw the host page: its head, its viewport and its body.
 *
 * @param config - The frame as the scene configured it.
 * @param state - The page at this instant.
 * @param px - The profile's scaler.
 * @returns Markup for the page.
 */
function renderPage(config: OverlayConfig, state: OverlayState, px: (n: number) => number): string {
  const width = lerp(WIDGET.width, WIDGET.grownWidth, state.grown)
  const height = lerp(WIDGET.height, WIDGET.grownHeight, state.grown)
  const bottom = WIDGET.y + height
  const bars = [...ABOVE, ...BESIDE, ...BELOW.map((bar) => ({ ...bar, y: bottom + bar.y }))].map((bar) => renderBar(bar, px)).join('')
  const widget = `<span class="ov-widget" style="left:${px(WIDGET.x)}px; top:${px(WIDGET.y)}px; width:${px(width)}px; height:${px(height)}px"><span>${escapeHtml(config.widget)}</span></span>`
  const content = `<div class="ov-content" style="transform: translateY(${-px(SCROLL_PX * state.scrolled)}px)">${bars}${widget}</div>`
  // why: the overlay is fixed to the viewport, so it is drawn outside the scrolling content and lands on the widget only because the following keeps putting it there
  const overlayTop = WIDGET.y - SCROLL_PX * state.overlayScrolled
  const overlay =
    state.attached > 0 && state.sized && state.opacity > 0
      ? `<span class="ov-overlay" style="opacity:${state.opacity.toFixed(2)}; left:${px(WIDGET.x)}px; top:${px(overlayTop)}px; width:${px(lerp(WIDGET.width, WIDGET.grownWidth, state.overlayGrown))}px; height:${px(lerp(WIDGET.height, WIDGET.grownHeight, state.overlayGrown))}px"><span class="ov-tag">${escapeHtml(config.overlay)}</span></span>`
      : ''
  const listeners = state.tracking
    ? config.listeners
        .map((listener) => {
          const awake = listener.wakesOn !== undefined && listener.wakesOn === state.moving
          return `<span class="ov-listener${awake ? ' ov-listener--awake' : ''}">${escapeHtml(listener.name)}</span>`
        })
        .join('')
    : ''
  return `<div class="ov-page">
    <div class="ov-tray ov-tray--head"><span class="ov-tray-label">&lt;head&gt;</span>${renderNode(config.hostHead, false, 1)}${renderNode(config.stylesheet, true, state.stylesheet)}</div>
    <div class="ov-viewport">${content}${overlay}</div>
    <div class="ov-tray ov-tray--body"><span class="ov-tray-label">&lt;body&gt;</span>${renderNode(config.hostBody, false, 1)}${renderNode(config.overlay, true, state.attached)}</div>
    <div class="ov-tray ov-tray--listeners"><span class="ov-tray-label">${escapeHtml(config.listenersLabel)}</span>${listeners}</div>
  </div>`
}

/**
 * Draw the code, with the step that is running lit.
 *
 * @param config - The frame as the scene configured it.
 * @param state - The page at this instant.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns Markup for the code panel.
 */
function renderCode(config: OverlayConfig, state: OverlayState, theme: MediaTheme): string {
  const lines = config.steps
    .flatMap((step, index) =>
      step.code.map((line) => {
        const phase = state.done || index < state.current ? 'done' : index === state.current ? 'active' : 'next'
        return `<div class="ov-line ov-line--${phase}">${highlight(line, theme.syntax) || '&nbsp;'}</div>`
      })
    )
    .join('')
  return `<div class="ov-code">
    <div class="ov-code-bar"><span class="ov-file">${escapeHtml(config.file)}</span>${renderApiChip(config.packageName, config.mark)}</div>
    <div class="ov-lines">${lines}</div>
  </div>`
}

/**
 * Build the stylesheet for one frame, with its theme resolved into it.
 *
 * @param _config - The frame as the scene configured it.
 * @param profile - The presentation target being composed for.
 * @param theme - The visual tokens this variant is drawn with.
 * @returns CSS for this frame.
 */
function overlayStyles(_config: OverlayConfig, profile: MediaProfile, theme: MediaTheme): string {
  const px = scaler(profile)
  return `
${apiChipStyles(theme, px(9))}
.ov-frame { position: absolute; inset: ${px(16)}px; display: flex; gap: ${px(12)}px; font-family: ${theme.fonts.sans}; }
.ov-page, .ov-code { display: flex; flex-direction: column; border: 1px solid ${theme.border}; border-radius: ${px(10)}px; background: ${theme.surface}; box-shadow: ${theme.shadow}; overflow: hidden; }
.ov-page { flex: 0 0 ${px(326)}px; }
.ov-code { flex: 1 1 auto; min-width: 0; }
.ov-tray { flex: none; display: flex; align-items: center; gap: ${px(5)}px; height: ${px(24)}px; padding: 0 ${px(10)}px; font-family: ${theme.fonts.mono}; font-size: ${px(9)}px; background: ${theme.chrome.bar}; }
.ov-tray--head { border-bottom: 1px solid ${theme.rule}; }
.ov-tray--body { border-top: 1px solid ${theme.rule}; }
.ov-tray--listeners { border-top: 1px solid ${theme.rule}; }
.ov-tray-label { flex: none; width: ${px(52)}px; color: ${theme.text.faint}; }
.ov-node, .ov-listener { display: inline-block; padding: ${px(2)}px ${px(6)}px; border-radius: ${px(5)}px; border: 1px solid ${theme.rule}; color: ${theme.text.muted}; white-space: nowrap; }
.ov-node--ours { border-color: ${theme.borderActive}; background: ${theme.accentSoft}; color: ${theme.tones.accent}; font-weight: 600; }
.ov-listener { border-color: ${theme.borderActive}; color: ${theme.tones.accent}; }
.ov-listener--awake { background: ${theme.accentSoft}; box-shadow: 0 0 0 ${px(2)}px ${theme.accentSoft}; font-weight: 600; }
.ov-viewport { flex: 1 1 auto; min-height: 0; position: relative; overflow: hidden; background: ${theme.surface}; }
.ov-content { position: absolute; inset: 0; }
.ov-bar { position: absolute; border-radius: ${px(3)}px; background: ${theme.rule}; }
.ov-widget { position: absolute; display: flex; align-items: center; justify-content: center; border: 1px solid ${theme.border}; border-radius: ${px(6)}px; background: ${theme.surfaceRaised}; font-family: ${theme.fonts.mono}; font-size: ${px(8.5)}px; color: ${theme.text.muted}; }
.ov-overlay { position: absolute; box-sizing: border-box; outline: ${px(2)}px solid ${theme.accent}; outline-offset: 0; border-radius: ${px(6)}px; }
.ov-tag { position: absolute; left: 0; bottom: 100%; margin-bottom: ${px(4)}px; padding: ${px(1)}px ${px(5)}px; border-radius: ${px(4)}px; background: ${theme.accent}; color: ${theme.surface}; font-family: ${theme.fonts.mono}; font-size: ${px(8)}px; font-weight: 600; white-space: nowrap; }
.ov-code-bar { flex: none; display: flex; align-items: center; justify-content: space-between; height: ${px(26)}px; padding: 0 ${px(8)}px 0 ${px(10)}px; background: ${theme.chrome.bar}; border-bottom: 1px solid ${theme.rule}; }
.ov-file { font-family: ${theme.fonts.mono}; font-size: ${px(9)}px; color: ${theme.text.muted}; }
.ov-lines { flex: none; padding: ${px(8)}px 0; font-family: ${theme.fonts.mono}; font-size: ${px(9.5)}px; line-height: ${px(19)}px; white-space: pre; }
.ov-line { padding: 0 ${px(10)}px 0 ${px(8)}px; border-left: ${px(2)}px solid transparent; color: ${theme.text.plain}; }
.ov-line--next { opacity: 0.42; }
.ov-line--active { background: ${theme.accentSoft}; border-left-color: ${theme.accent}; }
`
}

/**
 * An overlay pinned to an element the page does not own, then taken away.
 *
 * The code runs a step at a time beside the page it runs on. Each step that
 * adds something puts a node in a tray: the stylesheet in the head, the
 * overlay in the body, the following's listeners under both. The widget then
 * grows and the page scrolls, and the overlay stays on it, lighting the
 * listener each movement wakes. The three teardowns the code was handed take
 * the listeners, the overlay and the stylesheet away again, until the trays
 * hold only what the page had to begin with.
 */
export const overlayStage: Stage<OverlayConfig> = defineStage<OverlayConfig>({
  id: 'overlay',

  styles: overlayStyles,

  durationMs(config: OverlayConfig): number {
    return settledAt(config) + (config.restMs ?? 1200)
  },

  frame({ config, profile, theme, atMs }): string {
    const px = scaler(profile)
    const state = overlayStateAt(config, atMs)
    return `<div class="ov-frame">${renderPage(config, state, px)}${renderCode(config, state, theme)}</div>`
  },
})
