import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'

/** The parts of `navigator` that name the user's language. */
interface LanguageFields {
  /** The user's preferred language */
  language?: string
  /** The language older Internet Explorer versions report instead */
  userLanguage?: string
}

/** The global object, which has no `navigator` in Node.js before version 21. */
interface LanguageGlobal {
  /** The browser's navigator, when there is one */
  navigator?: LanguageFields
}

const SHORT = 'short'
const D2 = '2-digit'

/**
 * Converts a Unix timestamp to a formatted date-time string.
 *
 * @param timestamp - The Unix timestamp in milliseconds
 * @returns A formatted date-time string in the user's locale with UTC timezone
 *
 * @example Formatting timestamp
 * ```typescript
 * timestampToDateTime(1704067200000)
 * // => 'Mon, 01/01/2024, 00:00:00 UTC' (varies by locale)
 * ```
 */
export function timestampToDateTime(timestamp: number): string {
  const date = createDate(timestamp)
  const options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: D2,
    day: D2,
    hour: D2,
    minute: D2,
    second: D2,
    timeZone: 'UTC',
    timeZoneName: SHORT,
    weekday: SHORT,
    hour12: false,
    hourCycle: 'h23',
  }

  // compat: node<21 has no navigator; the runtime's default locale stands in for it.
  const navigator = (globalThis as LanguageGlobal).navigator
  return date.toLocaleString(navigator?.language || navigator?.userLanguage, options)
}
