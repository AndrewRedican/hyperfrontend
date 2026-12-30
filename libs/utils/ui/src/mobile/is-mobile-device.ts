/** The parts of `navigator` this check reads; absent outside a browser or worker. */
interface NavigatorFields {
  /** The browser's user agent string */
  userAgent: string
  /** How many simultaneous touch points the screen supports */
  maxTouchPoints?: number
}

/** The global object, which has no `navigator` outside a browser or worker. */
interface NavigatorGlobal {
  /** The browser's navigator, when there is one */
  navigator?: NavigatorFields
}

/**
 * Detects whether the current device is a mobile device based on the user agent.
 * Also recognises iPads on iPadOS 13 and later, whose Safari reports a desktop Mac user agent,
 * by the touch screen no Mac has. Returns false where there is no `navigator`.
 *
 * @returns True if the device is mobile, false otherwise
 *
 * @example Detecting mobile device
 * ```typescript
 * if (isMobileDevice()) {
 *   showMobileLayout()
 * } else {
 *   showDesktopLayout()
 * }
 * ```
 */
export function isMobileDevice(): boolean {
  const navigator = (globalThis as NavigatorGlobal).navigator
  if (!navigator) return false
  const { userAgent, maxTouchPoints = 0 } = navigator
  return (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
  )
}
