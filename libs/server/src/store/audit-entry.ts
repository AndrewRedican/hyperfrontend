import type { AuditActorFilter, AuditDetail, AuditEntry, AuditPage, AuditQuery, AuditRecord, AuditRecordActor } from './contract'
import type { ArgumentProblem } from './rules'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isFinite, isSafeInteger, parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries, freeze, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { cursorProblem, DEFAULT_LIMIT, firstProblem, limitProblem, sequenceProblem, tenantProblem, unknownMemberProblem } from './rules'

/** What a log keeps of an entry: the action, the six values of the actor, the target and the detail. Frozen, and sharing nothing with the entry. */
export interface AuditFields {
  /** What happened. */
  readonly action: string
  /** Who did it, cut to the six values a record carries, or `null`. */
  readonly actor: AuditRecordActor | null
  /** What it was done to, or `null`. */
  readonly target: string | null
  /** The named facts; empty when none were given. */
  readonly detail: AuditDetail
}

/** A query with every member present, its cursors read as numbers. */
export interface AuditReading {
  /** The most records to return. */
  readonly limit: number
  /** Only records older than this place, or `null`. */
  readonly after: number | null
  /** Only records newer than this place, or `null`. */
  readonly before: number | null
  /** Only records created at or after this time, or `null`. */
  readonly from: number | null
  /** Only records created before this time, or `null`. */
  readonly to: number | null
  /** Only records of this action, or `null`. */
  readonly action: string | null
  /** Only records with this target, or `null`. */
  readonly target: string | null
  /** Only records of this actor, or `null`. */
  readonly actor: AuditActorFilter | null
}

// note: The one code of an entry or a query outside its rules.
const INVALID = 'store-argument-invalid'

// note: The members an entry, a query and the actor a query filters by may hold. An entry's actor is not held to its six values: what is beyond them is dropped.
const ENTRY_MEMBERS: readonly string[] = /*#__PURE__*/ freeze(['action', 'actor', 'target', 'detail'])
const QUERY_MEMBERS: readonly string[] = /*#__PURE__*/ freeze(['limit', 'after', 'before', 'from', 'to', 'action', 'target', 'actor'])
const ACTOR_FILTER_MEMBERS: readonly string[] = /*#__PURE__*/ freeze(['issuer', 'subject'])

// note: One part of an action: the parts are joined by one of `.`, `_` and `-`.
const ACTION_PART = /^[a-z0-9]+$/
const ACTION_JOINT = /[._-]/
const ISSUER = /^[!-~]{1,512}$/
const SUBJECT = /^[!-~]{1,255}$/
const KIND = /^[a-z][a-z0-9-]{0,31}$/
const VIA = /^[!-~]{1,64}$/
const TARGET = /^[ -~]{1,256}$/
// note: The rule of an annotation's name that a step's context holds.
const DETAIL_NAME = /^[a-z][a-z0-9_-]{0,31}$/

// note: A page of a log with nothing to show: no record and neither cursor.
const EMPTY_PAGE: AuditPage = /*#__PURE__*/ freeze({ data: /*#__PURE__*/ freeze([]) })

/**
 * Tells whether a value is an object with members to read.
 *
 * @param value - The value offered.
 * @returns `true` for an object that is neither `null` nor an array.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !isArray(value)
}

/**
 * Tells whether a value is text of one shape.
 *
 * @param value - The value offered.
 * @param pattern - The whole shape, anchored at both ends.
 * @returns `true` for a string of that shape.
 */
function isText(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && pattern.test(value)
}

/**
 * Tells whether a value is an action: lower-case letters and digits in parts joined by one of `.`, `_` and `-`, at most 64 characters.
 *
 * @param value - The value offered.
 * @returns `true` for an action.
 */
function isAction(value: unknown): boolean {
  return typeof value === 'string' && value.length <= 64 && value.split(ACTION_JOINT).every((part) => ACTION_PART.test(part))
}

/**
 * Tells whether a value is an actor a log accepts.
 *
 * @param actor - The value offered, which is not `null`.
 * @returns `true` when the six values a record keeps are each inside their rule; further members are not read.
 */
function isActor(actor: unknown): boolean {
  if (!isRecord(actor) || !isRecord(actor['credential'])) {
    return false
  }
  const { kind, id, via } = actor['credential']
  return (
    isText(actor['issuer'], ISSUER) &&
    isText(actor['subject'], SUBJECT) &&
    tenantProblem(actor['tenant']) === null &&
    isText(kind, KIND) &&
    isText(id, SUBJECT) &&
    (via === undefined || via === null || isText(via, VIA))
  )
}

/**
 * Tells whether a value is the detail of an entry.
 *
 * @param detail - The value offered, which is not `undefined`.
 * @returns `true` for an object of at most 16 members whose names follow the rule and whose values are short strings, finite numbers or booleans.
 */
function isDetail(detail: unknown): boolean {
  if (!isRecord(detail)) {
    return false
  }
  const members = entries(detail)
  return (
    members.length <= 16 &&
    members.every(
      ([name, value]) =>
        DETAIL_NAME.test(name) &&
        (typeof value === 'boolean' || (typeof value === 'string' && value.length <= 256) || (typeof value === 'number' && isFinite(value)))
    )
  )
}

/**
 * Checks the four fields of an entry wherever they are held: in what a service appends, and in a line a log on files reads back, which holds more beside them.
 *
 * @param holder - The value that holds the fields, which no compiler need have seen.
 * @returns `store-argument-invalid` for a value that is no object or holds a field outside its rule, else `null`. An actor may hold more than its six values.
 *
 * @example The fields of two entries
 * ```typescript
 * fieldsProblem({ action: 'release.put', actor: null }) // null
 * fieldsProblem({ action: 'Release Put', actor: null }) // 'store-argument-invalid'
 * fieldsProblem({ action: 'release.put' }) // 'store-argument-invalid': the actor is written out, `null` included
 * ```
 */
export function fieldsProblem(holder: unknown): ArgumentProblem {
  if (!isRecord(holder)) {
    return INVALID
  }
  const { action, actor, target, detail } = holder
  const inside =
    isAction(action) &&
    (actor === null || isActor(actor)) &&
    (target === undefined || target === null || isText(target, TARGET)) &&
    (detail === undefined || isDetail(detail))
  return inside ? null : INVALID
}

/**
 * Checks what a service appends, before anything is written.
 *
 * @param entry - The value offered as an entry, which no compiler need have seen.
 * @returns `store-argument-invalid` for an entry with a member no entry has or a field outside its rule, else `null`.
 *
 * @example An entry a log refuses
 * ```typescript
 * entryProblem({ action: 'release.put', actor: null }) // null
 * entryProblem({ action: 'Release Put', actor: null }) // 'store-argument-invalid'
 * entryProblem({ action: 'release.put', actor: null, details: { count: 1 } }) // 'store-argument-invalid': the member is `detail`
 * ```
 */
export function entryProblem(entry: unknown): ArgumentProblem {
  return firstProblem(unknownMemberProblem(entry, ENTRY_MEMBERS), fieldsProblem(entry))
}

/**
 * Copies what a log keeps of an entry that passed `entryProblem`: of the actor exactly six values, so no scope, role or other member travels into a record.
 *
 * @param entry - The entry as a service handed it in.
 * @returns The four fields of a record, frozen at every depth and sharing nothing with the entry.
 *
 * @example An actor is cut to its six values
 * ```typescript
 * const fields = auditFields({
 *   action: 'release.put',
 *   actor: { issuer: 'https://id.example', subject: 'u-1', tenant: 'acme', credential: { kind: 'session', id: 's-1', scopes: ['write'] } },
 * })
 * fields.actor?.credential // { kind: 'session', id: 's-1', via: null }
 * fields.target // null
 * ```
 */
export function auditFields(entry: AuditEntry): AuditFields {
  const { action, actor, target, detail } = entry
  return freeze({
    action,
    actor:
      actor === null
        ? null
        : freeze({
            issuer: actor.issuer,
            subject: actor.subject,
            tenant: actor.tenant,
            credential: freeze({ kind: actor.credential.kind, id: actor.credential.id, via: actor.credential.via ?? null }),
          }),
    target: target ?? null,
    detail: freeze(fromEntries(entries(detail ?? {}))),
  })
}

/**
 * Builds one record as a read returns it.
 *
 * @param sequence - The record's place in its tenant's log, from 1.
 * @param tenant - The tenant whose log holds the record.
 * @param createdAt - The clock's reading at the append.
 * @param fields - What `auditFields` kept of the entry.
 * @returns The record, frozen, its id the decimal text of its place.
 *
 * @example The third record of a tenant
 * ```typescript
 * auditRecord(3, 'acme', 1700000000000, auditFields({ action: 'push', actor: null })).id // '3'
 * ```
 */
export function auditRecord(sequence: number, tenant: string, createdAt: number, fields: AuditFields): AuditRecord {
  return freeze({ id: `${sequence}`, tenant, createdAt, ...fields })
}

/**
 * Tells whether a value is a time a query may name.
 *
 * @param value - The value offered as `from` or `to`.
 * @returns `true` for `undefined` and for a non-negative safe integer.
 */
function isTime(value: unknown): boolean {
  return value === undefined || (isSafeInteger(value) && (value as number) >= 0)
}

/**
 * Checks the query of a read, before anything is read.
 *
 * @param query - The value offered as a query; `undefined` is a query that names nothing.
 * @returns `store-cursor-invalid` for a cursor that is no place in a log, `store-argument-invalid` for anything else outside its rule, both cursors together
 * and a member no query has, of the query or of its `actor`, included, else `null`.
 *
 * @example The two refusals of a query
 * ```typescript
 * queryProblem({ after: '12', limit: 50 }) // null
 * queryProblem({ after: '0' }) // 'store-cursor-invalid'
 * queryProblem({ after: '12', before: '4' }) // 'store-argument-invalid'
 * queryProblem({ actions: 'push' }) // 'store-argument-invalid'
 * ```
 */
export function queryProblem(query: unknown): ArgumentProblem {
  if (query === undefined) {
    return null
  }
  if (!isRecord(query)) {
    return INVALID
  }
  const { limit, after, before, from, to, action, target, actor } = query
  const filtersInside =
    isTime(from) &&
    isTime(to) &&
    (action === undefined || typeof action === 'string') &&
    (target === undefined || typeof target === 'string') &&
    (actor === undefined || (isRecord(actor) && typeof actor['issuer'] === 'string' && typeof actor['subject'] === 'string'))
  return firstProblem(
    unknownMemberProblem(query, QUERY_MEMBERS),
    unknownMemberProblem(actor, ACTOR_FILTER_MEMBERS),
    limitProblem(limit),
    cursorProblem(after, sequenceProblem),
    cursorProblem(before, sequenceProblem),
    after !== undefined && before !== undefined ? INVALID : null,
    filtersInside ? null : INVALID
  )
}

/**
 * Reads a query that passed `queryProblem` into a form with every member present.
 *
 * @param query - The query as a caller wrote it, or `undefined`.
 * @returns The reading: the limit defaulted to 50, each cursor as a number, each filter left out as `null`.
 *
 * @example The reading of a query that names a cursor alone
 * ```typescript
 * auditReading({ after: '12' })
 * // { limit: 50, after: 12, before: null, from: null, to: null, action: null, target: null, actor: null }
 * ```
 */
export function auditReading(query: AuditQuery | undefined): AuditReading {
  const { limit = DEFAULT_LIMIT, after, before, from = null, to = null, action = null, target = null, actor = null } = query ?? {}
  return {
    limit,
    after: after === undefined ? null : parseInt(after, 10),
    before: before === undefined ? null : parseInt(before, 10),
    from,
    to,
    action,
    target,
    actor,
  }
}

/**
 * Tells whether a record passes the filters of a reading. The cursors and the limit play no part.
 *
 * @param record - A record of the log being read.
 * @param reading - What `auditReading` made of the query.
 * @returns `true` when every filter the query names matches exactly; an actor matches on its issuer and its subject together.
 *
 * @example Filtering by action
 * ```typescript
 * const record = auditRecord(1, 'acme', 1700000000000, auditFields({ action: 'push', actor: null }))
 * matchesReading(record, auditReading({ action: 'push' })) // true
 * matchesReading(record, auditReading({ action: 'release.put' })) // false
 * ```
 */
export function matchesReading(record: AuditRecord, reading: AuditReading): boolean {
  const { from, to, action, target, actor } = reading
  return (
    (from === null || record.createdAt >= from) &&
    (to === null || record.createdAt < to) &&
    (action === null || record.action === action) &&
    (target === null || record.target === target) &&
    (actor === null || (record.actor !== null && record.actor.issuer === actor.issuer && record.actor.subject === actor.subject))
  )
}

/**
 * Reads one page out of a log whose records are reached by their place: the walk the memory log and the file log share.
 * With no cursor it takes the newest matches; with `after` the newest among the older ones; with `before` the matches nearest above the cursor.
 *
 * @param reading - What `auditReading` made of the query.
 * @param oldest - The place of the oldest record the log still holds; above `newest` for a log that holds none.
 * @param newest - The place of the newest record.
 * @param recordAt - Reads the record at a place from `oldest` to `newest`.
 * @returns The page, frozen, newest first: `after` when an older record matches, `before` whenever it holds a record.
 *
 * @example The newest two of five records
 * ```typescript
 * const records = [1, 2, 3, 4, 5].map((place) => auditRecord(place, 'acme', 1700000000000, auditFields({ action: 'push', actor: null })))
 * const page = auditPage(auditReading({ limit: 2 }), 1, 5, (place) => records[place - 1])
 * page.data.map((record) => record.id) // ['5', '4']
 * page.after // '4'
 * ```
 */
export function auditPage(reading: AuditReading, oldest: number, newest: number, recordAt: (sequence: number) => AuditRecord): AuditPage {
  const { limit, after, before, from, to } = reading
  if (from !== null && to !== null && from >= to) {
    return EMPTY_PAGE
  }
  const walk = (start: number, step: 1 | -1, most: number): AuditRecord[] => {
    const found: AuditRecord[] = []
    for (let sequence = start; found.length < most && sequence >= oldest && sequence <= newest; sequence += step) {
      const record = recordAt(sequence)
      if (matchesReading(record, reading)) {
        found.push(record)
      }
    }
    return found
  }
  // why: one record past the page tells whether an older one matches without a second walk
  const down = before === null ? walk(min(newest, (after ?? newest + 1) - 1), -1, limit + 1) : []
  const data = before === null ? down.slice(0, limit) : walk(max(oldest, before + 1), 1, limit).reverse()
  if (data.length === 0) {
    return EMPTY_PAGE
  }
  const older = before === null ? down.length > limit : walk(min(newest, before), -1, 1).length > 0
  return freeze({
    data: freeze(data),
    ...(older ? { after: data[data.length - 1].id } : {}),
    before: data[0].id,
  })
}
