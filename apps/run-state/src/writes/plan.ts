import type { RunPlan } from '@hyperfrontend/forge/runs'
import type { StoredAttempt, StoredOrigin, StoredPlanMark, StoredRun } from '../state/documents'
import type { Held } from '../state/store'
import type { WriteCall, WriteOutcome } from './support'
import { createHash } from 'node:crypto'
import { canonicalJson } from '@hyperfrontend/forge/runs'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { planOf } from '../wire/contract-members'
import { ensureListed } from './listing'
import { attemptId, checkBody, contradicted, isRefused, refused, taken } from './support'

/** What the rule of a plan makes of an attempt: the outcome, and the attempt as it stands after it. */
interface Planned {
  /** What the write is answered. */
  readonly outcome: WriteOutcome
  /** The attempt after the write. */
  readonly attempt: StoredAttempt
}

/**
 * Writes what an attempt keeps of its plan: its digest, the little a page needs, and how many tasks each leg has.
 *
 * @param plan - The plan, with the members the contract names alone.
 * @param digest - The SHA-256 of its canonical JSON.
 * @returns The digest, the summary and the count of tasks per leg.
 *
 * @example Counting the tasks of each leg once, however many chains name one
 * ```typescript
 * declare const plan: RunPlan
 *
 * planMark(plan, digest).tasks // => { linux: 3, windows: 1 }
 * ```
 */
export function planMark(plan: RunPlan, digest: string): StoredPlanMark {
  const onLeg = (leg: string): number =>
    createSet(plan.chains.flatMap((chain) => (chain.leg === leg ? chain.tasks.map(({ id }) => id) : []))).size
  return {
    digest,
    summary: {
      mode: plan.mode,
      main: plan.main,
      legs: plan.legs,
      chains: plan.chains.length,
      tasks: plan.chains.reduce((sum, { tasks }) => sum + tasks.length, 0),
    },
    tasks: fromEntries(plan.legs.map((leg) => [leg, onLeg(leg)])),
  }
}

/**
 * Points a commit at the main attempt that published a plan for it, and keeps beside it which main run that did so is the newest,
 * so that retention never removes that one. A pointer moves only to a run that is not older than the one it names.
 *
 * @param call - The write of the plan.
 * @param attempt - The attempt, a main one whose plan publishes.
 * @returns A promise that resolves once both are written.
 */
async function markPlanned(call: WriteCall, attempt: StoredAttempt): Promise<void> {
  const origin: StoredOrigin = { host: call.ref.host, run: call.ref.run, attempt: call.ref.attempt, runReceivedAt: attempt.runReceivedAt }
  for (const id of [attempt.header.commit, 'newest']) {
    await call.state.change<StoredOrigin, null>('planned', id, (held) =>
      held !== null && held.runReceivedAt > origin.runReceivedAt ? { result: null } : { next: origin, result: null }
    )
  }
}

/**
 * Writes the plan of an attempt, or changes nothing where the attempt holds the same plan, compared by the SHA-256 of its canonical JSON.
 * A plan that differs from the one held is refused, and one that arrives after the attempt ended marks the attempt as contradicted.
 * A main attempt's plan that publishes is what makes its commit count as planned.
 *
 * @param call - The write, whose body should be a plan.
 * @returns The outcome: taken, or refused with `attempt-unknown`, `plan-differs`, `binding` or a failed check.
 *
 * @example The same plan twice, then another
 * ```typescript
 * declare const call: WriteCall
 * declare const other: WriteCall
 *
 * await writePlan(call) // => { status: 200, applied: true, conflicts: [] }
 * await writePlan(call) // => { status: 200, applied: false, conflicts: [] }
 * await writePlan(other) // => { status: 409, code: 'plan-differs', member: null }
 * ```
 */
export async function writePlan(call: WriteCall): Promise<WriteOutcome> {
  const { state, ref, writer, now } = call
  const id = attemptId(ref)
  const first = await state.read<StoredAttempt>('attempts', id)
  if (first === null) {
    return refused(409, 'attempt-unknown')
  }
  const invalid = checkBody('plan', call, first.value, writer.place.runPagePrefix)
  if (invalid !== null) {
    return invalid
  }
  const plan = planOf(call.body as RunPlan)
  if (writer.kind === 'change' && plan.main) {
    return refused(403, 'binding')
  }
  const digest = createHash('sha256').update(canonicalJson(plan)).digest('hex')
  const { outcome, attempt } = await state.change<StoredAttempt, Planned>('attempts', id, (found) => {
    // why: an attempt is removed only with its whole run, long after its last write, so the one read above is still there
    const stored = found as StoredAttempt
    if (stored.plan !== null) {
      return { result: { outcome: stored.plan.digest === digest ? taken(false) : refused(409, 'plan-differs'), attempt: stored } }
    }
    const next: StoredAttempt =
      stored.end === null
        ? { ...stored, plan: planMark(plan, digest), updatedAt: now }
        : { ...stored, ...contradicted(stored, 'plan', { digest }), updatedAt: now }
    return { next, result: { outcome: stored.end === null ? taken(true) : taken(false, ['attempt']), attempt: next } }
  })
  if (isRefused(outcome) || attempt.plan === null) {
    return outcome
  }
  // why: every write of a plan repeats what the first may have failed to finish: the plan's own document, the run's entries in the indexes, the planned commit
  await state.create('plans', id, plan)
  const run = (await state.read<StoredRun>('runs', `${ref.host}/${ref.run}`)) as Held<StoredRun>
  await ensureListed(state, ref, run.value, attempt.header)
  if (attempt.kind === 'main' && plan.main) {
    await markPlanned(call, attempt)
  }
  return outcome
}
