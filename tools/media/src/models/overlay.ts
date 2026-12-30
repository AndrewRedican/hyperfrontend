import type { Mark } from './banner'

/**
 * What running one step of the code does to the page.
 *
 * - `style`: a stylesheet joins the head.
 * - `create`: an element is made, outside the document, so nothing changes.
 * - `attach`: that element joins the body.
 * - `track`: the element takes the widget's box and starts following it.
 * - `show`: the element fades in.
 * - `resize`: the widget grows.
 * - `scroll`: the page scrolls.
 * - `untrack`: the following stops and its listeners go.
 * - `detach`: the element leaves the body.
 * - `unstyle`: the stylesheet leaves the head.
 */
export type OverlayEffect = 'style' | 'create' | 'attach' | 'track' | 'show' | 'resize' | 'scroll' | 'untrack' | 'detach' | 'unstyle'

/** One step of the code, run at one moment. */
export interface OverlayStep {
  /** The source lines the step runs, as a reader would write them. */
  code: readonly string[]
  /** When the step runs. */
  atMs: number
  /** What it does to the page. */
  effect: OverlayEffect
  /** When a `resize` or `scroll` step has finished moving the page. */
  untilMs?: number
}

/** One thing the following attaches, drawn while the following runs. */
export interface OverlayListener {
  /** The name a reader would write for it. */
  name: string
  /** The page movement that wakes it, so it lights while that movement runs. */
  wakesOn?: 'resize' | 'scroll'
}

/** Everything a scene tells the overlay stage. */
export interface OverlayConfig {
  /** The package's mark, set on the code panel's title bar. */
  mark: Mark
  /** The package's name beside the mark. */
  packageName: string
  /** The file name over the code. */
  file: string
  /** The steps, in the order they run. */
  steps: readonly OverlayStep[]
  /** How long the element takes to fade in, as `show` was asked for. */
  showMs: number
  /** The selector of the element the page does not own. */
  widget: string
  /** The element the code adds, as it appears in the body. */
  overlay: string
  /** The stylesheet the code adds, as it appears in the head. */
  stylesheet: string
  /** The page's own node in the head, which stays. */
  hostHead: string
  /** The page's own node in the body, which stays. */
  hostBody: string
  /** What the following attaches, in the order it attaches them. */
  listeners: readonly OverlayListener[]
  /** The label over the listeners. */
  listenersLabel: string
  /** How long the frame holds after the last step. */
  restMs?: number
}
