import type { RunHeader } from '@hyperfrontend/forge/runs'
import type { StoredAttempt, StoredRun } from '../state/documents'
import type { Held } from '../state/store'
import type { Refused, WriteCall, WriteOutcome } from './support'
import { headerOf } from '../wire/contract-members'
import { ensureListed } from './listing'
import { attemptId, checkBody, refused, taken } from './support'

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
 * Opens an attempt, or changes nothing where it is open: the first write of a run. It creates the run's document first, lists the run in the
 * indexes from the time that document holds, and writes the attempt last, so a write that failed halfway and is sent again, and two writes
 * that race, list the run once.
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
    return compare(call, held.value, header)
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
    return taken(true, [], 201)
  }
  // why: another write of the same attempt came first, so this one is compared with what that one stored
  return compare(call, ((await state.read<StoredAttempt>('attempts', attemptId(ref))) as Held<StoredAttempt>).value, header)
}
