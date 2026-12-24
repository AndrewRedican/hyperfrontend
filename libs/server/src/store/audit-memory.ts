import type { AuditEntry, AuditLog, AuditMemoryOptions, AuditQuery, AuditRecord, StoreDeps } from './contract'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { checkOptions } from '../service/option-checks'
import { auditFields, auditPage, auditReading, auditRecord, entryProblem, queryProblem } from './audit-entry'
import { refuse } from './built-in-support'
import { integerOptionProblem, tenantProblem } from './rules'
import { storeError } from './store-error'

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['maxRecords', 'maxTenants'])

/** The log of one tenant. */
interface TenantLog {
  /** The records still held, by their place. */
  readonly records: Map<number, AuditRecord>
  /** The place of the newest record ever appended, which is how many were. */
  newest: number
}

/**
 * Builds an audit log in the memory of this process: for specs, and for a service that accepts losing its log at a restart.
 * Past `maxRecords` the oldest records of a tenant are forgotten while its ids keep growing, and an append for a tenant
 * that has no log while `maxTenants` tenants have one rejects with `store-full`. It holds no timer and nothing to close.
 *
 * @param options - The bounds of the log; each one left out takes its default.
 * @param deps - The clock, which is `Date.now` when left out.
 * @returns The log, frozen.
 * @throws {TypeError} `Invalid memoryAuditLog options:` and one line per option outside its range and per member that is no option.
 *
 * @example Appending a record and reading the newest page
 * ```typescript
 * import { memoryAuditLog } from '@hyperfrontend/server/store'
 *
 * const audit = memoryAuditLog()
 * await audit.append('acme', { action: 'release.put', actor: null, target: 'clock-shell@1.4.0' })
 * const page = await audit.read('acme', { limit: 20 })
 * // page.data[0].id === '1', and page.before is the cursor a poll for newer records continues from
 * ```
 */
export function memoryAuditLog(options: AuditMemoryOptions = {}, deps: StoreDeps = {}): AuditLog {
  checkOptions('memoryAuditLog', options, OPTIONS, (given) => [
    integerOptionProblem('maxRecords', given['maxRecords'], 1, 1000000),
    integerOptionProblem('maxTenants', given['maxTenants'], 1, 1000000),
  ])
  const { maxRecords = 10000, maxTenants = 1000 } = options
  const now = deps.now ?? dateNow
  const tenants = createMap<string, TenantLog>()
  const logOf = (tenant: string): TenantLog => {
    const known = tenants.get(tenant)
    if (known !== undefined) {
      return known
    }
    if (tenants.size >= maxTenants) {
      throw storeError('store-full')
    }
    const log: TenantLog = { records: createMap<number, AuditRecord>(), newest: 0 }
    tenants.set(tenant, log)
    return log
  }
  return freeze({
    append: async (tenant: string, entry: AuditEntry) => {
      refuse(tenantProblem(tenant), entryProblem(entry))
      const log = logOf(tenant)
      log.newest += 1
      const record = auditRecord(log.newest, tenant, now(), auditFields(entry))
      log.records.set(log.newest, record)
      // why: the ids of a log never restart, so the oldest record is forgotten by its place and the count goes on
      log.records.delete(log.newest - maxRecords)
      return record
    },
    read: async (tenant: string, query?: AuditQuery) => {
      refuse(tenantProblem(tenant), queryProblem(query))
      const log = tenants.get(tenant) ?? { records: createMap<number, AuditRecord>(), newest: 0 }
      return auditPage(auditReading(query), log.newest - log.records.size + 1, log.newest, (place) => log.records.get(place) as AuditRecord)
    },
  })
}
