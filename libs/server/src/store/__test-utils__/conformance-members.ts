import type {
  AuditEntry,
  AuditLog,
  AuditQuery,
  BlobListQuery,
  BlobStore,
  EnqueueOptions,
  JobQueue,
  KeyValueStore,
  KeyValueWriteOptions,
  LeaseOptions,
  MetadataListQuery,
  MetadataStore,
} from '../contract'
import type { ConformanceApi, Harness } from './conformance-api'
import { withStore } from './conformance-api'
import { bytesOf, codeOf, SAMPLE_ACTOR } from './harness'

const INVALID = 'store-argument-invalid'

// note: A member no options object has, beside nothing, beside a member that is right, and set to nothing.
const BAD_WRITE_OPTIONS: readonly (readonly [string, unknown])[] = [
  ['ttl', { ttl: 1000 }],
  ['ttlMS beside a ttlMs', { ttlMs: 1000, ttlMS: 1000 }],
  ['expiresAt set to undefined', { expiresAt: undefined }],
]

const BAD_LIST_QUERIES: readonly (readonly [string, unknown])[] = [
  ['perfix', { perfix: 'a' }],
  ['before beside a limit', { limit: 10, before: 'a' }],
  ['cursor set to undefined', { cursor: undefined }],
]

const BAD_AUDIT_QUERIES: readonly (readonly [string, unknown])[] = [
  ['actions', { actions: 'push' }],
  ['since beside a limit', { limit: 10, since: 0 }],
  ['cursor set to undefined', { cursor: undefined }],
  [
    'an actor with a tenant beside its issuer and subject',
    { actor: { issuer: SAMPLE_ACTOR.issuer, subject: SAMPLE_ACTOR.subject, tenant: 'acme' } },
  ],
]

const BAD_AUDIT_ENTRIES: readonly (readonly [string, unknown])[] = [
  ['details', { action: 'push', actor: null, details: { count: 1 } }],
  ['subject beside its actor', { action: 'push', actor: SAMPLE_ACTOR, subject: 'u-1' }],
  ['tenant set to undefined', { action: 'push', actor: null, tenant: undefined }],
]

const BAD_ENQUEUE_OPTIONS: readonly (readonly [string, unknown])[] = [
  ['delayMS', { delayMS: 1000 }],
  ['delay beside a delayMs', { delayMs: 1000, delay: 1000 }],
  ['runAt set to undefined', { runAt: undefined }],
  ['a retry policy with baseMS', { retry: { attempts: 3, baseMS: 1000 } }],
]

const BAD_LEASE_OPTIONS: readonly (readonly [string, unknown])[] = [
  ['max', { leaseMs: 1000, max: 10 }],
  ['leaseMS beside a leaseMs', { leaseMs: 1000, leaseMS: 1000 }],
  ['queue set to undefined', { leaseMs: 1000, queue: undefined }],
]

/**
 * Registers the cases that hold a key-value store to the members a write's options may have, inside the group `keyValueConformance` opens.
 * A lifetime under a mistyped name would otherwise write an entry that never expires.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 *
 * @example Registering them inside a run's group
 * ```typescript
 * api.describe(`KeyValueStore (${harness.label})`, () => {
 *   keyValueMemberCases(api, harness)
 * })
 * ```
 */
export function keyValueMemberCases(api: ConformanceApi, harness: Harness<KeyValueStore>): void {
  for (const [name, options] of BAD_WRITE_OPTIONS) {
    api.it(`KV-55 write options with ${name} are store-argument-invalid, and nothing is written`, () =>
      withStore(harness, async ({ store }) => {
        api
          .expect([
            await codeOf(store.set('acme', 'key', bytesOf('value'), options as KeyValueWriteOptions)),
            await codeOf(store.compareAndSet('acme', 'key', null, bytesOf('value'), options as KeyValueWriteOptions)),
            await store.get('acme', 'key'),
          ])
          .toEqual([INVALID, INVALID, null])
      })
    )
  }
}

/**
 * Registers the cases that hold an audit log to the members an entry and a query may have, inside the group `auditConformance` opens.
 * An actor is no part of them: it may hold more than its six values, and a record keeps the six.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 *
 * @example Registering them inside a run's group
 * ```typescript
 * api.describe(`AuditLog (${harness.label})`, () => {
 *   auditMemberCases(api, harness)
 * })
 * ```
 */
export function auditMemberCases(api: ConformanceApi, harness: Harness<AuditLog>): void {
  for (const [name, entry] of BAD_AUDIT_ENTRIES) {
    api.it(`A-38 an entry with ${name} is store-argument-invalid, and nothing is appended`, () =>
      withStore(harness, async ({ store }) => {
        api.expect([await codeOf(store.append('acme', entry as AuditEntry)), (await store.read('acme')).data.length]).toEqual([INVALID, 0])
      })
    )
  }
  for (const [name, query] of BAD_AUDIT_QUERIES) {
    api.it(`A-39 a query with ${name} is store-argument-invalid`, () =>
      withStore(harness, async ({ store }) => {
        api.expect(await codeOf(store.read('acme', query as AuditQuery))).toEqual(INVALID)
      })
    )
  }
}

/**
 * Registers the cases that hold a blob store to the members a listing's query may have, inside the group `blobConformance` opens.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 *
 * @example Registering them inside a run's group
 * ```typescript
 * api.describe(`BlobStore (${harness.label})`, () => {
 *   blobMemberCases(api, harness)
 * })
 * ```
 */
export function blobMemberCases(api: ConformanceApi, harness: Harness<BlobStore>): void {
  for (const [name, query] of BAD_LIST_QUERIES) {
    api.it(`B-26 a query with ${name} is store-argument-invalid`, () =>
      withStore(harness, async ({ store }) => {
        api.expect(await codeOf(store.list('acme', query as BlobListQuery))).toEqual(INVALID)
      })
    )
  }
}

/**
 * Registers the cases that hold a metadata store to the members a listing's query may have, inside the group `metadataConformance` opens.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 *
 * @example Registering them inside a run's group
 * ```typescript
 * api.describe(`MetadataStore (${harness.label})`, () => {
 *   metadataMemberCases(api, harness)
 * })
 * ```
 */
export function metadataMemberCases(api: ConformanceApi, harness: Harness<MetadataStore>): void {
  for (const [name, query] of BAD_LIST_QUERIES) {
    api.it(`M-27 a query with ${name} is store-argument-invalid`, () =>
      withStore(harness, async ({ store }) => {
        api.expect(await codeOf(store.list('acme', 'releases', query as MetadataListQuery))).toEqual(INVALID)
      })
    )
  }
}

/**
 * Registers the cases that hold a job queue to the members the options of an `enqueue` and of a `lease` may have, inside the group `jobsConformance` opens.
 * A delay under a mistyped name would otherwise enqueue a job that is due at once.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 *
 * @example Registering them inside a run's group
 * ```typescript
 * api.describe(`JobQueue (${harness.label})`, () => {
 *   jobsMemberCases(api, harness)
 * })
 * ```
 */
export function jobsMemberCases(api: ConformanceApi, harness: Harness<JobQueue>): void {
  for (const [name, options] of BAD_ENQUEUE_OPTIONS) {
    api.it(`J-38 an enqueue with ${name} is store-argument-invalid, and nothing is enqueued`, () =>
      withStore(harness, async ({ store }) => {
        api
          .expect([
            await codeOf(store.enqueue('acme', 'webhooks', {}, options as EnqueueOptions)),
            (await store.lease('webhooks', { leaseMs: 1000 * harness.unitMs })).length,
          ])
          .toEqual([INVALID, 0])
      })
    )
  }
  for (const [name, options] of BAD_LEASE_OPTIONS) {
    api.it(`J-39 a lease with ${name} is store-argument-invalid, and the job stays due`, () =>
      withStore(harness, async ({ store }) => {
        await store.enqueue('acme', 'webhooks', {})
        api
          .expect([
            await codeOf(store.lease('webhooks', options as LeaseOptions)),
            (await store.lease('webhooks', { leaseMs: 1000 * harness.unitMs })).length,
          ])
          .toEqual([INVALID, 1])
      })
    )
  }
}
