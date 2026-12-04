import type { AuditActor, AuditLog } from '../contract'
import type { BlobHarness, Harness, JobsHarness, KeyValueHarness, MetadataHarness, Opened } from './conformance-api'
import { createHash } from 'node:crypto'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { handClock } from '../../service/__test-utils__/hand-clock'
import { fileAuditLog } from '../audit-file'
import { memoryAuditLog } from '../audit-memory'
import { directoryBlobStore } from '../blob-directory'
import { memoryBlobStore } from '../blob-memory'
import { memoryJobQueue } from '../jobs-memory'
import { memoryKeyValueStore } from '../kv-memory'
import { memoryMetadataStore } from '../metadata-memory'
import { copyBytes } from '../rules'
import { isStoreError } from '../store-error'

/** How a built-in under test is run: to the millisecond on the hand clock, or as an adapter of a store with a clock of its own would be. */
interface Timing {
  /** The word added to a run's label. */
  readonly suffix: string
  /** The smallest step of time a case uses. */
  readonly unitMs: number
  /** Whether the cases that assert an instant are registered. */
  readonly exact: boolean
}

// note: The bounds every harness opens its store with, small enough for a case to pass them with a few bytes.
const BOUND_BYTES = 1024

const EXACT: Timing = freeze({ suffix: '', unitMs: 1, exact: true })

// note: The path an adapter takes, run against a memory built-in so that it is exercised here.
const RELAXED: Timing = freeze({ suffix: ', relaxed', unitMs: 5, exact: false })

/** An actor as the identity entry builds one, with the members a log drops. */
export const SAMPLE_ACTOR: AuditActor = freeze({
  issuer: 'https://id.example',
  subject: 'user-41',
  tenant: 'acme',
  credential: freeze({ kind: 'session', id: 'sid-7' }),
})

/**
 * Encodes text as the bytes a case writes.
 *
 * @param text - The text to encode as UTF-8.
 * @returns The bytes, on a buffer of their own.
 *
 * @example The value of an entry
 * ```typescript
 * await store.set('acme', 'greeting', bytesOf('hello'))
 * ```
 */
export function bytesOf(text: string): Uint8Array {
  return copyBytes(Buffer.from(text, 'utf8'))
}

/**
 * Decodes bytes a case read back, so that an assertion compares text and never one kind of byte array with another.
 *
 * @param bytes - The bytes a store returned.
 * @returns The bytes as UTF-8 text.
 *
 * @example Comparing what was read
 * ```typescript
 * textOf((await store.get('acme', 'greeting')).value) // 'hello'
 * ```
 */
export function textOf(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('utf8')
}

/**
 * Computes the digest a blob is stored under.
 *
 * @param bytes - The bytes of the blob.
 * @returns Their SHA-256 in lower-case hexadecimal.
 *
 * @example Storing bytes under their digest
 * ```typescript
 * await store.put('acme', digestHex(body), body)
 * ```
 */
export function digestHex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * Settles a promise into a value a case can assert: the code of the store's failure it rejected with.
 *
 * @param operation - The call under test.
 * @returns The code of a `StoreError`; `resolved` when the call did not reject; `not a store error` for any other rejection.
 *
 * @example Asserting a refusal as a value
 * ```typescript
 * api.expect(await codeOf(store.get('', 'key'))).toEqual('store-argument-invalid')
 * ```
 */
export async function codeOf(operation: Promise<unknown>): Promise<string> {
  try {
    await operation
  } catch (error) {
    return isStoreError(error) ? error.code : 'not a store error'
  }
  return 'resolved'
}

/**
 * Opens a store on a hand clock of its own.
 *
 * @param build - Builds the store on the clock's reading.
 * @returns The store, with `pass` moving its clock and nothing to close.
 */
function onHandClock<Store>(build: (now: () => number) => Store): Opened<Store> {
  const clock = handClock()
  return { store: build(clock.now), pass: async (ms) => clock.shift(ms), close: async () => undefined }
}

/**
 * Builds the common members of a harness.
 *
 * @param label - The built-in's name in the run.
 * @param timing - How the run treats time.
 * @param build - Builds a fresh store on a clock's reading.
 * @returns The harness of a built-in without bounds to report.
 */
function harnessOf<Store>(label: string, timing: Timing, build: (now: () => number) => Store): Harness<Store> {
  return { label: `${label}${timing.suffix}`, unitMs: timing.unitMs, exact: timing.exact, open: async () => onHandClock(build) }
}

/**
 * Builds the harness of the memory key-value store.
 *
 * @param relaxed - Whether the run takes the path of an adapter with a clock of its own.
 * @returns The harness, whose stores accept values of 1024 bytes.
 *
 * @example Registering both runs from a spec
 * ```typescript
 * keyValueConformance({ describe, it, expect }, memoryKeyValueHarness())
 * keyValueConformance({ describe, it, expect }, memoryKeyValueHarness(true))
 * ```
 */
export function memoryKeyValueHarness(relaxed = false): KeyValueHarness {
  return {
    ...harnessOf('memory', relaxed ? RELAXED : EXACT, (now) => memoryKeyValueStore({ maxValueBytes: BOUND_BYTES }, { now })),
    maxValueBytes: BOUND_BYTES,
  }
}

/**
 * Builds the harness of the memory audit log.
 *
 * @param relaxed - Whether the run takes the path of an adapter with a clock of its own.
 * @returns What `auditConformance` needs to open a fresh log for each case.
 *
 * @example Registering the exact run from a spec
 * ```typescript
 * auditConformance({ describe, it, expect }, memoryAuditHarness())
 * ```
 */
export function memoryAuditHarness(relaxed = false): Harness<AuditLog> {
  return harnessOf('memory', relaxed ? RELAXED : EXACT, (now) => memoryAuditLog({}, { now }))
}

/**
 * Builds the harness of the audit log on files. Every case opens its log on the directory current at that moment, so the spec gives each test a directory of its own.
 *
 * @param root - Answers the directory of the running test.
 * @returns What `auditConformance` needs to open a log on that directory for each case.
 *
 * @example Registering the run on a temporary directory
 * ```typescript
 * const directory = useTempDir()
 * auditConformance({ describe, it, expect }, fileAuditHarness(() => directory.path))
 * ```
 */
export function fileAuditHarness(root: () => string): Harness<AuditLog> {
  return harnessOf('file', EXACT, (now) => fileAuditLog({ root: root() }, { now }))
}

/**
 * Builds the harness of the memory blob store.
 *
 * @param relaxed - Whether the run takes the path of an adapter with a clock of its own.
 * @returns The harness, whose stores accept blobs of 1024 bytes.
 *
 * @example Registering the exact run from a spec
 * ```typescript
 * blobConformance({ describe, it, expect }, memoryBlobHarness())
 * ```
 */
export function memoryBlobHarness(relaxed = false): BlobHarness {
  return {
    ...harnessOf('memory', relaxed ? RELAXED : EXACT, (now) => memoryBlobStore({ maxBytes: BOUND_BYTES }, { now })),
    maxBytes: BOUND_BYTES,
  }
}

/**
 * Builds the harness of the blob store on files. Every case opens its store on the directory current at that moment, so the spec gives each test a directory of its own.
 *
 * @param root - Answers the directory of the running test.
 * @returns The harness, whose stores accept blobs of 1024 bytes.
 *
 * @example Registering the run on a temporary directory
 * ```typescript
 * const directory = useTempDir()
 * blobConformance({ describe, it, expect }, directoryBlobHarness(() => directory.path))
 * ```
 */
export function directoryBlobHarness(root: () => string): BlobHarness {
  return {
    ...harnessOf('directory', EXACT, (now) => directoryBlobStore({ root: root(), maxBytes: BOUND_BYTES }, { now })),
    maxBytes: BOUND_BYTES,
  }
}

/**
 * Builds the harness of the memory metadata store.
 *
 * @param relaxed - Whether the run takes the path of an adapter with a clock of its own.
 * @returns The harness, whose stores accept documents of 1024 bytes of JSON text.
 *
 * @example Registering the exact run from a spec
 * ```typescript
 * metadataConformance({ describe, it, expect }, memoryMetadataHarness())
 * ```
 */
export function memoryMetadataHarness(relaxed = false): MetadataHarness {
  return {
    ...harnessOf('memory', relaxed ? RELAXED : EXACT, (now) => memoryMetadataStore({ maxDocumentBytes: BOUND_BYTES }, { now })),
    maxDocumentBytes: BOUND_BYTES,
  }
}

/**
 * Builds the harness of the memory job queue. The queue is opened with a `random` that returns 0, so a backoff is its largest value exactly:
 * the cases rest on it and cannot check it.
 *
 * @param relaxed - Whether the run takes the path of an adapter with a clock of its own.
 * @returns The harness, whose queues accept payloads of 1024 bytes of JSON text.
 *
 * @example Registering the exact run from a spec
 * ```typescript
 * jobsConformance({ describe, it, expect }, memoryJobsHarness())
 * ```
 */
export function memoryJobsHarness(relaxed = false): JobsHarness {
  return {
    ...harnessOf('memory', relaxed ? RELAXED : EXACT, (now) => memoryJobQueue({ maxPayloadBytes: BOUND_BYTES }, { now, random: () => 0 })),
    maxPayloadBytes: BOUND_BYTES,
  }
}
