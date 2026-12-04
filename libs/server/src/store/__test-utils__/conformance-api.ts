import type { BlobStore, JobQueue, KeyValueStore, MetadataStore } from '../contract'

/** The test functions a conformance run registers its cases with. Whoever calls passes its own runner's. */
export interface ConformanceApi {
  /** Groups the cases of one run under a name. */
  describe(name: string, body: () => void): void
  /** Registers one case. */
  it(name: string, body: () => Promise<void>): void
  /** Starts the one assertion of a case. */
  expect(actual: unknown): ConformanceExpectation
}

/** The one assertion a case makes. */
export interface ConformanceExpectation {
  /** Fails the case unless the value under test equals `expected`, member by member. */
  toEqual(expected: unknown): void
}

/** One store, opened for one case. */
export interface Opened<Store> {
  /** The store under test, fresh and empty. */
  readonly store: Store
  /** Makes this much time pass for the store: a built-in shifts its hand clock, an adapter of a store with its own clock waits. */
  pass(ms: number): Promise<void>
  /** Releases what the store holds. Called at the end of the case, whatever it did. */
  close(): Promise<void>
}

/** What a conformance run needs of one implementation. */
export interface Harness<Store> {
  /** Names the run: `memory`, `sqlite`, `file`, `directory`, an adapter's name. */
  readonly label: string
  /** The smallest step of time the store can be trusted to tell apart, in milliseconds: 1 for a built-in on a hand clock. Every lifetime, lease and delay in a case is a multiple of it. */
  readonly unitMs: number
  /** Whether time moves only through `pass`, to the millisecond. The cases marked "exact" run only then; their relaxed forms run otherwise. */
  readonly exact: boolean
  /** Opens a fresh, empty store for one case. */
  open(): Promise<Opened<Store>>
}

/** What a run of the key-value cases, and of the lease cases, needs. */
export interface KeyValueHarness extends Harness<KeyValueStore> {
  /** The bound the store was opened with. */
  readonly maxValueBytes: number
}

/** What a run of the blob cases needs. */
export interface BlobHarness extends Harness<BlobStore> {
  /** The largest blob the store was opened to accept. */
  readonly maxBytes: number
}

/** What a run of the metadata cases needs. */
export interface MetadataHarness extends Harness<MetadataStore> {
  /** The bound on a document's JSON text the store was opened with. */
  readonly maxDocumentBytes: number
}

/**
 * What a run of the job queue cases needs. The queue under test is opened with a `random` that returns 0,
 * so that a backoff is its largest value exactly; a run cannot check that, and its cases rest on it.
 */
export interface JobsHarness extends Harness<JobQueue> {
  /** The bound on a payload's JSON text the queue was opened with. */
  readonly maxPayloadBytes: number
}

/**
 * Runs one case on a store of its own: opens a fresh store, hands it to the case, and closes it whatever the case did.
 * A failure of the case is passed on after the store is closed.
 *
 * @param harness - The implementation under test.
 * @param body - The case, given the store and the way to make time pass for it.
 *
 * @example One case of a conformance run
 * ```typescript
 * api.it('get of a key never written is null', () =>
 *   withStore(harness, async ({ store }) => {
 *     api.expect(await store.get('acme', 'missing')).toEqual(null)
 *   })
 * )
 * ```
 */
export async function withStore<Store>(harness: Harness<Store>, body: (opened: Opened<Store>) => Promise<void>): Promise<void> {
  const opened = await harness.open()
  try {
    await body(opened)
  } finally {
    await opened.close()
  }
}
