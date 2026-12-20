import type { SizedBundle } from './types'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries, freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { ANALYSER_FORMAT, SIZE_BOUNDS } from './bounds'

/** What a check found wrong with a report or a failure record. */
export interface SizeProblem {
  /**
   * `invalid`: a member is missing or fails its shape or its bound. `schema-unknown`: the document is written in a schema this copy does
   * not know. `format-unknown`: it names an analyser's format above `ANALYSER_FORMAT`. `too-large`: the document is over its size.
   */
  readonly code: 'invalid' | 'schema-unknown' | 'format-unknown' | 'too-large'
  /** The member that failed, as a path from the document (`files[3].loaded.min`), empty for the document itself; null for a size. */
  readonly member: string | null
}

/** A member's check: the path of the first member that fails below it, relative to it, or null. */
type Check = (value: unknown) => string | null

// note: the roles, formats and failure reasons a report may name
const ROLES = ['own', 'shared', 'workspace', 'npm', 'types', 'docs', 'licences', 'manifest', 'binary', 'other']
const FORMATS = ['esm', 'cjs', 'iife', 'umd', 'script']
const REASONS = ['bound-exceeded', 'analyser-error']

// note: the shapes of a digest of each kind
const SHA256 = /^[0-9a-f]{64}$/
const INTEGRITY = /^sha512-[A-Za-z0-9+/]{86}==$/

/**
 * Tells whether a value is an object JSON holds as one, not an array.
 *
 * @param value - Any value.
 * @returns Whether it is a record.
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !isArray(value)
}

/**
 * Tells whether a value is a name: a text of one to 512 characters, none of them a control character.
 *
 * @param value - Any value.
 * @returns Whether it is a name.
 */
function isName(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const characters = [...value]
  return (
    characters.length >= 1 &&
    characters.length <= SIZE_BOUNDS.nameCharacters &&
    characters.every((character) => {
      const code = character.charCodeAt(0)
      return code > 0x1f && (code < 0x7f || code > 0x9f)
    })
  )
}

/**
 * Tells whether a value is a count: a safe integer of zero or more.
 *
 * @param value - Any value.
 * @returns Whether it is a count.
 */
function isCount(value: unknown): value is number {
  return typeof value === 'number' && isSafeInteger(value) && value >= 0
}

/**
 * Checks the members of a record in order, each by its own check.
 *
 * @param value - The value that should be a record.
 * @param members - Each member's check, in the order they are checked.
 * @returns The path of the first member that fails, empty for a value that is not a record, or null.
 */
function checkRecord(value: unknown, members: Readonly<Record<string, Check>>): string | null {
  if (!isRecord(value)) return ''
  for (const [name, check] of entries(members)) {
    const failed = check(value[name])
    if (failed !== null) return `${name}${failed}`
  }
  return null
}

/**
 * Checks an array's length and each of its items.
 *
 * @param value - The value that should be an array.
 * @param most - The most items it may hold.
 * @param item - Each item's check.
 * @returns The path of the first item that fails, empty for a value that is not an array or is too long, or null.
 */
function checkArray(value: unknown, most: number, item: Check): string | null {
  if (!isArray(value) || value.length > most) return ''
  for (let index = 0; index < value.length; index += 1) {
    const failed = item(value[index])
    if (failed !== null) return `[${index}]${failed}`
  }
  return null
}

/**
 * Turns a predicate into a check of a member with no members of its own.
 *
 * @param holds - Whether a value holds.
 * @returns The check.
 */
function leaf(holds: (value: unknown) => boolean): Check {
  return (value) => (holds(value) ? null : '')
}

/**
 * Prefixes a member's own path with a dot, as a path from its parent writes it.
 *
 * @param check - The member's check.
 * @returns The check, answering paths that start with a dot.
 */
function nested(check: Check): Check {
  return (value) => {
    const failed = check(value)
    return failed === null || failed === '' || failed.startsWith('[') ? failed : `.${failed}`
  }
}

const count = leaf(isCount)
const name = leaf(isName)
const countOrNull = leaf((value) => value === null || isCount(value))

const LOADED: Readonly<Record<string, Check>> = { min: count, minGzip: count, minBrotli: count }

const checkLoaded: Check = nested((value) => checkRecord(value, LOADED))

const BUNDLE: Readonly<Record<string, Check>> = {
  ...LOADED,
  files: (files) => checkArray(files, SIZE_BOUNDS.files, name),
  rendered: (rendered) => checkArray(rendered, SIZE_BOUNDS.files, count),
  external: (external) => checkArray(external, SIZE_BOUNDS.external, name),
}

/**
 * Builds the check of a bundle, of an entry or of one export: a bundle's members, and as many rendered sizes as files.
 *
 * @param own - The checks of the members it holds beside a bundle's, which are checked first.
 * @returns What answers the path of the first member that fails, `rendered` where the sizes are not as many as the files.
 */
function bundleCheck(own: Readonly<Record<string, Check>>): Check {
  return nested((value) => {
    const failed = checkRecord(value, { ...own, ...BUNDLE })
    if (failed !== null) return failed
    const { files, rendered } = value as SizedBundle
    // why: a rendered size is of the file at its index
    return rendered.length === files.length ? null : 'rendered'
  })
}

const checkBundle = bundleCheck({})
const checkExport = bundleCheck({ name })

const checkFile: Check = nested((value) =>
  checkRecord(value, {
    path: name,
    role: leaf((role) => ROLES.includes(role as string)),
    owner: leaf((owner) => owner === null || isName(owner)),
    format: leaf((format) => format === null || FORMATS.includes(format as string)),
    minified: leaf((minified) => typeof minified === 'boolean'),
    sha256: leaf((digest) => typeof digest === 'string' && SHA256.test(digest)),
    raw: count,
    gzip: countOrNull,
    brotli: countOrNull,
    loaded: (loaded) => (loaded === null ? null : checkLoaded(loaded)),
  })
)

const checkConditions: Check = (value) => {
  if (!isRecord(value)) return ''
  for (const [condition, target] of entries(value)) if (!isName(condition) || !isName(target)) return `.${condition}`
  return null
}

const checkEntry: Check = nested((value) =>
  checkRecord(value, {
    subpath: name,
    conditions: checkConditions,
    bundle: (bundle) => (bundle === null ? null : checkBundle(bundle)),
    exports: (exported) => (exported === null ? null : checkArray(exported, SIZE_BOUNDS.exports, checkExport)),
  })
)

const checkHeadline: Check = nested((value) => {
  const failed = checkRecord(value, {
    kind: leaf((kind) => kind === 'min' || kind === 'packed'),
    entry: leaf((entry) => entry === null || isName(entry)),
    bytes: count,
    smallest: (smallest) => (smallest === null ? null : nested((other) => checkRecord(other, { entry: name, bytes: count }))(smallest)),
  })
  if (failed !== null) return failed
  const { kind, entry, bytes, smallest } = value as Readonly<Record<string, unknown>>
  // why: a minified headline is of an entry and the packed size is of the whole tarball
  if ((kind === 'min') !== (entry !== null)) return 'entry'
  // why: the smallest is another entry that holds code, no larger than the largest, and only a minified headline has entries
  if (smallest === null) return null
  const other = smallest as Readonly<Record<string, unknown>>
  return kind === 'min' && other['entry'] !== entry && (other['bytes'] as number) > 0 && (other['bytes'] as number) <= (bytes as number)
    ? null
    : 'smallest'
})

const REPORT: Readonly<Record<string, Check>> = {
  subject: nested((value) =>
    checkRecord(value, {
      name,
      version: name,
      integrity: leaf((integrity) => typeof integrity === 'string' && INTEGRITY.test(integrity)),
      packed: count,
      unpacked: count,
      files: count,
    })
  ),
  measuredWith: nested((value) =>
    checkRecord(value, {
      format: leaf((format) => isCount(format) && format >= 1),
      rollup: name,
      terser: name,
      node: name,
      gzipLevel: leaf((level) => level === 9),
      brotliQuality: leaf((quality) => quality === 11),
    })
  ),
  headline: checkHeadline,
  files: nested((value) => checkArray(value, SIZE_BOUNDS.files, checkFile)),
  entries: nested((value) => checkArray(value, SIZE_BOUNDS.entries, checkEntry)),
  unfollowed: count,
}

const FAILURE: Readonly<Record<string, Check>> = {
  format: leaf((format) => isCount(format) && format >= 1),
  reason: leaf((reason) => REASONS.includes(reason as string)),
  detail: name,
}

/**
 * Builds the answer of a check that found something.
 *
 * @param code - Which kind of problem it is.
 * @param member - The member that failed, or null for a size.
 * @returns The problem, frozen.
 */
function problem(code: SizeProblem['code'], member: string | null): SizeProblem {
  return freeze({ code, member })
}

/**
 * Checks a document's schema, its size and then its members.
 *
 * @param value - A parsed JSON document.
 * @param members - Each member's check, in order.
 * @param bytes - The size of the body as it arrived, or undefined for the size of its JSON text without spaces.
 * @param format - Reads the analyser's format a document that holds names.
 * @returns The first problem, or null.
 */
function checkDocument(
  value: unknown,
  members: Readonly<Record<string, Check>>,
  bytes: number | undefined,
  format: (document: Readonly<Record<string, unknown>>) => unknown
): SizeProblem | null {
  if (!isRecord(value)) return problem('invalid', '')
  if (value['schema'] !== 1) return problem(value['schema'] === undefined ? 'invalid' : 'schema-unknown', 'schema')
  const size = bytes ?? createTextEncoder().encode(stringify(value)).length
  if (size > SIZE_BOUNDS.reportBytes) return problem('too-large', null)
  const failed = checkRecord(value, members)
  if (failed !== null) return problem('invalid', failed)
  return (format(value) as number) > ANALYSER_FORMAT ? problem('format-unknown', null) : null
}

/**
 * Checks a size report against its shape and `SIZE_BOUNDS`, and its format against `ANALYSER_FORMAT`: the writer before it writes, the
 * service before it stores. A member beyond the format's is left alone, so a newer writer's report still reads.
 *
 * @param value - A parsed JSON document.
 * @param bytes - The size of the body as it arrived, in bytes; left out, the size of the document's JSON text without spaces.
 * @returns `null` for a report that holds, else the first problem found.
 *
 * @example A service answering an upload
 * ```typescript
 * import { checkSizeReport } from '@hyperfrontend/badges/size-report'
 *
 * declare const body: unknown
 * declare const bytes: number
 *
 * const found = checkSizeReport(body, bytes)
 * const status = found === null ? 201 : found.code === 'too-large' ? 413 : 422 // format-unknown is a 422 too
 * ```
 */
export function checkSizeReport(value: unknown, bytes?: number): SizeProblem | null {
  return checkDocument(value, REPORT, bytes, (report) => (report['measuredWith'] as Readonly<Record<string, unknown>>)['format'])
}

/**
 * Checks the record that the analyser of a format cannot measure a version: `{ schema: 1, format, reason, detail }`.
 *
 * @param value - A parsed JSON document.
 * @returns `null` for a record that holds, else the first problem found.
 *
 * @example A failure with no detail
 * ```typescript
 * import { checkSizeFailure } from '@hyperfrontend/badges/size-report'
 *
 * checkSizeFailure({ schema: 1, format: 1, reason: 'analyser-error', detail: '' }) // => { code: 'invalid', member: 'detail' }
 * ```
 */
export function checkSizeFailure(value: unknown): SizeProblem | null {
  return checkDocument(value, FAILURE, undefined, (failure) => failure['format'])
}
