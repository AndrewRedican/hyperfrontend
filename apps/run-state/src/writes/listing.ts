import type { AttemptRef, RunHeader } from '@hyperfrontend/forge/runs'
import type { StoredRun } from '../state/documents'
import type { StateStore } from '../state/store'

// note: What a run's receipt is taken from, so that ascending order of id is newest first.
const HIGHEST_TIME = 9999999999999

/**
 * Writes when the service first heard of a run so that ascending order of id is newest first: 9,999,999,999,999 less the time, as 13 digits.
 *
 * @param runReceivedAt - When the service first heard of the run, in milliseconds since the epoch.
 * @returns The 13 digits.
 *
 * @example A later run sorts before an earlier one
 * ```typescript
 * inverted(1765000000000) // => '8234999999999'
 * inverted(1765000000001) < inverted(1765000000000) // => true
 * ```
 */
export function inverted(runReceivedAt: number): string {
  return `${HIGHEST_TIME - runReceivedAt}`.padStart(13, '0')
}

/**
 * Lists the ids a run has in the indexes a read lists: by time under its kind and under `all`, by its commit, and by the change request it checks.
 * Every id is built from the time the run's own document holds, so two writes of one run that race write the same ids.
 *
 * @param ref - The run's host and id.
 * @param run - The run as stored.
 * @param header - The header of the attempt being listed.
 * @returns Each index's collection and the id of the run's entry in it.
 *
 * @example The entries of a change run
 * ```typescript
 * declare const run: StoredRun
 * declare const header: RunHeader
 *
 * indexIds({ host: 'ci', run: '8127' }, run, header).map(([collection]) => collection)
 * // => ['by-time', 'by-time', 'by-commit', 'by-change']
 * ```
 */
export function indexIds(
  ref: Omit<AttemptRef, 'attempt'>,
  run: StoredRun,
  header: RunHeader
): (readonly ['by-time' | 'by-commit' | 'by-change', string])[] {
  const tail = `${inverted(run.runReceivedAt)}/${ref.host}/${ref.run}`
  return [
    ['by-time', `${run.kind}/${tail}`],
    ['by-time', `all/${tail}`],
    ['by-commit', `${header.commit}/${tail}`],
    ...(header.change === null ? [] : [['by-change', `${header.change.id}/${tail}`] as const]),
  ]
}

/**
 * Writes a run's entries in the indexes, each only where it is not there yet. Every write that opens an attempt or writes its plan repeats it,
 * so a run whose first write failed halfway is listed as soon as a later write of it arrives.
 *
 * @param state - The tenant's documents.
 * @param ref - The run's host and id.
 * @param run - The run as stored.
 * @param header - The header of the attempt being listed.
 * @returns A promise that resolves once every entry is there.
 *
 * @example Listing a run again changes nothing
 * ```typescript
 * declare const state: StateStore
 * declare const run: StoredRun
 * declare const header: RunHeader
 *
 * await ensureListed(state, { host: 'ci', run: '8127' }, run, header)
 * await ensureListed(state, { host: 'ci', run: '8127' }, run, header)
 * ```
 */
export async function ensureListed(state: StateStore, ref: Omit<AttemptRef, 'attempt'>, run: StoredRun, header: RunHeader): Promise<void> {
  for (const [collection, id] of indexIds(ref, run, header)) {
    await state.create(collection, id, { host: ref.host, run: ref.run })
  }
}
