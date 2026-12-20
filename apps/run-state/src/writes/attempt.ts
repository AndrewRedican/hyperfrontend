import type { RunHeader } from '@hyperfrontend/forge/runs'
import type { StoredAttempt, StoredRun } from '../state/documents'
import type { Held } from '../state/store'
import type { Refused, WriteCall, WriteOutcome } from './support'
import { headerOf } from '../wire/contract-members'
import { ensureListed } from './listing'
import { dequeue } from './queued'
import { attemptId, checkBody, isRefused, refused, taken } from './support'

/**
 * Holds a header to what the writer's credential says: the kind of run it may open, the change request its ref names, the commit it carries,
 * and where the repository's run pages begin.
 *
 * @param call - The write.
 * @param header - The header, already held to its shape.
 * @returns Null for a header the credential bears out, else the refusal.
 */
function binding(call: WriteCall, header: RunHeader): Refused | null {
  const { writer } = call
  const change = header.change === null ? null : header.change.id
  const bound =
    writer.kind === 'main'
      ? change === null && (writer.commit === null || writer.commit === header.commit)
      : change !== null && (writer.change === null || writer.change === change)
  return bound && (header.url === null || header.url.startsWith(writer.place.runPagePrefix)) ? null : refused(403, 'binding')
}

/**
 * Compares a header with the attempt that is already there, on what says which run it is: the kind of its writer, its commit, its ref,
 * its trigger and the change request it checks. What the first writer said of everything else stays.
 *
 * @param call - The write.
 * @param held - The attempt as stored.
 * @param header - The header that arrived.
 * @returns A write that changed nothing, or the refusal of a header that names another run.
 */
function compare(call: WriteCall, held: StoredAttempt, header: RunHeader): WriteOutcome {
  const first = held.header
  const same =
    held.kind === call.writer.kind &&
    first.commit === header.commit &&
    first.ref === header.ref &&
    first.trigger === header.trigger &&
    (first.change === null ? null : first.change.id) === (header.change === null ? null : header.change.id)
  return same ? taken(false) : refused(409, 'attempt-differs')
}

/**
 * Tells whether a later open of an attempt brings the change request whose merge made its commit, where the stored header has none. Such an
 * open fills the stored `merges` in and changes nothing else: the host may name the merge only seconds after the run started, so a later
 * writer can know what the first did not. A null or a different `merges` changes nothing, and is no conflict.
 *
 * @param held - The header as stored.
 * @param header - The header that arrived, with the members the contract names alone.
 * @returns `true` for a header that brings `merges` to a stored header without it.
 *
 * @example
 * ```typescript
 * fillsMerges({ ...header, merges: null }, { ...header, merges: { id: '217', title: null } }) // => true
 * fillsMerges({ ...header, merges: { id: '216', title: null } }, { ...header, merges: { id: '217', title: null } }) // => false
 * ```
 */
export function fillsMerges(held: RunHeader, header: RunHeader): boolean {
  return held.merges === null && header.merges !== null
}

/**
 * Answers an open of an attempt that is already there: a header that names another run is refused, and one that brings `merges` to a stored
 * header without it fills it in, compared and set against the version read, as every other write to an attempt's document is.
 *
 * @param call - The write.
 * @param held - The attempt as stored when it was read.
 * @param header - The header that arrived.
 * @returns A write that changed nothing, one that filled `merges` in, or the refusal of a header that names another run.
 */
async function reopen(call: WriteCall, held: StoredAttempt, header: RunHeader): Promise<WriteOutcome> {
  const compared = compare(call, held, header)
  if (isRefused(compared)) {
    return compared
  }
  const filled = await call.state.change<StoredAttempt, boolean>('attempts', attemptId(call.ref), (found) => {
    // why: an attempt is removed only with its whole run, long after its last write, so the one read above is still there
    const stored = found as StoredAttempt
    return fillsMerges(stored.header, header)
      ? { next: { ...stored, header: { ...stored.header, merges: header.merges } }, result: true }
      : { result: false }
  })
  return taken(filled)
}

/**
 * Opens an attempt, or changes nothing where it is open: the first write of a run. It creates the run's document first, lists the run in the
 * indexes from the time that document holds, and writes the attempt last, so a write that failed halfway and is sent again, and two writes
 * that race, list the run once. A later open fills in `merges` where the stored header has none. The open that creates the attempt takes it
 * off the list of runs the host has queued, after the attempt is written, and annotates its log line where it did.
 *
 * @param call - The write, whose body should be a run's header.
 * @returns 201 for the write that created the attempt, 200 for one that found it equal, or the refusal.
 *
 * @example The same header twice
 * ```typescript
 * declare const call: WriteCall
 *
 * await openAttempt(call) // => { status: 201, applied: true, conflicts: [] }
 * await openAttempt(call) // => { status: 200, applied: false, conflicts: [] }
 * ```
 */
export async function openAttempt(call: WriteCall): Promise<WriteOutcome> {
  const { state, ref, writer, now } = call
  const invalid = checkBody('header', call, null)
  if (invalid !== null) {
    return invalid
  }
  const header = headerOf(call.body as RunHeader)
  const unbound = binding(call, header)
  if (unbound !== null) {
    return unbound
  }
  const held = await state.read<StoredAttempt>('attempts', attemptId(ref))
  // why: where a host's credentials do not say which try a job is, a try opens only directly above one the service holds
  if (held === null && !writer.place.numbered && ref.attempt > 1) {
    if ((await state.read('attempts', attemptId({ ...ref, attempt: ref.attempt - 1 }))) === null) {
      return refused(403, 'scope')
    }
  }
  const run = await state.change<StoredRun, StoredRun>('runs', `${ref.host}/${ref.run}`, (stored) => {
    if (stored === null) {
      const created: StoredRun = { runReceivedAt: now, kind: writer.kind, attempts: [ref.attempt] }
      return { next: created, result: created }
    }
    if (stored.kind !== writer.kind || stored.attempts.includes(ref.attempt)) {
      return { result: stored }
    }
    const listed = { ...stored, attempts: [...stored.attempts, ref.attempt].sort((left, right) => left - right) }
    return { next: listed, result: listed }
  })
  if (run.kind !== writer.kind) {
    return refused(409, 'attempt-differs')
  }
  await ensureListed(state, ref, run, held === null ? header : held.value.header)
  if (held !== null) {
    return reopen(call, held.value, header)
  }
  const attempt: StoredAttempt = {
    header,
    kind: writer.kind,
    runReceivedAt: run.runReceivedAt,
    receivedAt: now,
    updatedAt: now,
    endedAt: null,
    plan: null,
    legs: {},
    phases: {},
    end: null,
    conflict: false,
    contradiction: null,
  }
  if (await state.create('attempts', attemptId(ref), attempt)) {
    // why: the run comes off the list only once the attempt is written, so a delivery of its queueing that races this open finds one or the other
    if (await dequeue(state, ref, now)) {
      call.annotate('queued', 'removed')
      call.annotate('run', attemptId(ref))
    }
    return taken(true, [], 201)
  }
  // why: another write of the same attempt came first, so this one is compared with what that one stored
  return reopen(call, ((await state.read<StoredAttempt>('attempts', attemptId(ref))) as Held<StoredAttempt>).value, header)
}
