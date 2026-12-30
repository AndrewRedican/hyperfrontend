import type { OverlayConfig, OverlayEffect, OverlayStep } from '../models/overlay'
import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { easeInOut, progress } from '../lib/motion'

/** How long the last step stays lit before every line settles. */
export const LAST_STEP_MS = 700

/** How long a node takes to arrive in a tray. */
export const ARRIVE_MS = 180

/** What the page holds at one instant. */
export interface OverlayState {
  /** The step whose lines are lit, or -1 before the first and after the last. */
  current: number
  /** Whether every step has run and the last has had its moment. */
  done: boolean
  /** How far the stylesheet has arrived in the head, 0 when it is not there. */
  stylesheet: number
  /** How far the element has arrived in the body, 0 when it is not there. */
  attached: number
  /** Whether the following is running. */
  tracking: boolean
  /** Whether the element has taken the widget's box yet. */
  sized: boolean
  /** The element's opacity. */
  opacity: number
  /** How far the widget has grown, from 0 to 1. */
  grown: number
  /** How far the page has scrolled, from 0 to 1. */
  scrolled: number
  /** How far the overlay's box has caught up with the widget's growth. */
  overlayGrown: number
  /** How far the overlay's box has caught up with the scroll. */
  overlayScrolled: number
  /** The page movement running now, if any. */
  moving?: 'resize' | 'scroll'
}

/**
 * Find when the step with an effect runs.
 *
 * @param config - The frame as the scene configured it.
 * @param effect - The effect to look for.
 * @returns The step, or `undefined` when the scene has none.
 */
function stepOf(config: OverlayConfig, effect: OverlayEffect): OverlayStep | undefined {
  return config.steps.find((step) => step.effect === effect)
}

/**
 * Whether a moment falls between the step with one effect and the step with another.
 *
 * @param config - The frame as the scene configured it.
 * @param atMs - Offset from the start of the timeline.
 * @param from - The effect that starts the span.
 * @param until - The effect that ends it.
 * @returns How long the span has been running, or -1 outside it.
 */
function within(config: OverlayConfig, atMs: number, from: OverlayEffect, until: OverlayEffect): number {
  const start = stepOf(config, from)?.atMs ?? Infinity
  const end = stepOf(config, until)?.atMs ?? Infinity
  return atMs >= start && atMs < end ? atMs - start : -1
}

/**
 * How far a page movement has run at a moment.
 *
 * @param step - The `resize` or `scroll` step, if the scene has one.
 * @param atMs - Offset from the start of the timeline.
 * @returns Progress from 0 to 1, eased.
 */
function movement(step: OverlayStep | undefined, atMs: number): number {
  if (step === undefined) {
    return 0
  }
  return easeInOut(progress(atMs, step.atMs, (step.untilMs ?? step.atMs) - step.atMs))
}

/**
 * When the last step has run and nothing is still moving.
 *
 * @param config - The frame as the scene configured it.
 * @returns The offset at which the last step stops being lit.
 */
export function settledAt(config: OverlayConfig): number {
  const last = config.steps[config.steps.length - 1]
  return (last?.atMs ?? 0) + LAST_STEP_MS
}

/**
 * Work out what the page holds at one instant.
 *
 * The overlay's box is the widget's box for as long as the following runs,
 * and stays where the last sync left it once it stops, because nothing moves
 * it any more.
 *
 * @param config - The frame as the scene configured it.
 * @param atMs - Offset from the start of the timeline.
 * @returns The page at that instant.
 */
export function overlayStateAt(config: OverlayConfig, atMs: number): OverlayState {
  const done = atMs >= settledAt(config)
  let current = -1
  config.steps.forEach((step, index) => {
    if (atMs >= step.atMs && !done) {
      current = index
    }
  })
  const styled = within(config, atMs, 'style', 'unstyle')
  const attached = within(config, atMs, 'attach', 'detach')
  const tracked = within(config, atMs, 'track', 'untrack')
  const shown = within(config, atMs, 'show', 'detach')
  const frozenAt = stepOf(config, 'untrack')?.atMs ?? Infinity
  const resize = stepOf(config, 'resize')
  const scroll = stepOf(config, 'scroll')
  const grown = movement(resize, atMs)
  const scrolled = movement(scroll, atMs)
  const resizing = grown > 0 && grown < 1
  const scrolling = scrolled > 0 && scrolled < 1
  const trackFrom = stepOf(config, 'track')?.atMs ?? Infinity
  return {
    current,
    done,
    stylesheet: styled < 0 ? 0 : progress(styled, 0, ARRIVE_MS),
    attached: attached < 0 ? 0 : progress(attached, 0, ARRIVE_MS),
    tracking: tracked >= 0,
    sized: atMs >= trackFrom,
    opacity: shown < 0 ? 0 : progress(shown, 0, config.showMs),
    grown,
    scrolled,
    overlayGrown: movement(resize, min(atMs, frozenAt)),
    overlayScrolled: movement(scroll, min(atMs, frozenAt)),
    moving: resizing ? 'resize' : scrolling ? 'scroll' : undefined,
  }
}
