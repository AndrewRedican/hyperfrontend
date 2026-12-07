import type { CollectionName, StoredAttempt, StoredOrigin } from './documents'
import type { Held, Listed, StateStore } from './store'

/** What an index keeps of a run: its key. */
export interface IndexEntry {
  /** The service's name for the CI host. */
  readonly host: string
  /** The CI host's id for the run. */
  readonly run: string
}

// note: The most documents one listing of the store returns.
const PAGE = 200

/**
 * Removes a document where it is there and, where a test is given, holds it.
 *
 * @param state - The tenant's documents.
 * @param collection - The collection of the document.
 * @param id - The document's id.
 * @param holds - Tells whether the document read is the one to remove; every document when left out.
 */
async function drop<Value>(
  state: StateStore,
  collection: CollectionName,
  id: string,
  holds: (value: Value) => boolean = () => true
): Promise<void> {
  const held = await state.read<Value>(collection, id)
  if (held !== null && holds(held.value)) {
    await state.remove(collection, held)
  }
}

/**
 * Removes every document of a collection whose id starts with a prefix.
 *
 * @param state - The tenant's documents.
 * @param collection - Which of the per-attempt collections.
 * @param prefix - What the ids start with.
 * @returns The documents that were removed, as they were read.
 */
async function dropAll<Value>(state: StateStore, collection: 'attempts' | 'plans' | 'tasks', prefix: string): Promise<Held<Value>[]> {
  const removed: Held<Value>[] = []
  let page: Listed<Value>
  do {
    // why: every document listed is removed, so each listing starts from the first that is left
    page = await state.list<Value>(collection, prefix, PAGE)
    for (const held of page.data) {
      await state.remove(collection, held)
      removed.push(held)
    }
  } while (page.more)
  return removed
}

/**
 * Removes a run whole: its own document first, so that no read finds it, then every attempt, plan and task document of it, then its entries in
 * the indexes, and the planned commits that point at it.
 *
 * @param state - The tenant's documents.
 * @param kind - The kind the run is listed under.
 * @param entry - The run's entry in the index by time under its kind.
 */
async function removeRun(state: StateStore, kind: string, entry: Held<IndexEntry>): Promise<void> {
  const { host, run } = entry.value
  const tail = entry.id.slice(kind.length + 1)
  await drop(state, 'runs', `${host}/${run}`)
  const attempts = await dropAll<StoredAttempt>(state, 'attempts', `${host}/${run}/`)
  await dropAll(state, 'plans', `${host}/${run}/`)
  await dropAll(state, 'tasks', `${host}/${run}/`)
  for (const { value } of attempts) {
    await drop(state, 'by-commit', `${value.header.commit}/${tail}`)
    if (value.header.change !== null) {
      await drop(state, 'by-change', `${value.header.change.id}/${tail}`)
    }
    await drop<StoredOrigin>(state, 'planned', value.header.commit, (origin) => origin.host === host && origin.run === run)
  }
  await drop(state, 'by-time', `all/${tail}`)
  await state.remove('by-time', entry)
}

/**
 * Keeps the newest runs of one kind and removes every older one whole, oldest by when the service first heard of each. The newest main run
 * that counts as planned is never removed, so the next main run always finds the base it plans from.
 *
 * @param state - The tenant's documents.
 * @param kind - The kind of run to count.
 * @param keep - How many runs of the kind are kept.
 * @returns A promise that resolves once every run past the count is gone.
 *
 * @example Keeping the newest 500 change runs of a repository
 * ```typescript
 * declare const state: StateStore
 *
 * await retain(state, 'change', 500)
 * ```
 */
export async function retain(state: StateStore, kind: 'main' | 'change', keep: number): Promise<void> {
  const planned = await state.read<StoredOrigin>('planned', 'newest')
  let after: string | undefined
  let counted = 0
  let page: Listed<IndexEntry>
  do {
    page = await state.list<IndexEntry>('by-time', `${kind}/`, PAGE, after)
    for (const entry of page.data) {
      counted++
      after = entry.id
      const pinned = planned !== null && planned.value.host === entry.value.host && planned.value.run === entry.value.run
      if (counted > keep && !pinned) {
        await removeRun(state, kind, entry)
      }
    }
  } while (page.more)
}
