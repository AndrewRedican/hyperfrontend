/**
 * How a link in running text on a solution page is recognised at rest: a soft
 * underline in the link's own colour that firms on hover and focus. It sets
 * no colour, so it pairs with the page's ink class or a neutral text colour.
 */
export const UNDERLINED_LINK =
  'rounded-sm font-medium underline decoration-current/30 decoration-1 underline-offset-4 transition-colors hover:decoration-current focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:outline-hidden'

/** A link in running text that is not tinted with the page's ink. */
export const NEUTRAL_LINK = `${UNDERLINED_LINK} text-slate-800 hover:text-slate-950 dark:text-slate-100 dark:hover:text-white`

/** A quieter onward link under a list, such as the whole catalogue a short list is drawn from. */
export const QUIET_LINK = `${UNDERLINED_LINK} text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white`

/** Props for {@link ExternalMark}. */
export interface ExternalMarkProps {
  /** Sizing and spacing classes */
  className?: string
}

/**
 * A box with an arrow leaving its corner: the link leaves this site.
 *
 * Drawn only where that is news, on a link that leaves the site, never as a
 * general sign that something is a link. It sits at the cap height of the
 * text beside it and takes that text's colour; the link's own name or an
 * assistive note says where it goes.
 * @param props - See {@link ExternalMarkProps}
 * @param props.className - Sizing and spacing classes
 * @returns The mark
 */
export function ExternalMark({ className = 'ml-1 inline-block h-[0.7em] w-[0.7em] align-[0.05em]' }: ExternalMarkProps) {
  return (
    <svg
      viewBox="0 0 12 12"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5 2.5H3.2a.9.9 0 0 0-.9.9v5.4c0 .5.4.9.9.9h5.4c.5 0 .9-.4.9-.9V7" />
      <path d="M7 2.2h2.8V5M9.6 2.4 5.6 6.4" />
    </svg>
  )
}
