/**
 * Finds the element ids a rendered page gives more than once. A link to such an id reaches only
 * the first element carrying it, so the anchor names something the reader may never be shown.
 *
 * @module lib/duplicate-ids
 */

import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'

/**
 * A whole script or style block, which a page renders none of, or an element's `id` attribute,
 * quoted either way. A block ends at its first closing tag, as a browser ends it.
 */
const BLOCK_OR_ID = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|\sid=(?:"([^"]*)"|'([^']*)')/gi

/**
 * Every id a page's markup gives an element, once for each element. Script and style blocks
 * are skipped: the data a framework embeds there quotes ids it does not render.
 *
 * @param html - The page as written to disk
 * @returns Each id, in document order, repeated as often as it is given
 * @example
 * ```typescript
 * elementIds('<h4 id="api-x"></h4><script>"id=\\"y\\""</script>') // ['api-x']
 * ```
 */
export function elementIds(html: string): string[] {
  const ids: string[] = []
  for (const match of html.matchAll(BLOCK_OR_ID)) {
    if (match[1] === undefined) ids.push(match[2] ?? match[3] ?? '')
  }
  return ids
}

/**
 * Every id a page's markup gives more than once, with how many times. Script and style blocks
 * are skipped: the data a framework embeds there quotes ids it does not render.
 *
 * @param html - The page as written to disk
 * @returns Each repeated id and its count, in first-seen order
 * @example
 * ```typescript
 * duplicateIds('<h4 id="api-x"></h4><a id="api-x"></a>') // [['api-x', 2]]
 * ```
 */
export function duplicateIds(html: string): Array<[string, number]> {
  const counts = createMap<string, number>()
  for (const id of elementIds(html)) counts.set(id, (counts.get(id) ?? 0) + 1)
  return [...counts].filter(([, count]) => count > 1)
}
