import type { AttemptRef, QueuedRun } from '@hyperfrontend/forge/runs'
import type { StoredCompleted } from '../state/documents'
import type { StateStore } from '../state/store'
import { retainQueued } from '../state/retention'
import { attemptId } from './support'

/** What a delivery made of the list of queued runs: a run stored or removed, or nothing. */
export type Queueing = 'stored' | 'removed' | 'ignored'

/**
 * Removes a run's document from the list of runs the host has queued, where it is there.
 *
 * @param state - The tenant's documents.
 * @param id - The attempt's id.
 * @returns `true` where this call removed the document.
 */
async function unlist(state: StateStore, id: string): Promise<boolean> {
  const held = await state.read('queued', id)
  return held !== null && state.remove('queued', held)
}

/**
 * Tells whether a run's attempt is open, or the host said it ended.
 *
 * @param state - The tenant's documents.
 * @param id - The attempt's id.
 * @returns `true` for a run that is no longer waiting.
 */
async function isUnderway(state: StateStore, id: string): Promise<boolean> {
  return (await state.read('attempts', id)) !== null || (await state.read('completed', id)) !== null
}

/**
 * Removes a run's attempt from the list of runs the host has queued: the attempt is open, so the run is no longer waiting. It is called once
 * the attempt's document is written, so a delivery of the run's queueing handled at the same time either finds the attempt or is found here.
 *
 * @param state - The tenant's documents.
 * @param ref - The attempt that opened.
 * @param now - The service's clock.
 * @returns `true` where the run was on the list and this call took it off.
 *
 * @example The open of an attempt the host had queued
 * ```typescript
 * declare const state: StateStore
 *
 * await dequeue(state, { host: 'github', run: '8127', attempt: 1 }, Date.now()) // => true
 * ```
 */
export async function dequeue(state: StateStore, ref: AttemptRef, now: number): Promise<boolean> {
  const removed = await unlist(state, attemptId(ref))
  await retainQueued(state, now)
  return removed
}

/**
 * Stores a run the host has queued, unless its attempt is already open, the host already said it ended, or it is stored already.
 *
 * @param state - The tenant's documents.
 * @param run - The run, as the host described it.
 * @param now - The service's clock.
 * @returns `stored`, or `ignored` for a run that is not stored again.
 *
 * @example The same delivery twice
 * ```typescript
 * declare const state: StateStore
 * declare const run: QueuedRun
 *
 * await enqueue(state, run, Date.now()) // => 'stored'
 * await enqueue(state, run, Date.now()) // => 'ignored'
 * ```
 */
export async function enqueue(state: StateStore, run: QueuedRun, now: number): Promise<Queueing> {
  await retainQueued(state, now)
  const id = attemptId(run.ref)
  if ((await isUnderway(state, id)) || !(await state.create('queued', id, run))) {
    return 'ignored'
  }
  // why: an open or an end handled between the read above and the create did not see this run; each writes its own document before it reads the other's, so one of the two sees both
  if (await isUnderway(state, id)) {
    await unlist(state, id)
    return 'ignored'
  }
  await retainQueued(state, now)
  return 'stored'
}

/**
 * Takes a run the host said ended off the list, and holds its attempt as ended for six hours, so that a delivery of its queueing that arrives
 * after leaves no run on the list.
 *
 * @param state - The tenant's documents.
 * @param ref - The attempt that ended.
 * @param now - The service's clock.
 * @returns `removed` where the run was on the list and this call took it off, else `ignored`.
 *
 * @example An end that arrives before the run was queued
 * ```typescript
 * declare const state: StateStore
 * declare const run: QueuedRun
 *
 * await complete(state, run.ref, Date.now()) // => 'ignored'
 * await enqueue(state, run, Date.now()) // => 'ignored'
 * ```
 */
export async function complete(state: StateStore, ref: AttemptRef, now: number): Promise<Queueing> {
  const id = attemptId(ref)
  await state.change<StoredCompleted, null>('completed', id, () => ({ next: { completedAt: now }, result: null }))
  const removed = await unlist(state, id)
  await retainQueued(state, now)
  return removed ? 'removed' : 'ignored'
}
