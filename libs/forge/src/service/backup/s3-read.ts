import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** What a body read with a bound does once it passes the bound: rejects, or keeps what came before and stops reading. */
export type OverBound = 'refuse' | 'cut'

// note: The five entities XML escapes, as a listing writes a key that holds one.
const ENTITIES: Readonly<Record<string, string>> = /*#__PURE__*/ freeze({
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&amp;': '&',
})

/**
 * Reads every element of one name out of an XML answer, without its tags.
 *
 * @param xml - An answer of the store.
 * @param tag - The element's name.
 * @returns What each element holds, in order.
 *
 * @example The uploads of a listing
 * ```typescript
 * elementsOf('<R><Upload><Key>a</Key></Upload><Upload><Key>b</Key></Upload></R>', 'Upload')
 * // ['<Key>a</Key>', '<Key>b</Key>']
 * ```
 */
export function elementsOf(xml: string, tag: string): readonly string[] {
  return xml
    .split(`<${tag}>`)
    .slice(1)
    .map((rest) => rest.slice(0, rest.indexOf(`</${tag}>`)))
}

/**
 * Reads the text of the first element of one name, its entities decoded.
 *
 * @param xml - An answer of the store, or one element of it.
 * @param tag - The element's name.
 * @returns The text, or the empty text when there is no such element.
 *
 * @example A key that holds an ampersand
 * ```typescript
 * textOf('<Contents><Key>a &amp; b</Key></Contents>', 'Key') // 'a & b'
 * textOf('<Contents></Contents>', 'Size') // ''
 * ```
 */
export function textOf(xml: string, tag: string): string {
  return (elementsOf(xml, tag)[0] ?? '').replace(/&(lt|gt|quot|apos|amp);/g, (entity) => ENTITIES[entity] as string)
}

/**
 * Reads an answer's body as UTF-8 text, never more than a bound of bytes, so that a broken or hostile store cannot fill the memory of
 * the process: the stream is read with a running count and cancelled once the count passes the bound.
 *
 * @param response - An answer of the store.
 * @param most - The most bytes read.
 * @param over - `refuse` to reject with `backup-store-answer-too-large` past the bound, `cut` to keep the first `most` bytes.
 * @returns The text of the body, or of its first `most` bytes when cut; the empty text for an answer without a body.
 *
 * @example A listing, and the reason of a refusal
 * ```typescript
 * const xml = await readBounded(listing, 16777216, 'refuse') // rejects with backup-store-answer-too-large past 16 MiB
 * const reason = await readBounded(refusal, 65536, 'cut') // the first 64 KiB at most
 * ```
 */
export async function readBounded(response: Response, most: number, over: OverBound): Promise<string> {
  if (response.body === null) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let count = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (count + value.byteLength > most) {
      await reader.cancel()
      if (over === 'refuse') throw createError('backup-store-answer-too-large')
      chunks.push(value.subarray(0, most - count))
      break
    }
    chunks.push(value)
    count += value.byteLength
  }
  return Buffer.concat(chunks).toString('utf8')
}
