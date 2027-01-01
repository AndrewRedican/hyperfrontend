/** Sizing and colour classes every icon accepts. */
interface IconProps {
  /** Sizing and colour classes */
  className?: string
}

/** Props for {@link StarIcon}. */
interface StarIconProps extends IconProps {
  /** Whether the star is drawn filled, as one the rating reaches */
  filled: boolean
}

/**
 * One star of a rating, outlined or filled. Decorative: the button that draws
 * it names its rating in words.
 * @param props - See {@link StarIconProps}.
 * @param props.className - Sizing and colour classes
 * @param props.filled - Whether the star is filled
 * @returns The star.
 */
export function StarIcon({ className, filled }: StarIconProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={1.6}
      aria-hidden="true"
    >
      <path strokeLinejoin="round" d="M12 3.2l2.63 5.33 5.88.86-4.26 4.15 1 5.86L12 16.63l-5.25 2.77 1-5.86-4.26-4.15 5.88-.86L12 3.2z" />
    </svg>
  )
}

/**
 * The flag that marks a way to report a problem.
 * @param props - See {@link IconProps}.
 * @param props.className - Sizing and colour classes
 * @returns The flag.
 */
export function FlagIcon({ className }: IconProps) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={1.7} stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 3v18M3 4.5h12.5l-2 4 2 4H3" />
    </svg>
  )
}

/**
 * The speech bubble that marks a way to suggest an improvement, the
 * website-level counterpart of {@link FlagIcon}.
 * @param props - See {@link IconProps}.
 * @param props.className - Sizing and colour classes
 * @returns The bubble.
 */
export function SuggestIcon({ className }: IconProps) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={1.7} stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 5.5h16v10H10l-4.5 3.5v-3.5H4z" />
      <path strokeLinecap="round" d="M12 8.5v4M10 10.5h4" />
    </svg>
  )
}
