'use client'

/** Props for {@link ExpandButton}. */
export interface ExpandButtonProps {
  /** The expandable demo's title, for the control label. */
  title: string
  /** Stretches the running embed over the viewport. */
  onExpand: () => void
}

/**
 * The affordance a live expandable embed floats over itself.
 * @param root0
 * @param root0.title
 * @param root0.onExpand
 */
export function ExpandButton({ title, onExpand }: ExpandButtonProps) {
  return (
    <button
      type="button"
      onClick={onExpand}
      className="absolute bottom-3 left-1/2 z-20 -translate-x-1/2 rounded-full bg-slate-900/70 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-xs transition-colors hover:bg-slate-900/90"
      aria-label={`Expand the ${title} demo over the page`}
    >
      Click to expand ⤢
    </button>
  )
}

/** Props for {@link ExpandedChrome}. */
export interface ExpandedChromeProps {
  /** The expanded demo's title, for the control labels. */
  title: string
  /** Collapses the overlay back into its card. */
  onCollapse: () => void
}

/**
 * The expanded overlay's own control: close, with its Escape hint, floated
 * over the revealed scene.
 *
 * It offers no way on to another demo. The scene owns the whole viewport, its
 * edges included, and a feature may put controls of its own there (the koi
 * pond's roster runs down the right-hand side), so a neighbour arrow would sit
 * on top of them; the page's own previous and next links are back within
 * reach the moment the overlay closes.
 * @param root0
 * @param root0.title
 * @param root0.onCollapse
 */
export function ExpandedChrome({ title, onCollapse }: ExpandedChromeProps) {
  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      <button
        type="button"
        onClick={onCollapse}
        className="pointer-events-auto absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/70 text-white backdrop-blur-xs transition-colors hover:bg-slate-900/90"
        aria-label={`Close the expanded ${title} demo`}
      >
        ✕
      </button>
      <span className="pointer-events-none absolute right-14 top-6 text-[0.66rem] tracking-wider text-white/50">esc</span>
    </div>
  )
}
