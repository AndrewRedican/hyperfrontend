/* lint-disable workspace/lib-require-jsdoc-example */
import type { WebhookHeaderLookup } from '../webhook'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'

// note: The largest code unit a byte string holds: one character per byte.
const LARGEST_BYTE = 0xff

/**
 * Reads one header of a request, telling a value from a header the request lacks and from one it carries in a form no single header has.
 *
 * @param headers - The request's headers: a lookup such as `Headers`, or a record by name in any case, such as Node's.
 * @param name - The header's name, in lower case.
 * @returns The value; `undefined` where the request has no such header; `null` where it is repeated, of another type, or the headers cannot be read.
 */
export function headerOf(headers: unknown, name: string): string | null | undefined {
  if (headers === null || typeof headers !== 'object') return null
  // why: read with typeof, so a record that holds a header named get is still read as a record
  if (typeof (headers as Partial<WebhookHeaderLookup>).get === 'function') {
    const value: unknown = (headers as WebhookHeaderLookup).get(name)
    // why: a lookup has no other way to say the request lacks the header
    if (value === null) return undefined
    return typeof value === 'string' ? value : null
  }
  const record = headers as Readonly<Record<string, unknown>>
  const named = keys(record).filter((key) => key.toLowerCase() === name)
  if (named.length === 0) return undefined
  // why: two keys that differ only in case are one header sent twice
  if (named.length > 1) return null
  const value = record[named[0] as string]
  if (value === undefined) return undefined
  if (typeof value === 'string') return value
  // why: Node's headersDistinct gives every header as a list, one item per line
  if (isArray(value) && value.length === 1 && typeof value[0] === 'string') return value[0]
  return null
}

/**
 * Takes a header's value as the bytes it arrived as: HTTP stacks hand a header over as one character per byte.
 *
 * @param text - The header's value.
 * @returns One byte per character, or null where a character is above U+00FF and so stands for no byte.
 */
export function byteStringOf(text: string): Uint8Array<ArrayBuffer> | null {
  const bytes = createUint8Array(text.length)
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    if (code > LARGEST_BYTE) return null
    bytes[index] = code
  }
  return bytes
}
