import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

// note: The types of a value JSON holds as a member; a member of any other type is left out, as `JSON.stringify` leaves it out.
const HELD: ReadonlySet<string> = /*#__PURE__*/ createSet(['object', 'string', 'number', 'boolean', 'bigint'])

/**
 * Writes JSON text with the members of every object in ascending order of code unit and no space: what "the same content"
 * is compared by. A member JSON cannot hold is left out and an item it cannot hold is `null`, as in any JSON text.
 *
 * @param value - Data as JSON holds it: what a parsed document is.
 * @returns The one text every writer of the same content produces.
 * @throws {TypeError} For a value JSON cannot write at all, a `BigInt` among them.
 *
 * @example Two documents with the same content, whatever order their members were written in
 * ```typescript
 * import { canonicalJson } from '@hyperfrontend/forge/runs'
 *
 * canonicalJson({ state: 'running', id: 'lib-forge:test', startedAt: 1765000000000 })
 * // => '{"id":"lib-forge:test","startedAt":1765000000000,"state":"running"}'
 *
 * canonicalJson({ startedAt: 1765000000000, id: 'lib-forge:test', state: 'running' })
 * // => '{"id":"lib-forge:test","startedAt":1765000000000,"state":"running"}'
 * ```
 *
 * @example Members are ordered as text, so a member named `10` comes before one named `9`
 * ```typescript
 * import { canonicalJson } from '@hyperfrontend/forge/runs'
 *
 * canonicalJson({ 9: 'success', 10: 'failure' }) // => '{"10":"failure","9":"success"}'
 * ```
 */
export function canonicalJson(value: unknown): string {
  if (typeof value !== 'object' || value === null) {
    // why: an item JSON cannot hold is written as null, and a document that is nothing is the same null
    return stringify(value) ?? 'null'
  }
  if (isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  }
  const record = value as Readonly<Record<string, unknown>>
  const members = keys(record)
    .sort()
    .flatMap((key) => (HELD.has(typeof record[key]) ? [`${stringify(key)}:${canonicalJson(record[key])}`] : []))
  return `{${members.join(',')}}`
}
