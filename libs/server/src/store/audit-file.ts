import type { AuditFileIndex } from './audit-file-index'
import type { AuditEntry, AuditFileDeps, AuditFileOptions, AuditFiles, AuditLog, AuditQuery } from './contract'
import { randomBytes } from 'node:crypto'
import { closeSync, fsyncSync, mkdirSync, openSync, readSync, statSync, writeSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { checkOptions } from '../service/option-checks'
import { auditFields, auditReading, auditRecord, entryProblem, queryProblem } from './audit-entry'
import { auditFileIndex } from './audit-file-index'
import { guarded, refuse, withDefaults } from './built-in-support'
import { sha256Hex, tenantProblem } from './rules'
import { storeError } from './store-error'

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['root', 'sync'])

/** Writes bytes through an open file descriptor and answers how many of them the system took. */
export type DescriptorWrite = (descriptor: number, bytes: Uint8Array) => number

// note: How many times one append writes its line before it gives the log up as held by other writers.
const MOST_WRITES = 64

// note: How many tenants' indexes a log keeps; one more drops the index of the tenant used longest ago, whose file is read whole again at its next use.
const MOST_INDEXES = 1024

/**
 * Builds the file access the file log uses when a caller replaces none of it: the synchronous functions of `node:fs`,
 * each opening the file for one operation and closing it.
 *
 * @param write - The write of an append, replaceable so that a spec can cut one short.
 * @returns The four functions. `append` opens the file for appending, creating it when it is not there, and throws when the system took fewer bytes than the line has: a cut line is never completed by a second write.
 *
 * @example Appending one line and reading it back
 * ```typescript
 * const files = defaultAuditFiles()
 * files.append('/var/lib/app/audit/log.jsonl', Buffer.from('\n{"seq":1}\n'), false)
 * files.size('/var/lib/app/audit/log.jsonl') // 11
 * ```
 */
export function defaultAuditFiles(write: DescriptorWrite = writeSync): AuditFiles {
  return freeze({
    makeDirectory: (path: string) => {
      mkdirSync(path, { recursive: true })
    },
    size: (path: string) => {
      try {
        return statSync(path).size
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return null
        }
        throw error
      }
    },
    read: (path: string, start: number, end: number) => {
      const bytes = Buffer.alloc(end - start)
      const descriptor = openSync(path, 'r')
      try {
        return bytes.subarray(0, readSync(descriptor, bytes, 0, bytes.length, start))
      } finally {
        closeSync(descriptor)
      }
    },
    append: (path: string, bytes: Uint8Array, flush: boolean) => {
      const descriptor = openSync(path, 'a')
      try {
        if (write(descriptor, bytes) !== bytes.byteLength) {
          throw createError('The append was cut short.')
        }
        if (flush) {
          fsyncSync(descriptor)
        }
      } finally {
        closeSync(descriptor)
      }
    },
  })
}

/**
 * Builds an audit log as one JSON lines file per tenant under a directory. It runs on every Node.js the package supports, and two processes may share the directory.
 * It is for a local volume and never a network share: it rests on a single append landing whole at the end of the file,
 * and on a volume that emulates appending a record can be lost after its writer resolved, with nothing to detect it.
 *
 * An append takes no lock. It writes its line under the id it expects, reads the file back, and writes again under the next id when another writer's line took that one;
 * after 64 writes it rejects with `store-busy`. An append that rejects after its line landed, as it does when the read back fails, has written its record:
 * a caller that tries again writes the record twice. A full volume rejects with `store-full`, a file with a gap or cut shorter than it was with `store-corrupt`,
 * and any other failure of the file system with `store-failed`.
 *
 * It holds no handle between two operations, no timer and no lock, so there is nothing to close. It keeps where each record begins for the 1024 tenants used most recently:
 * at a tenant's first use, and at its next use after 1024 others, it reads that tenant's whole file once. A read with a filter parses every record from its cursor
 * until the page is full, on the event loop. A log expected to pass a few hundred thousand records per tenant, or to be searched by its users, belongs in a database.
 * Its files are created with the process's own mode mask.
 *
 * @param options - The directory, and whether each append is flushed to the volume before it resolves.
 * @param deps - The clock and the file access; each function left out is the default one.
 * @returns The log, frozen.
 * @throws {TypeError} `Invalid fileAuditLog options:` and one line per problem: a root that is no absolute path, a `sync` that is no boolean, a member that is no option.
 *
 * @example A durable audit log on plain files
 * ```typescript
 * import { fileAuditLog } from '@hyperfrontend/server/store'
 *
 * const audit = fileAuditLog({ root: '/var/lib/app/audit', sync: true })
 * const record = await audit.append('acme', { action: 'token.created', actor: null, target: 'ci-deploy' })
 * const older = await audit.read('acme', { after: record.id, limit: 50 })
 * ```
 */
export function fileAuditLog(options: AuditFileOptions, deps: AuditFileDeps = {}): AuditLog {
  checkOptions('fileAuditLog', options, OPTIONS, (given) => [
    typeof given['root'] === 'string' && isAbsolute(given['root']) ? null : '"root" must be an absolute path.',
    given['sync'] === undefined || typeof given['sync'] === 'boolean' ? null : '"sync" must be a boolean.',
  ])
  const { root, sync = false } = options
  const now = deps.now ?? dateNow
  const files = withDefaults(defaultAuditFiles(), deps.files)
  const indexes = createMap<string, AuditFileIndex>()
  let made = false
  // why: the name is the hash of the tenant, so no character of a tenant reaches a path and two tenants that differ only in case have two files
  const pathOf = (tenant: string): string => join(root, `t-${sha256Hex(tenant)}.jsonl`)
  const indexOf = (tenant: string): AuditFileIndex => {
    const index = indexes.get(tenant) ?? auditFileIndex(files, pathOf(tenant), tenant)
    // why: a map lists its keys in the order they were set, so a tenant taken out and set again is the one used last and the first key is the one used longest ago
    indexes.delete(tenant)
    indexes.set(tenant, index)
    if (indexes.size > MOST_INDEXES) {
      indexes.delete(indexes.keys().next().value as string)
    }
    return index
  }
  return freeze({
    append: async (tenant: string, entry: AuditEntry) => {
      refuse(tenantProblem(tenant), entryProblem(entry))
      const fields = auditFields(entry)
      const nonce = randomBytes(8).toString('hex')
      return guarded(() => {
        if (!made) {
          files.makeDirectory(root)
          made = true
        }
        const index = indexOf(tenant)
        index.catchUp()
        for (let writes = 0; writes < MOST_WRITES; writes += 1) {
          const seq = index.count() + 1
          const createdAt = now()
          // why: the line feed in front keeps this line a line of its own when the file ends in one a killed writer cut short
          files.append(pathOf(tenant), Buffer.from(`\n${stringify({ seq, nonce, tenant, createdAt, ...fields })}\n`, 'utf8'), sync)
          // why: the first line accepted since is the one under this id, and it is this append's only when it carries its nonce
          if (index.catchUp()[0] === nonce) {
            return auditRecord(seq, tenant, createdAt, fields)
          }
        }
        throw storeError('store-busy')
      })
    },
    read: async (tenant: string, query?: AuditQuery) => {
      refuse(tenantProblem(tenant), queryProblem(query))
      return guarded(() => {
        const index = indexOf(tenant)
        index.catchUp()
        return index.page(auditReading(query))
      })
    },
  })
}
