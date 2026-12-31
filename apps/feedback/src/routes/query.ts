import type { ServiceRequest } from '@hyperfrontend/server'
import type { SurfaceOrder } from '../report/tally'
import type { Window } from '../state/records'
import { httpError } from '@hyperfrontend/server'
import { isSurface } from '../contract/surface'

// note: A whole number as a query writes it: digits alone, few enough that every one is a time a date can hold.
const DIGITS = /^[0-9]{1,15}$/

// note: An id as the store keeps it, which an export's `after` hands back.
const ID = /^[0-9]{15}-[0-9a-z]{10}$/

/**
 * Reads a whole number of the query string.
 *
 * @param request - The request, whose query string is read.
 * @param name - Which parameter holds it.
 * @param fallback - The number when the query does not name it.
 * @param least - The least it may be.
 * @param most - The most it may be.
 * @returns The number as given, or the fallback.
 * @throws {HttpError} 400 `query-invalid` for text that is no whole number, or one outside its bounds.
 */
export function numberOf(request: ServiceRequest, name: string, fallback: number, least: number, most: number): number {
  const text = request.query.get(name)
  if (text === null) return fallback
  const value = DIGITS.test(text) ? Number(text) : -1
  if (value < least || value > most) throw httpError(400, 'query-invalid')
  return value
}

/**
 * Reads one of a set of words of the query string.
 *
 * @param request - The request, whose query string is read.
 * @param name - Which parameter holds it.
 * @param words - The words it may be.
 * @returns The word, or `null` when the query does not name it.
 * @throws {HttpError} 400 `query-invalid` for any other text.
 */
export function wordOf<Word extends string>(request: ServiceRequest, name: string, words: readonly Word[]): Word | null {
  const text = request.query.get(name)
  if (text === null) return null
  if (!words.includes(text as Word)) throw httpError(400, 'query-invalid')
  return text as Word
}

/**
 * Reads the window a query asks about: `since` and `until` in milliseconds since the epoch, all that is held before now when neither is named.
 *
 * @param request - The request, whose query string is read.
 * @param now - The time, in milliseconds since the epoch.
 * @returns The window, its start included and its end left out.
 * @throws {HttpError} 400 `query-invalid` for a time that does not read, or a window that ends before it starts.
 */
export function windowOf(request: ServiceRequest, now: number): Window {
  const until = numberOf(request, 'until', now + 1, 0, 999999999999999)
  const since = numberOf(request, 'since', 0, 0, until)
  return { since, until }
}

/**
 * Reads the surface a query narrows to: that page and every page below it.
 *
 * @param request - The request, whose query string is read.
 * @param sections - The sections of the website a surface may name.
 * @returns The surface, or `null` when the query names none.
 * @throws {HttpError} 400 `query-invalid` for text that is no surface.
 */
export function surfaceOf(request: ServiceRequest, sections: readonly string[]): string | null {
  const text = request.query.get('surface')
  if (text === null) return null
  if (!isSurface(text, sections)) throw httpError(400, 'query-invalid')
  return text
}

/**
 * Reads how surfaces are ranked.
 *
 * @param request - The request, whose query string is read.
 * @returns The order: `lowest` when the query names none.
 * @throws {HttpError} 400 `query-invalid` for any word but `lowest`, `highest` and `most`.
 */
export function orderOf(request: ServiceRequest): SurfaceOrder {
  return wordOf<SurfaceOrder>(request, 'order', ['lowest', 'highest', 'most']) ?? 'lowest'
}

/**
 * Reads where an export continues: after the id the page before handed back.
 *
 * @param request - The request, whose query string is read.
 * @returns The id, or `null` for the first page.
 * @throws {HttpError} 400 `query-invalid` for text that is no id.
 */
export function afterOf(request: ServiceRequest): string | null {
  const text = request.query.get('after')
  if (text === null) return null
  if (!ID.test(text)) throw httpError(400, 'query-invalid')
  return text
}
