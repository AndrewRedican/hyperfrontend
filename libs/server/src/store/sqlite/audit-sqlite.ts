import type { AuditReading } from '../audit-entry'
import type { AuditDetail, AuditEntry, AuditLog, AuditPage, AuditQuery, AuditRecord } from '../contract'
import type { Database } from './database'
import type { SqliteValue } from './driver'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { auditFields, auditReading, auditRecord, entryProblem, queryProblem } from '../audit-entry'
import { refuse } from '../built-in-support'
import { tenantProblem } from '../rules'
import { kept, nextOfCounter, storedJson } from './database'

/** What a statement reads of one record. */
interface RecordRow {
  /** The record's place in its tenant's log. */
  readonly seq: number
  /** The clock's reading at the append. */
  readonly created_at: number
  /** What happened. */
  readonly action: string
  /** The actor's issuer, or `null` for a record without an actor. */
  readonly actor_issuer: string | null
  /** The actor's subject, or `null` for a record without an actor. */
  readonly actor_subject: string | null
  /** The tenant the actor acted in, or `null`. */
  readonly actor_tenant: string | null
  /** The kind of the actor's credential, or `null`. */
  readonly actor_kind: string | null
  /** The id of the actor's credential, or `null`. */
  readonly actor_id: string | null
  /** The gateway key that forwarded the credential, or `null`. */
  readonly actor_via: string | null
  /** What it was done to, or `null`. */
  readonly target: string | null
  /** The JSON text of the detail. */
  readonly detail: string
}

/** A statement with the values bound to it. */
export interface BoundStatement {
  /** The statement's text. */
  readonly sql: string
  /** The values, in the order of the statement's parameters. */
  readonly parameters: readonly SqliteValue[]
}

// note: A page of a log with nothing to show: no record and neither cursor.
const EMPTY_PAGE: AuditPage = /*#__PURE__*/ freeze({ data: /*#__PURE__*/ freeze([]) })

const COLUMNS = 'seq, created_at, action, actor_issuer, actor_subject, actor_tenant, actor_kind, actor_id, actor_via, target, detail'

const INSERT = `INSERT INTO audit (tenant, ${COLUMNS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`

/**
 * Names the index a read of the log is told to use. Without statistics, which nothing gathers, the planner walks the primary key for every filter
 * once a query selects the whole row, so the query names its index: the actor's when the query has an actor, else the target's, else the action's.
 *
 * @param reading - The query, read.
 * @returns The index, or `null` for a query with none of the three filters, which the primary key serves.
 *
 * @example The index of a query with two filters
 * ```typescript
 * auditIndex(auditReading({ actor: { issuer: 'https://id.example', subject: 'user-41' }, action: 'push' })) // 'audit_actor'
 * auditIndex(auditReading({ from: 1700000000000 })) // null
 * ```
 */
export function auditIndex(reading: AuditReading): string | null {
  if (reading.actor !== null) {
    return 'audit_actor'
  }
  if (reading.target !== null) {
    return 'audit_target'
  }
  return reading.action === null ? null : 'audit_action'
}

/**
 * Builds the tail every statement of one read shares: the table with its named index, the tenant and the filters, with their values.
 *
 * @param tenant - The tenant whose log is read.
 * @param reading - The query, read.
 * @returns The text from `FROM` to the last filter, and the values it binds.
 */
function filtered(tenant: string, reading: AuditReading): BoundStatement {
  const { from, to, action, target, actor } = reading
  const index = auditIndex(reading)
  const conditions: [string, ...SqliteValue[]][] = [
    ['tenant = ?', tenant],
    ...(from === null ? [] : [['created_at >= ?', from] as [string, SqliteValue]]),
    ...(to === null ? [] : [['created_at < ?', to] as [string, SqliteValue]]),
    ...(action === null ? [] : [['action = ?', action] as [string, SqliteValue]]),
    ...(target === null ? [] : [['target = ?', target] as [string, SqliteValue]]),
    ...(actor === null ? [] : [['actor_issuer = ? AND actor_subject = ?', actor.issuer, actor.subject] as [string, ...SqliteValue[]]]),
  ]
  return {
    sql: `FROM audit${index === null ? '' : ` INDEXED BY ${index}`} WHERE ${conditions.map(([condition]) => condition).join(' AND ')}`,
    parameters: conditions.flatMap(([, ...values]) => values),
  }
}

/**
 * Builds the statement that reads one page: the newest matches for a query without a cursor or with `after`, and for `before` the matches
 * nearest above the cursor, oldest first. A page that reads downwards asks for one row more than its limit, which tells whether an older record matches.
 *
 * @param tenant - The tenant whose log is read.
 * @param reading - The query, read.
 * @returns The statement and the values it binds.
 *
 * @example The statement of a filtered read
 * ```typescript
 * auditPageStatement('acme', auditReading({ action: 'push', limit: 20 })).sql
 * // 'SELECT seq, ... FROM audit INDEXED BY audit_action WHERE tenant = ? AND action = ? ORDER BY seq DESC LIMIT ?'
 * ```
 */
export function auditPageStatement(tenant: string, reading: AuditReading): BoundStatement {
  const { limit, after, before } = reading
  const { sql, parameters } = filtered(tenant, reading)
  if (before !== null) {
    return { sql: `SELECT ${COLUMNS} ${sql} AND seq > ? ORDER BY seq ASC LIMIT ?`, parameters: [...parameters, before, limit] }
  }
  return after === null
    ? { sql: `SELECT ${COLUMNS} ${sql} ORDER BY seq DESC LIMIT ?`, parameters: [...parameters, limit + 1] }
    : { sql: `SELECT ${COLUMNS} ${sql} AND seq < ? ORDER BY seq DESC LIMIT ?`, parameters: [...parameters, after, limit + 1] }
}

/**
 * Builds the statement that tells whether a record older than a place matches the query, with the same index and filters as the page's.
 *
 * @param tenant - The tenant whose log is read.
 * @param reading - The query, read.
 * @param below - The place of the oldest record of the page.
 * @returns The statement and the values it binds.
 *
 * @example Probing below the oldest record of a page read by `before`
 * ```typescript
 * auditOlderStatement('acme', auditReading({ before: '40' }), 41).sql
 * // 'SELECT 1 AS present FROM audit WHERE tenant = ? AND seq < ? LIMIT 1'
 * ```
 */
export function auditOlderStatement(tenant: string, reading: AuditReading, below: number): BoundStatement {
  const { sql, parameters } = filtered(tenant, reading)
  return { sql: `SELECT 1 AS present ${sql} AND seq < ? LIMIT 1`, parameters: [...parameters, below] }
}

/**
 * Tells whether the probe below a page finds a record.
 *
 * @param database - The open database.
 * @param probe - The statement `auditOlderStatement` built.
 * @returns `true` when an older record matches the query.
 */
function isOlderRecord(database: Database, probe: BoundStatement): boolean {
  return database.get(probe.sql, ...probe.parameters) !== undefined
}

/**
 * Builds a record from its row.
 *
 * @param tenant - The tenant whose log holds the record.
 * @param row - What the statement read.
 * @returns The record, frozen.
 * @throws {StoreError} `store-corrupt` for a detail whose text does not parse.
 */
function recordOf(tenant: string, row: RecordRow): AuditRecord {
  return auditRecord(
    row.seq,
    tenant,
    row.created_at,
    freeze({
      action: row.action,
      actor:
        row.actor_subject === null
          ? null
          : freeze({
              issuer: row.actor_issuer as string,
              subject: row.actor_subject,
              tenant: row.actor_tenant as string,
              credential: freeze({ kind: row.actor_kind as string, id: row.actor_id as string, via: row.actor_via }),
            }),
      target: row.target,
      detail: freeze(storedJson(row.detail) as AuditDetail),
    })
  )
}

/**
 * Builds the audit log over an open database. An append draws the record's place from its tenant's own counter inside one write transaction,
 * so a log has no gap and tells nothing of another tenant's; a read names the index of its filter and never scans for one.
 *
 * @param database - The open database.
 * @returns The log, frozen.
 *
 * @example Appending a record and reading the newest page of one action
 * ```typescript
 * const audit = sqliteAuditLog(database)
 * await audit.append('acme', { action: 'release.put', actor: null, target: 'clock-shell@1.4.0' })
 * const page = await audit.read('acme', { action: 'release.put', limit: 20 })
 * // page.data[0].id === '1'
 * ```
 */
export function sqliteAuditLog(database: Database): AuditLog {
  return freeze({
    append: async (tenant: string, entry: AuditEntry) => {
      refuse(tenantProblem(tenant), entryProblem(entry))
      const fields = auditFields(entry)
      const { action, actor, target, detail } = fields
      const createdAt = database.now()
      const sequence = database.transaction(() => {
        const next = nextOfCounter(database, tenant, 'audit')
        database.run(
          INSERT,
          tenant,
          next,
          createdAt,
          action,
          actor === null ? null : actor.issuer,
          actor === null ? null : actor.subject,
          actor === null ? null : actor.tenant,
          actor === null ? null : actor.credential.kind,
          actor === null ? null : actor.credential.id,
          actor === null ? null : actor.credential.via,
          target,
          stringify(detail)
        )
        return kept(next)
      })
      return auditRecord(sequence, tenant, createdAt, fields)
    },
    read: async (tenant: string, query?: AuditQuery) => {
      refuse(tenantProblem(tenant), queryProblem(query))
      const reading = auditReading(query)
      const { limit, before, from, to } = reading
      if (from !== null && to !== null && from >= to) {
        return EMPTY_PAGE
      }
      const page = auditPageStatement(tenant, reading)
      const rows = database.all<RecordRow>(page.sql, ...page.parameters)
      // how: a read upwards comes oldest first, so it is turned round; a read downwards holds one row past its limit at most
      const shown = before === null ? rows.slice(0, limit) : rows.reverse()
      if (shown.length === 0) {
        return EMPTY_PAGE
      }
      const data = shown.map((row) => recordOf(tenant, row))
      const oldest = shown[shown.length - 1].seq
      const older = before === null ? rows.length > limit : isOlderRecord(database, auditOlderStatement(tenant, reading, oldest))
      return freeze({ data: freeze(data), ...(older ? { after: `${oldest}` } : {}), before: data[0].id })
    },
  })
}
