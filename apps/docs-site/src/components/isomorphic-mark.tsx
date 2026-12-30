/** What isomorphic means, as the tooltip of every mark that says it. */
export const ISOMORPHIC_MEANING = 'Same API, per-platform implementations'

/** Props for {@link IsomorphicIcon}. */
interface IsomorphicIconProps {
  /** Size and colour classes */
  className?: string
}

/**
 * Two arrows passing each other: one contract, met by each platform's own implementation.
 * @param props - See {@link IsomorphicIconProps}.
 * @param props.className - Size and colour classes
 * @returns The icon
 */
export function IsomorphicIcon({ className }: IsomorphicIconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M2.5 5.5h10M10 3l2.5 2.5L10 8" />
      <path d="M13.5 10.5h-10M6 8l-2.5 2.5L6 13" />
    </svg>
  )
}
