/** The parts of `navigator` this check reads; absent outside a browser or worker. */
interface NavigatorFields {
  /** The browser's user agent string */
  userAgent: string
}

/** The global object, which has no `navigator` outside a browser or worker. */
interface NavigatorGlobal {
  /** The browser's navigator, when there is one */
  navigator?: NavigatorFields
}

/**
 * Detects whether the current device is a mobile device based on the user agent.
 * Returns false where there is no `navigator`.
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
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
}
