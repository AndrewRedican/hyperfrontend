import type { AttemptEnd, LegReport, PhaseReport } from '@hyperfrontend/forge/runs'
import type { StoredAttempt, StoredLeg, StoredPhase, Tally } from '../state/documents'
import type { Refused, Taken, WriteCall, WriteOutcome } from './support'
import { canonicalJson } from '@hyperfrontend/forge/runs'
import { own } from '../state/derive'
import { endOf, legReportOf, phaseReportOf } from '../wire/contract-members'
import { failEveryProject, settleProjects } from './status'
import { attemptId, checkBody, contradicted, judge, refused, taken } from './support'

/** What a rule makes of the attempt it read, where it takes the write: the answer, and the attempt to write. */
interface Step {
  /** What the write is answered. */
  readonly outcome: Taken
  /** The attempt to write, or `undefined` to write nothing. */
  readonly next?: StoredAttempt
}

/** A write of a report that was taken, with the attempt as it stands after it. */
interface Stepped {
  /** What the write is answered. */
  readonly outcome: Taken
  /** The attempt after the write. */
  readonly attempt: StoredAttempt
}

/** The tally of a leg none of whose tasks has ended. */
export const EMPTY_TALLY: Tally = { ended: 0, failure: false, cancelled: false, conflict: false }

/**
 * Runs a rule on an attempt's document: reads it, refuses where there is none or the body fails its check, and writes what the rule makes of it
 * against the version read.
 *
 * @param call - The write.
 * @param kind - Which document the body should be.
 * @param rule - What the write makes of the attempt it finds.
 * @returns The outcome, and the attempt after it.
 */
function onAttempt(
  call: WriteCall,
  kind: 'leg' | 'phase' | 'end',
  rule: (attempt: StoredAttempt) => Step | Refused
): Promise<Stepped | Refused> {
  return call.state.change<StoredAttempt, Stepped | Refused>('attempts', attemptId(call.ref), (stored) => {
    if (stored === null) {
      return { result: refused(409, 'attempt-unknown') }
    }
    const made = checkBody(kind, call, stored, call.writer.place.runPagePrefix) ?? rule(stored)
    if ('code' in made) {
      return { result: made }
    }
    if (made.next === undefined) {
      return { result: { outcome: made.outcome, attempt: stored } }
    }
    const next = { ...made.next, updatedAt: call.now }
    return { next, result: { outcome: made.outcome, attempt: next } }
  })
}

/**
 * Marks an attempt as contradicted by a write that arrived after its end and would have changed it.
 *
 * @param attempt - The attempt, which holds an end.
 * @param write - Which write arrived.
 * @param report - What it carried.
 * @returns The attempt to write, and the answer that names the attempt as contradicted.
 */
function afterEnd(attempt: StoredAttempt, write: string, report: unknown): Step {
  return { outcome: taken(false, ['attempt']), next: { ...attempt, ...contradicted(attempt, write, report) } }
}

/**
 * Says what a conflict a main attempt just stored means for the status of every project of its plan.
 *
 * @param stepped - What the write ended as.
 * @param call - The write.
 * @returns The write's outcome.
 */
async function settled(stepped: Stepped | Refused, call: WriteCall): Promise<WriteOutcome> {
  if ('code' in stepped) {
    return stepped
  }
  if (stepped.outcome.conflicts.length > 0) {
    await failEveryProject(call, stepped.attempt)
  }
  return stepped.outcome
}

/**
 * Refuses a report whose own name is not the one its path names, or is none the attempt may hold.
 *
 * @param named - The name in the body.
 * @param call - The write, whose path names the part.
 * @param allowed - Every name the part may have.
 * @param member - The member of the body that holds the name.
 * @returns Null for a name that holds, else the refusal.
 */
function misnamed(named: string, call: WriteCall, allowed: readonly string[], member: string): Refused | null {
  return named === call.part && allowed.includes(named) ? null : refused(422, 'invalid', member)
}

/**
 * Tells whether an ended leg's report only adds the address of its job's page to an end that has none, every other member equal. Such a report
 * fills the end in rather than contradicting it, before the attempt ends or after: the closing job sends every leg's end again, and a service
 * that was replaced while the run went may have stored the first without the address its writer sent.
 *
 * @param held - The leg's report as stored.
 * @param report - The report that arrived.
 * @returns `true` for an end that differs from the stored end only by carrying the address it lacks.
 *
 * @example
 * ```typescript
 * fillsLegMeasures(ended, { ...ended, url }) // => true, where `ended` has no address
 * fillsLegMeasures(ended, { ...ended, endedAt: 0, url }) // => false
 * ```
 */
export function fillsLegMeasures(held: LegReport, report: LegReport): boolean {
  if (held.state !== 'ended' || report.state !== 'ended' || 'url' in held || report.url === undefined || report.url === null) {
    return false
  }
  // how: a member that is undefined is left out of the canonical text, as an absent one is
  return canonicalJson(held) === canonicalJson({ ...report, url: undefined })
}

/**
 * Writes a leg's report by the rule that a leg holds one end: a start creates the leg or changes nothing, an end ends it, the same end again
 * changes nothing, and an end that differs from the one held marks the leg as contradicted and leaves the first as it is. An end that only
 * brings the address of its job's page to an end held without one fills it in, even after the attempt has ended.
 *
 * @param call - The write, whose body should be a leg's report and whose path names the leg.
 * @returns The outcome: taken, or refused with `attempt-unknown`, `plan-unknown` or a failed check.
 *
 * @example An end, the same end, and another end
 * ```typescript
 * declare const ended: WriteCall
 * declare const differing: WriteCall
 *
 * await reportLeg(ended) // => { status: 200, applied: true, conflicts: [] }
 * await reportLeg(ended) // => { status: 200, applied: false, conflicts: [] }
 * await reportLeg(differing) // => { status: 200, applied: false, conflicts: ['leg:linux'] }
 * ```
 */
export async function reportLeg(call: WriteCall): Promise<WriteOutcome> {
  const stepped = await onAttempt(call, 'leg', (attempt) => {
    if (attempt.plan === null) {
      return refused(409, 'plan-unknown')
    }
    const report = legReportOf(call.body as LegReport)
    const wrong = misnamed(report.leg, call, attempt.plan.summary.legs, 'leg')
    if (wrong !== null) {
      return wrong
    }
    const held = own(attempt.legs, report.leg)
    if (held !== undefined && fillsLegMeasures(held.report, report)) {
      return { outcome: taken(true), next: { ...attempt, legs: { ...attempt.legs, [report.leg]: { ...held, report } } } }
    }
    const verdict = judge(held, report)
    if (verdict === 'same') {
      return { outcome: taken(false) }
    }
    if (verdict === 'conflict') {
      const marked: StoredLeg = { ...(held as StoredLeg), ...contradicted(held as StoredLeg, 'leg', report) }
      return { outcome: taken(false, [`leg:${report.leg}`]), next: { ...attempt, legs: { ...attempt.legs, [report.leg]: marked } } }
    }
    if (attempt.end !== null) {
      return afterEnd(attempt, 'leg', report)
    }
    const leg: StoredLeg = { report, conflict: false, contradiction: null, tally: held === undefined ? EMPTY_TALLY : held.tally }
    return { outcome: taken(true), next: { ...attempt, legs: { ...attempt.legs, [report.leg]: leg } } }
  })
  return settled(stepped, call)
}

/**
 * Writes a phase's report by the same rule as a leg's: one end, and a differing one is a contradiction.
 *
 * @param call - The write, whose body should be a phase's report and whose path names the phase.
 * @returns The outcome: taken, or refused with `attempt-unknown` or a failed check; a phase the repository's settings do not list is one.
 *
 * @example A phase that is not listed
 * ```typescript
 * declare const call: WriteCall
 *
 * await reportPhase(call) // => { status: 422, code: 'invalid', member: 'phase' }
 * ```
 */
export async function reportPhase(call: WriteCall): Promise<WriteOutcome> {
  const stepped = await onAttempt(call, 'phase', (attempt) => {
    const report = phaseReportOf(call.body as PhaseReport)
    const wrong = misnamed(report.phase, call, call.writer.place.phases, 'phase')
    if (wrong !== null) {
      return wrong
    }
    const held = own(attempt.phases, report.phase)
    const verdict = judge(held, report)
    if (verdict === 'same') {
      return { outcome: taken(false) }
    }
    if (verdict === 'conflict') {
      const marked: StoredPhase = { ...(held as StoredPhase), ...contradicted(held as StoredPhase, 'phase', report) }
      return {
        outcome: taken(false, [`phase:${report.phase}`]),
        next: { ...attempt, phases: { ...attempt.phases, [report.phase]: marked } },
      }
    }
    if (attempt.end !== null) {
      return afterEnd(attempt, 'phase', report)
    }
    const phase: StoredPhase = { report, conflict: false, contradiction: null }
    return { outcome: taken(true), next: { ...attempt, phases: { ...attempt.phases, [report.phase]: phase } } }
  })
  return settled(stepped, call)
}

/**
 * Ends an attempt: the last word, sent by the job that always runs. The same end again changes nothing, and one that differs marks the attempt
 * as contradicted. The end of a main attempt is what writes a pass to the status of its projects.
 *
 * @param call - The write, whose body should be an attempt's end.
 * @returns The outcome: taken, or refused with `attempt-unknown` or a failed check.
 *
 * @example The end, and a contradiction of it
 * ```typescript
 * declare const call: WriteCall
 * declare const differing: WriteCall
 *
 * await endAttempt(call) // => { status: 200, applied: true, conflicts: [] }
 * await endAttempt(differing) // => { status: 200, applied: false, conflicts: ['attempt'] }
 * ```
 */
export async function endAttempt(call: WriteCall): Promise<WriteOutcome> {
  const stepped = await onAttempt(call, 'end', (attempt) => {
    const end = endOf(call.body as AttemptEnd)
    if (attempt.end === null) {
      return { outcome: taken(true), next: { ...attempt, end, endedAt: call.now } }
    }
    return canonicalJson(attempt.end) === canonicalJson(end) ? { outcome: taken(false) } : afterEnd(attempt, 'end', end)
  })
  if (!('code' in stepped) && stepped.outcome.applied) {
    await settleProjects(call, stepped.attempt)
  }
  return settled(stepped, call)
}
