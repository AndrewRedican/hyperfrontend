import type { GraphDocument } from '@hyperfrontend/forge/runs'
import type { StoredAttempt, StoredGraph, StoredOrigin } from '../state/documents'
import type { WriteCall, WriteOutcome } from './support'
import { canonicalJson } from '@hyperfrontend/forge/runs'
import { isStoreError } from '@hyperfrontend/server/store'
import { graphOf } from '../wire/contract-members'
import { attemptId, checkBody, refused, taken } from './support'

/**
 * Writes the graph a main run planned from, by the rule that the newest run wins and one attempt writes once. The order is the service's own
 * receipt of the run that writes, never a time in the body: the graph is replaced by a run the service heard of later, or by the same run at a
 * higher attempt. From the attempt that wrote the one held, the same document changes nothing and another is refused, so a holder of that
 * attempt's credential cannot replace what the plan wrote. A rerun of an old run cannot put an old graph back.
 *
 * @param call - The write, whose body should be a graph document, from a writer of main runs for a main attempt.
 * @returns The outcome: taken, or refused with `scope`, `binding`, `attempt-unknown`, `graph-differs`, `too-large` or a failed check.
 *
 * @example An older run's graph changes nothing
 * ```typescript
 * declare const fromNewerRun: WriteCall
 * declare const fromOlderRun: WriteCall
 *
 * await putGraph(fromNewerRun) // => { status: 200, applied: true, conflicts: [] }
 * await putGraph(fromOlderRun) // => { status: 200, applied: false, conflicts: [] }
 * ```
 */
export async function putGraph(call: WriteCall): Promise<WriteOutcome> {
  const { state, ref, writer } = call
  if (writer.kind !== 'main') {
    return refused(403, 'scope')
  }
  const attempt = await state.read<StoredAttempt>('attempts', attemptId(ref))
  if (attempt === null) {
    return refused(409, 'attempt-unknown')
  }
  if (attempt.value.kind !== 'main') {
    return refused(403, 'binding')
  }
  const invalid = checkBody('graph', call, attempt.value)
  if (invalid !== null) {
    return invalid
  }
  // why: where a host's credentials do not say which try a job is, an attempt above the first writes no graph
  if (!writer.place.numbered && ref.attempt > 1) {
    return taken(false)
  }
  const document = graphOf(call.body as GraphDocument)
  const origin: StoredOrigin = { host: ref.host, run: ref.run, attempt: ref.attempt, runReceivedAt: attempt.value.runReceivedAt }
  return state
    .change<StoredGraph, WriteOutcome>('graph', 'latest', (held) => {
      if (held !== null && attemptId(held.origin) === attemptId(origin)) {
        return { result: canonicalJson(held.document) === canonicalJson(document) ? taken(false) : refused(409, 'graph-differs') }
      }
      const sameRun = held !== null && held.origin.host === origin.host && held.origin.run === origin.run
      const newer = held === null || origin.runReceivedAt > held.origin.runReceivedAt || (sameRun && origin.attempt > held.origin.attempt)
      return newer ? { next: { document, origin }, result: taken(true) } : { result: taken(false) }
    })
    .catch((error: unknown) => {
      // why: a graph at its bound and the attempt it is kept with do not fit one document of the store together
      if (isStoreError(error) && error.code === 'store-value-too-large') {
        return refused(413, 'too-large')
      }
      throw error
    })
}
