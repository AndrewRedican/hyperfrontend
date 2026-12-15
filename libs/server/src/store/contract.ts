import type { Readable, Writable } from 'node:stream'
import type { RetryPolicy } from '../service/retry'
import type { JsonValue } from '../service/run-contract'

/** The injectable boundary of a built-in that reads a clock. */
export interface StoreDeps {
  /** Wall time in milliseconds: the store's clock. Defaults to `Date.now`. */
  readonly now?: () => number
}

/** One entry as it is read. Frozen; `value` is a copy the caller owns. */
export interface KeyValueEntry {
  /** The tenant the entry belongs to. */
  readonly tenant: string
  /** The key the entry is held under. */
  readonly key: string
  /** The bytes as they were written. */
  readonly value: Uint8Array
  /** When the write that produced this value happened, on the store's clock. */
  readonly createdAt: number
  /** When the entry stops being read, or `null` for an entry that does not expire. */
  readonly expiresAt: number | null
}

/** What a write of an entry may say beside its value. A member that is not `ttlMs` rejects the write with `store-argument-invalid`. */
export interface KeyValueWriteOptions {
  /** How long the entry lives from this write. No expiry when omitted. */
  readonly ttlMs?: number
}

/**
 * Bytes under a key, per tenant, with an optional lifetime and an indivisible compare-and-set.
 * An argument outside its rule rejects with `store-argument-invalid`, and so does an options object with a member the operation does not know.
 */
export interface KeyValueStore {
  /** The entry under the key, or `null` when there is none or it has expired. */
  get(tenant: string, key: string): Promise<KeyValueEntry | null>
  /** Writes the entry whole: its value, its created time and its expiry replace whatever was there. */
  set(tenant: string, key: string, value: Uint8Array, options?: KeyValueWriteOptions): Promise<void>
  /** Removes the entry. `true` when an entry that had not expired was removed. */
  delete(tenant: string, key: string): Promise<boolean>
  /**
   * Writes `next` only if the entry is `expected` now, as one indivisible step, and answers whether it did.
   * `expected: null` means no entry, or an expired one; `next: null` means remove it. Bytes compare one for one.
   */
  compareAndSet(
    tenant: string,
    key: string,
    expected: Uint8Array | null,
    next: Uint8Array | null,
    options?: KeyValueWriteOptions
  ): Promise<boolean>
  /** Reads the entry and removes it as one indivisible step: of two callers, one gets it. `null` when there is none or it has expired. */
  take(tenant: string, key: string): Promise<KeyValueEntry | null>
}

/** The bounds of the key-value store in memory. */
export interface KeyValueMemoryOptions {
  /** The most bytes a value may hold: an integer from 1 to 16777216; 262144 when omitted. */
  readonly maxValueBytes?: number
  /** The most entries held, over all tenants: an integer from 1 to 10000000; 100000 when omitted. */
  readonly maxEntries?: number
  /** The least time between two purges of expired entries, which run on a write: an integer from 1000 to 86400000; 60000 when omitted. */
  readonly sweepEveryMs?: number
}

/** A key-value store bound to one tenant, holding short text. Structurally what the identity entry takes as its store. */
export interface TextStore {
  /** The text under the key, or `null` when there is none or it has expired. */
  get(key: string): Promise<string | null>
  /** Writes the text whole, with the lifetime given or none. */
  set(key: string, value: string, options?: KeyValueWriteOptions): Promise<void>
  /** Writes `next` only if the text is `expected` now, as one indivisible step, and answers whether it did. `null` stands for no entry on either side. */
  compareAndSet(key: string, expected: string | null, next: string | null, options?: KeyValueWriteOptions): Promise<boolean>
}

/** Who did it. Structurally what identity's `actor(principal)` returns; the log keeps six values of it and nothing else. */
export interface AuditActor {
  /** Who vouched for the subject. */
  readonly issuer: string
  /** The identity as its issuer names it. */
  readonly subject: string
  /** The tenant the actor acted in, which need not be the tenant whose log the record joins. */
  readonly tenant: string
  /** The credential the actor presented. */
  readonly credential: AuditCredential
}

/** The credential of an actor as a service hands it in. */
export interface AuditCredential {
  /** What kind of credential it was: a session, a token, a workload identity. */
  readonly kind: string
  /** Which credential it was, by an id that is no secret. */
  readonly id: string
  /** The id of the gateway key that forwarded the credential. `null` when omitted; a record always carries it. */
  readonly via?: string | null
}

/** A few named facts of a record: short strings, finite numbers and booleans. */
export type AuditDetail = Readonly<Record<string, string | number | boolean>>

/** What a service appends. A member that is none of the four rejects the append with `store-argument-invalid`; an actor may hold more than its six values, which is all a record keeps of it. */
export interface AuditEntry {
  /** What happened, in the service's own vocabulary: `release.put`, `push`, `token.created`. */
  readonly action: string
  /** Who did it, or `null`, written out, for something nobody identified did. */
  readonly actor: AuditActor | null
  /** What it was done to: a name, an id, the prefix of a digest. Never a secret. `null` when omitted. */
  readonly target?: string | null
  /** A few named facts. Empty when omitted. */
  readonly detail?: AuditDetail
}

/** The actor of a record: the six values, `via` always present. Frozen. */
export interface AuditRecordActor {
  /** Who vouched for the subject. */
  readonly issuer: string
  /** The identity as its issuer names it. */
  readonly subject: string
  /** The tenant the actor acted in. */
  readonly tenant: string
  /** The credential the actor presented. */
  readonly credential: AuditRecordCredential
}

/** The credential of a record's actor. Frozen. */
export interface AuditRecordCredential {
  /** What kind of credential it was. */
  readonly kind: string
  /** Which credential it was. */
  readonly id: string
  /** The id of the gateway key that forwarded the credential, or `null` when none did. */
  readonly via: string | null
}

/** One record as it is read. Frozen. */
export interface AuditRecord {
  /** The record's place in its tenant's log, counted from 1 with no gap, and a cursor that names that place. */
  readonly id: string
  /** The tenant whose log holds the record. */
  readonly tenant: string
  /** When the record was appended, on the store's clock. It plays no part in the order of the log. */
  readonly createdAt: number
  /** What happened. */
  readonly action: string
  /** Who did it, or `null` for something nobody identified did. */
  readonly actor: AuditRecordActor | null
  /** What it was done to, or `null`. */
  readonly target: string | null
  /** The named facts of the record; empty when none were given. */
  readonly detail: AuditDetail
}

/** The pair a read matches an actor by, since a subject alone is no identity. A member beside the two rejects the read with `store-argument-invalid`, so a whole actor is no filter. */
export interface AuditActorFilter {
  /** The issuer the actor must have. */
  readonly issuer: string
  /** The subject the actor must have. */
  readonly subject: string
}

/** Which records a read returns. Filters are exact matches and combine with "and". A member that is none of these rejects the read with `store-argument-invalid`. */
export interface AuditQuery {
  /** The most records to return: an integer from 1 to 200; 50 when omitted. */
  readonly limit?: number
  /** Continue down the log: the records older than this cursor. Not with `before`. */
  readonly after?: string
  /** Continue up the log: the records newer than this cursor, those nearest to it. Not with `after`. */
  readonly before?: string
  /**
   * Only records created at or after this time. No built-in has an index on time: a read by `from` and `to` alone, without `action`, `target` or `actor` beside them,
   * scans every record newer than the window. A service does not hand the two to a tenant's user by themselves.
   */
  readonly from?: number
  /** Only records created before this time. As `from`, it has no index: it narrows a read by `action`, `target` or `actor` and scans without one. */
  readonly to?: number
  /** Only records of this action. */
  readonly action?: string
  /** Only records with this target. */
  readonly target?: string
  /** Only records of this actor. */
  readonly actor?: AuditActorFilter
}

/** One page of a tenant's log, with a cursor for each direction. */
export interface AuditPage {
  /** Newest first. */
  readonly data: readonly AuditRecord[]
  /** Present when a record older than the last one of `data` matches the query. */
  readonly after?: string
  /** Present whenever `data` holds a record: the newest one's place. */
  readonly before?: string
}

/**
 * An append-only log per tenant, read newest first.
 * An argument outside its rule rejects with `store-argument-invalid`, and so does an entry or a query with a member the log does not know.
 */
export interface AuditLog {
  /** Adds one record to the tenant's log and resolves with it as stored. */
  append(tenant: string, entry: AuditEntry): Promise<AuditRecord>
  /** One page of the tenant's log. */
  read(tenant: string, query?: AuditQuery): Promise<AuditPage>
}

/** The bounds of the audit log in memory. */
export interface AuditMemoryOptions {
  /** How many records of each tenant are kept; the oldest are forgotten past it. An integer from 1 to 1000000; 10000 when omitted. */
  readonly maxRecords?: number
  /** How many tenants may have a log: an integer from 1 to 1000000; 1000 when omitted. */
  readonly maxTenants?: number
}

/** Where the audit log on files lives and how hard it writes. */
export interface AuditFileOptions {
  /** An absolute path on a local volume, never a network share. The directory is created on the first append. */
  readonly root: string
  /** Flush each append to the volume before it resolves: the file is flushed and its directory is not. `false` when omitted, which can lose the last appends to a power loss and never to a crash of the process. */
  readonly sync?: boolean
}

/** The file access of the file log, injectable so that a spec can fail any step and stand in for a second writer. */
export interface AuditFiles {
  /** Makes sure the directory is there. */
  makeDirectory(path: string): void
  /** The size of the file in bytes, or `null` when there is none. */
  size(path: string): number | null
  /** The bytes from `start` up to `end`. */
  read(path: string, start: number, end: number): Uint8Array
  /** Adds the bytes at the end of the file in one write, creating the file when it is not there, and flushes it when asked. */
  append(path: string, bytes: Uint8Array, flush: boolean): void
}

/** The injectable boundary of the audit log on files. */
export interface AuditFileDeps extends StoreDeps {
  /** Each function left out is the default one, on the synchronous functions of `node:fs`. */
  readonly files?: Partial<AuditFiles>
}

/** What a store says about a blob without opening it. */
export interface BlobInfo {
  /** The tenant the blob belongs to. */
  readonly tenant: string
  /** The SHA-256 of the bytes in lower-case hexadecimal, which is the blob's name. */
  readonly digest: string
  /** The size in bytes. */
  readonly size: number
  /** When the blob was first stored, on the store's clock. */
  readonly createdAt: number
}

/** A blob that is there. Nothing is opened until `stream` or `bytes` is called. */
export interface StoredBlob extends BlobInfo {
  /** A new stream of the bytes. Whoever calls it reads it to its end or destroys it. */
  stream(): Readable
  /** The whole blob in memory. Rejects with `store-value-too-large` when the blob is larger than the limit, without reading it. */
  bytes(limitBytes: number): Promise<Uint8Array>
}

/** Which blobs a listing returns. A member that is none of the three rejects the listing with `store-argument-invalid`. */
export interface BlobListQuery {
  /** Only digests that start with this text. */
  readonly prefix?: string
  /** Continue after this digest, which a page before gave. */
  readonly after?: string
  /** The most blobs to return: an integer from 1 to 200; 50 when omitted. */
  readonly limit?: number
}

/** One page of a listing of blobs. */
export interface BlobPage {
  /** In ascending order of digest. */
  readonly data: readonly BlobInfo[]
  /** Present when a further blob matches. */
  readonly after?: string
}

/**
 * Immutable bytes under their own SHA-256, per tenant.
 * An argument outside its rule rejects with `store-argument-invalid`, and so does a query with a member the listing does not know.
 */
export interface BlobStore {
  /**
   * Stores the bytes under their digest, verified as they are written, even when the blob is already there. Always reads the body to its end or destroys it.
   * A blob that is already there is left as it is, and its info is the answer.
   */
  put(tenant: string, digest: string, body: Uint8Array | Readable): Promise<BlobInfo>
  /** The blob, or `null` when the tenant holds none under the digest. */
  get(tenant: string, digest: string): Promise<StoredBlob | null>
  /** Whether the tenant holds a blob under the digest. */
  exists(tenant: string, digest: string): Promise<boolean>
  /** One page of the tenant's blobs, in ascending order of digest. */
  list(tenant: string, query?: BlobListQuery): Promise<BlobPage>
}

/** The bounds of the blob store in memory. */
export interface BlobMemoryOptions {
  /** The largest blob accepted: an integer from 1; 67108864 (64 MiB) when omitted. */
  readonly maxBytes?: number
  /** The most bytes held in all, over all tenants: an integer from 1; 268435456 (256 MiB) when omitted. */
  readonly maxTotalBytes?: number
}

/** Where the blob store on files lives and what it accepts. */
export interface BlobDirectoryOptions {
  /** An absolute path. The directory is created on the first `put`. */
  readonly root: string
  /** The largest blob accepted: an integer from 1; 1073741824 (1 GiB) when omitted. */
  readonly maxBytes?: number
}

/** The file access of the directory store, injectable so that a spec can fail any step. */
export interface BlobFiles {
  /** Makes sure the directory is there. */
  makeDirectory(path: string): void
  /** The size and the modification time of a regular file, or `null` when there is none. */
  stat(path: string): BlobFileStat | null
  /** The names in a directory, or an empty list when there is none. */
  list(path: string): readonly string[]
  /** Opens a new file for the bytes of a blob being written. */
  writeStream(path: string): Writable
  /** Opens a stored file for reading. */
  readStream(path: string): Readable
  /** Flushes a written file to the volume. */
  sync(path: string): void
  /** Sets the modification time of a file, in milliseconds since the epoch. */
  setModified(path: string, milliseconds: number): void
  /** Puts `from` at `to` only if nothing is there, and answers whether it did. `from` is left where it was when it answers `false`. */
  place(from: string, to: string): boolean
  /** Removes the file at the path. */
  remove(path: string): void
}

/** What the directory store reads of a file. */
export interface BlobFileStat {
  /** The size in bytes. */
  readonly size: number
  /** In milliseconds, as the file system gives it: it may be a fraction. */
  readonly modifiedMs: number
}

/** The injectable boundary of the blob store on files. */
export interface BlobDirectoryDeps extends StoreDeps {
  /** Each function left out is the default one, on the synchronous functions of `node:fs` and its two stream constructors. */
  readonly files?: Partial<BlobFiles>
}

/** One document as it is read. Frozen; `value` is a fresh copy at every read. */
export interface MetadataDocument<Value extends JsonValue = JsonValue> {
  /** The tenant the document belongs to. */
  readonly tenant: string
  /** The collection the document is in. */
  readonly collection: string
  /** The document's id within its collection. */
  readonly id: string
  /** Grows with every write of the document and never repeats within the tenant. Not consecutive. */
  readonly version: number
  /** When the document was created, on the store's clock; kept by every replacement. */
  readonly createdAt: number
  /** When the document was last written, on the store's clock. */
  readonly updatedAt: number
  /** The document as its JSON text gives it. */
  readonly value: Value
}

/** Which documents a listing returns. A member that is none of the three rejects the listing with `store-argument-invalid`. */
export interface MetadataListQuery {
  /** Only ids that start with this text. */
  readonly prefix?: string
  /** Continue after this id, which a page before gave. */
  readonly after?: string
  /** The most documents to return: an integer from 1 to 200; 50 when omitted. */
  readonly limit?: number
}

/** One page of a listing of documents. */
export interface MetadataPage<Value extends JsonValue = JsonValue> {
  /** In ascending order of id, compared by code unit. */
  readonly data: readonly MetadataDocument<Value>[]
  /** Present when a further document matches. */
  readonly after?: string
}

/**
 * JSON documents under an id, per tenant and collection, written only against the version that was read.
 * An argument outside its rule rejects with `store-argument-invalid`, and so does a query with a member the listing does not know.
 */
export interface MetadataStore {
  /** The document, or `null` when there is none under the id. */
  get(tenant: string, collection: string, id: string): Promise<MetadataDocument | null>
  /**
   * Writes the document only if its version is `expectedVersion` now: `null` creates and refuses a document that exists,
   * a number replaces and refuses any other version, an absent document included.
   * Resolves with the document as stored, or `null` when the expectation did not hold and nothing was written.
   * What is stored is the value's JSON text: a member that is `undefined` is gone and `NaN` is `null` when it is read back.
   */
  put(tenant: string, collection: string, id: string, value: JsonValue, expectedVersion: number | null): Promise<MetadataDocument | null>
  /** Removes the document only if its version is `expectedVersion`. `true` when it was removed. */
  delete(tenant: string, collection: string, id: string, expectedVersion: number): Promise<boolean>
  /** One page of a collection's documents, in ascending order of id. */
  list(tenant: string, collection: string, query?: MetadataListQuery): Promise<MetadataPage>
}

/** One collection of a store, with its documents narrowed by a guard the service writes. */
export interface Collection<Value extends JsonValue> {
  /** The document, or `null` when there is none; a stored document the guard refuses rejects with `store-value-invalid`. */
  get(tenant: string, id: string): Promise<MetadataDocument<Value> | null>
  /** Writes the document against the version expected, as the store's `put` does; a value the guard refuses is never written. */
  put(tenant: string, id: string, value: Value, expectedVersion: number | null): Promise<MetadataDocument<Value> | null>
  /** Removes the document only if its version is `expectedVersion`. `true` when it was removed. */
  delete(tenant: string, id: string, expectedVersion: number): Promise<boolean>
  /** One page of the collection; a stored document the guard refuses rejects the read with `store-value-invalid`. */
  list(tenant: string, query?: MetadataListQuery): Promise<MetadataPage<Value>>
}

/** The bounds of the metadata store in memory. */
export interface MetadataMemoryOptions {
  /** The most bytes of a document's JSON text in UTF-8: an integer from 1 to 16777216; 262144 when omitted. */
  readonly maxDocumentBytes?: number
  /** The most documents held, over all tenants and collections: an integer from 1 to 10000000; 100000 when omitted. */
  readonly maxDocuments?: number
}

/** What an `enqueue` may say beside the payload. A member that is neither of the two rejects the `enqueue` with `store-argument-invalid`, as does a member of `retry` that is no field of a policy. */
export interface EnqueueOptions {
  /** How long before the job is first due. 0 when omitted. */
  readonly delayMs?: number
  /** How this job is tried again. The queue's own policy when omitted. */
  readonly retry?: RetryPolicy
}

/** A job as `enqueue` resolves it. */
export interface EnqueuedJob {
  /** The tenant the job was enqueued for. */
  readonly tenant: string
  /** The queue the job waits in. */
  readonly queue: string
  /** Unique within the tenant: the decimal text of the tenant's own sequence. */
  readonly id: string
  /** When the job was enqueued, on the store's clock. */
  readonly createdAt: number
  /** When the job is first due. */
  readonly runAt: number
}

/** How a worker takes jobs. A member that is neither of the two rejects the `lease` with `store-argument-invalid`. */
export interface LeaseOptions {
  /** How long the worker has before the job is handed to another. */
  readonly leaseMs: number
  /** The most jobs to take: an integer from 1 to 100; 1 when omitted. */
  readonly limit?: number
}

/** One hand-out of a job to a worker. Frozen; `payload` is a fresh copy. */
export interface LeasedJob {
  /** The tenant the job was enqueued for. */
  readonly tenant: string
  /** The queue the job was taken from. */
  readonly queue: string
  /** The job's id within its tenant. */
  readonly id: string
  /** The payload as its JSON text gives it. */
  readonly payload: JsonValue
  /** When the job was enqueued, on the store's clock. */
  readonly createdAt: number
  /** How many of the job's attempts are spent, this one included, from 1. A budget, not an identity. */
  readonly attempt: number
  /** How many attempts the job has in all; `attempt === maxAttempts` is the last. */
  readonly maxAttempts: number
  /** Which hand-out of the job this is. It grows at every lease and never goes down, and it is what `complete` and `retry` are fenced by. */
  readonly delivery: number
  /** When the lease runs out, on the store's clock. */
  readonly leaseUntil: number
}

/** What `retry` did with a job: it waits for its backoff, it spent its last attempt, or this delivery no longer held it. */
export type RetryOutcome = 'retrying' | 'dead' | 'lost'

/**
 * Jobs delivered at least once, leased to one worker at a time and tried again by a policy fixed when they were enqueued.
 * An argument outside its rule rejects with `store-argument-invalid`, and so does an options object with a member the operation does not know.
 */
export interface JobQueue {
  /** Adds a job for a tenant. What is stored of the payload is its JSON text: a member that is `undefined` is gone and `NaN` is `null` when it is read back. */
  enqueue(tenant: string, queue: string, payload: JsonValue, options?: EnqueueOptions): Promise<EnqueuedJob>
  /**
   * Takes the jobs that are due, the longest due first, whatever their tenant, and leases each. The service's own worker calls it.
   * A job is counted when it is leased, not when it fails, so one that kills its worker still spends an attempt, and jobs leased in one call share their worker's fate:
   * a worker whose handler can die leases one job at a time. A worker told to stop leaves its jobs to their leases instead of retrying them.
   */
  lease(queue: string, options: LeaseOptions): Promise<readonly LeasedJob[]>
  /** Ends a job this delivery still holds. `false` when it no longer does: the job was handed on, died, or was completed before. */
  complete(job: LeasedJob): Promise<boolean>
  /**
   * Gives a job this delivery still holds back to be tried after its backoff, or ends it as dead when this was its last attempt.
   * The backoff is computed from the attempt count the queue holds for the job, never from the `attempt` of the value passed.
   */
  retry(job: LeasedJob): Promise<RetryOutcome>
}

/** The bounds every job queue takes. */
export interface JobQueueOptions {
  /** The most bytes of a payload's JSON text in UTF-8: an integer from 1 to 1048576; 65536 when omitted. */
  readonly maxPayloadBytes?: number
  /** The policy of a job enqueued without one. `{ attempts: 5 }` when omitted. */
  readonly retry?: RetryPolicy
}

/** The bounds of the job queue in memory. */
export interface JobQueueMemoryOptions extends JobQueueOptions {
  /** The most jobs held, over all tenants and queues: an integer from 1 to 10000000; 100000 when omitted. */
  readonly maxJobs?: number
}

/** The injectable boundary of a job queue. */
export interface JobQueueDeps extends StoreDeps {
  /** A number from 0 up to 1, for the jitter of a backoff. Defaults to `Math.random`. */
  readonly random?: () => number
}
