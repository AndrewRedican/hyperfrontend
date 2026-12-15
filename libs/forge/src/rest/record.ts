/* lint-disable workspace/lib-require-jsdoc-example */
import type { ForgeError } from '../error'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { forgeError } from '../error'

/** An object of a host's answer, its members not yet looked at. */
export type HostRecord = Readonly<Record<string, unknown>>

/**
 * Tells whether a value of an answer is an object with members.
 *
 * @param value - Any value of a parsed body.
 * @returns `true` for an object that is no list.
 */
export function isHostRecord(value: unknown): value is HostRecord {
  return typeof value === 'object' && value !== null && !isArray(value)
}

/**
 * Builds the error for an answer that has the right status and not the content the host's documentation gives it.
 *
 * @param lacking - What the answer should have held.
 * @returns The error, `unavailable`: the fault is the host's, or that of something answering in its place.
 */
export function unexpectedAnswer(lacking: string): ForgeError {
  return forgeError('unavailable', `The host's answer does not hold ${lacking}.`, { detail: 'unexpected-answer' })
}

/**
 * Walks down the members of an answer.
 *
 * @param value - Where the walk starts.
 * @param keys - The member of each step.
 * @returns What the last step found, or `undefined` where one of them found no object.
 */
export function valueAt(value: unknown, ...keys: readonly string[]): unknown {
  return keys.reduce<unknown>((held, key) => (isHostRecord(held) ? held[key] : undefined), value)
}

/**
 * Reads a text of an answer, and rejects the answer that has none there.
 *
 * @param value - Where the walk starts.
 * @param keys - The member of each step.
 * @returns What the last step found.
 */
export function textAt(value: unknown, ...keys: readonly string[]): string {
  const found = valueAt(value, ...keys)
  if (typeof found !== 'string') {
    throw unexpectedAnswer(keys.join('.'))
  }
  return found
}

/**
 * Reads a whole number of an answer as text, which is how a contract holds an id.
 *
 * @param value - Where the walk starts.
 * @param keys - The member of each step.
 * @returns The number's digits.
 */
export function idAt(value: unknown, ...keys: readonly string[]): string {
  const found = valueAt(value, ...keys)
  if (!isSafeInteger(found)) {
    throw unexpectedAnswer(keys.join('.'))
  }
  return `${found as number}`
}

/**
 * Reads the address of a page. One that is no web address is an answer nobody should print or open.
 *
 * @param value - Where the walk starts.
 * @param key - The member that holds the address.
 * @returns The address, as a parsed URL writes it.
 */
export function pageAt(value: unknown, key: string): string {
  const text = textAt(value, key)
  let page: URL | null
  try {
    page = createURL(text)
  } catch {
    page = null
  }
  if (page === null || (page.protocol !== 'https:' && page.protocol !== 'http:')) {
    throw unexpectedAnswer(`a web address in ${key}`)
  }
  return page.href
}

/**
 * Reads a list of an answer, passing over an entry that is no object: one host writes a null for a record it could not load.
 *
 * @param value - The list, or what stands in its place.
 * @returns Every object of the list.
 */
export function recordsOf(value: unknown): readonly HostRecord[] {
  if (!isArray(value)) {
    throw unexpectedAnswer('a list')
  }
  return value.filter(isHostRecord)
}

/**
 * Reads the names of a list whose entries are names or objects that have one: hosts write a label either way.
 *
 * @param value - The record that holds the list.
 * @param key - The member the list is in.
 * @returns Every name; none where the host left the list out.
 */
export function namesAt(value: HostRecord, key: string): readonly string[] {
  const listed = value[key]
  return (isArray(listed) ? listed : []).flatMap((entry: unknown) => {
    const name = isHostRecord(entry) ? entry['name'] : entry
    return typeof name === 'string' ? [name] : []
  })
}
