import type {
  AttemptOutcome,
  AttemptRef,
  AttemptState,
  AttemptSummary,
  EndedPhaseReport,
  EndedTaskReport,
  LegState,
  PhaseReport,
  RunSummary,
  TaskState,
} from '@hyperfrontend/forge/runs'
import type { StoredAttempt, StoredLeg, StoredPlanMark, StoredRun, StoredTask } from './documents'
import { hasOwn, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** What a reading of state is made against: the service's clock, and how long an attempt may be silent before it reads as abandoned. */
export interface Reckoning {
  /** The service's clock, in milliseconds since the epoch. */
  readonly now: number
  /** How long after its last change an attempt without an end reads as abandoned, in milliseconds. */
  readonly abandonedAfterMs: number
}

/** One attempt of a run, with which try it is. */
export interface Numbered {
  /** Which try of the run. */
  readonly number: number
  /** The attempt as stored. */
  readonly attempt: StoredAttempt
}

/** A leg an attempt shows: its own, or the one an earlier attempt of the run ran. */
export interface LegSource {
  /** The leg's name. */
  readonly name: string
  /** The attempt that ran the leg. */
  readonly from: Numbered
  /** The leg as that attempt holds it. */
  readonly held: StoredLeg
  /** Whether the showing attempt did not run the leg itself. */
  readonly carried: boolean
}

/**
 * Reads a member of a record that came out of JSON, by a name that came out of a request: only a member the record itself has.
 *
 * @param record - A stored record keyed by name.
 * @param name - The name asked for.
 * @returns The member, or `undefined` where the record has none of its own under the name.
 *
 * @example A name every object inherits is no member
 * ```typescript
 * own({ linux: 1 }, 'linux') // => 1
 * own({ linux: 1 }, 'constructor') // => undefined
 * ```
 */
export function own<Value>(record: Readonly<Record<string, Value>>, name: string): Value | undefined {
  return hasOwn(record, name) ? record[name] : undefined
}

/**
 * Says how far an attempt is. `abandoned` is worked out at every reading and stored nowhere, so a write that arrives later makes the attempt read `running` again.
 *
 * @param attempt - The attempt as stored.
 * @param clock - The service's clock and the silence it allows.
 * @returns `ended` only for an attempt that holds an end.
 *
 * @example An attempt that went silent without an end
 * ```typescript
 * declare const attempt: StoredAttempt
 *
 * attemptStatus(attempt, { now: attempt.updatedAt + 10800001, abandonedAfterMs: 10800000 }) // => 'abandoned'
 * ```
 */
export function attemptStatus(attempt: StoredAttempt, clock: Reckoning): AttemptState['status'] {
  if (attempt.end !== null) {
    return 'ended'
  }
  if (clock.now - attempt.updatedAt > clock.abandonedAfterMs) {
    return 'abandoned'
  }
  if (keys(attempt.legs).length > 0) {
    return 'running'
  }
  return attempt.plan === null ? 'opened' : 'planned'
}

/**
 * Tells whether an attempt will change no more by itself: it ended, or it was abandoned.
 *
 * @param attempt - The attempt as stored.
 * @param clock - The service's clock and the silence it allows.
 * @returns `true` for an attempt whose legs all have an outcome.
 *
 * @example An attempt that holds an end is settled whatever the clock says
 * ```typescript
 * declare const attempt: StoredAttempt
 *
 * isSettled(attempt, { now: attempt.updatedAt, abandonedAfterMs: 10800000 }) // => attempt.end !== null
 * ```
 */
export function isSettled(attempt: StoredAttempt, clock: Reckoning): boolean {
  return attempt.end !== null || clock.now - attempt.updatedAt > clock.abandonedAfterMs
}

/**
 * Works out what a leg ended as, from what the attempt that ran it holds: its report, what its tasks come to, and the host's own word for it in the attempt's end.
 * A failure outranks a cancellation, and both outrank an end nobody reported in full.
 *
 * @param attempt - The attempt that ran the leg.
 * @param name - The leg, one the attempt holds a report of.
 * @param settled - Whether the attempt, or the later one that shows the leg, ended or was abandoned.
 * @returns Null while the leg runs in an attempt that still goes on, else its outcome.
 *
 * @example A leg that only ever said it started, in an attempt whose end carries the host's word
 * ```typescript
 * declare const attempt: StoredAttempt
 *
 * // attempt.legs.linux.report.state is 'running' and attempt.end.legs.linux is 'cancelled'
 * legOutcome(attempt, 'linux', true) // => 'cancelled'
 * ```
 */
export function legOutcome(attempt: StoredAttempt, name: string, settled: boolean): AttemptOutcome | null {
  const { report, conflict, tally } = own(attempt.legs, name) as StoredLeg
  if (report.state !== 'ended' && !settled) {
    return null
  }
  const word = attempt.end === null || attempt.end.legs === null ? undefined : own(attempt.end.legs, name)
  if (conflict || tally.conflict || tally.failure || word === 'failure') {
    return 'failure'
  }
  if (tally.cancelled || word === 'cancelled') {
    return 'cancelled'
  }
  // why: a leg exists only in an attempt that holds its plan, and the plan counts the tasks of each of its legs
  const planned = (attempt.plan as StoredPlanMark).tasks[name] as number
  return report.state === 'ended' && report.complete && tally.ended >= planned ? 'success' : 'incomplete'
}

/**
 * Lists the legs an attempt shows, in plan order: each leg of its plan that it holds a report of, and, for one it holds none of,
 * the leg of the newest earlier attempt of the same run that holds one.
 *
 * @param self - The attempt that shows the legs.
 * @param earlier - Every other attempt of the run the service holds.
 * @returns The legs that have a report, own or carried.
 *
 * @example A rerun of one leg shows the other as carried
 * ```typescript
 * declare const first: Numbered
 * declare const second: Numbered
 *
 * legSources(second, [first]).map(({ name, carried }) => [name, carried]) // => [['linux', false], ['windows', true]]
 * ```
 */
export function legSources(self: Numbered, earlier: readonly Numbered[]): LegSource[] {
  const before = earlier.filter(({ number }) => number < self.number).sort((left, right) => right.number - left.number)
  return (self.attempt.plan === null ? [] : self.attempt.plan.summary.legs).flatMap((name) => {
    const from = [self, ...before].find(({ attempt }) => own(attempt.legs, name) !== undefined)
    return from === undefined ? [] : [{ name, from, held: own(from.attempt.legs, name) as StoredLeg, carried: from !== self }]
  })
}

/**
 * Writes a leg as a reader sees it.
 *
 * @param source - The leg and the attempt that ran it.
 * @param settled - Whether the attempt that shows the leg ended or was abandoned.
 * @param clock - The service's clock and the silence it allows.
 * @returns The leg's report with its outcome, the attempt it is carried from and its mark.
 *
 * @example A carried leg names the attempt that ran it
 * ```typescript
 * declare const source: LegSource
 *
 * legState(source, true, { now: Date.now(), abandonedAfterMs: 10800000 }).carriedFrom // => 1
 * ```
 */
export function legState(source: LegSource, settled: boolean, clock: Reckoning): LegState {
  const { from, held, name } = source
  return {
    ...held.report,
    outcome: legOutcome(from.attempt, name, settled || isSettled(from.attempt, clock)),
    carriedFrom: source.carried ? from.number : null,
    conflict: held.conflict,
  }
}

/**
 * Writes a task as a reader sees it. One that was reported ended in two ways is answered as a failure with no origin,
 * whatever its first report said, so a reader that takes a success as a proof never takes a contradicted one.
 *
 * @param stored - The task as stored.
 * @returns The first report's members with the mark, and for a marked task the outcome `failure`.
 *
 * @example A contradicted success reads as a failure
 * ```typescript
 * declare const stored: StoredTask
 *
 * // stored.conflict is true and stored.report.outcome is 'success'
 * taskState(stored) // => { ...stored.report, outcome: 'failure', inherited: null, conflict: true }
 * ```
 */
export function taskState(stored: StoredTask): TaskState {
  return stored.conflict
    ? { ...(stored.report as EndedTaskReport), outcome: 'failure', inherited: null, conflict: true }
    : { ...stored.report, conflict: false }
}

/**
 * Lists the phases of an attempt as a reader sees them, in the order the repository's settings list their names.
 *
 * @param attempt - The attempt as stored.
 * @param order - The names a phase may have, in the order they are answered.
 * @returns Every phase that has a report; one that was reported ended in two ways is answered as a failure.
 *
 * @example Phases come back in the listed order, whatever order they were written in
 * ```typescript
 * declare const attempt: StoredAttempt
 *
 * phaseStates(attempt, ['plan', 'release']).map(({ phase }) => phase) // => ['plan', 'release']
 * ```
 */
export function phaseStates(attempt: StoredAttempt, order: readonly string[]): PhaseReport[] {
  return order.flatMap((name) => {
    const held = own(attempt.phases, name)
    if (held === undefined) {
      return []
    }
    return [held.conflict ? { ...(held.report as EndedPhaseReport), outcome: 'failure' } : held.report]
  })
}

/**
 * Works out what an attempt ended as: `failure` where anything of it holds a conflict or failed, else `cancelled` where a leg or the end says so,
 * else `incomplete` where there is no end or a leg of the plan fell short, else `success`. An attempt without an end is never a success.
 *
 * @param self - The attempt and its number.
 * @param sources - The legs it shows, own and carried.
 * @param clock - The service's clock and the silence it allows.
 * @returns Null until the attempt ended or was abandoned.
 *
 * @example A failure outranks a missing leg
 * ```typescript
 * declare const self: Numbered
 * declare const clock: Reckoning
 *
 * // the end says failure and one leg of the plan never reported
 * attemptOutcome(self, legSources(self, []), clock) // => 'failure'
 * ```
 */
export function attemptOutcome(self: Numbered, sources: readonly LegSource[], clock: Reckoning): AttemptOutcome | null {
  const { attempt } = self
  if (!isSettled(attempt, clock)) {
    return null
  }
  const legs = sources.map((source) => legOutcome(source.from.attempt, source.name, true))
  const phases = keys(attempt.phases).map((name) => attempt.phases[name] as StoredAttempt['phases'][string])
  const said = attempt.end === null ? null : attempt.end.outcome
  if (
    attempt.conflict ||
    legs.includes('failure') ||
    said === 'failure' ||
    phases.some(({ conflict, report }) => conflict || (report.state === 'ended' && report.outcome === 'failure'))
  ) {
    return 'failure'
  }
  if (legs.includes('cancelled') || said === 'cancelled') {
    return 'cancelled'
  }
  // why: a leg has a report only in an attempt that holds its plan, so an attempt without a plan shows no leg and lacks none
  const planned = attempt.plan === null ? 0 : attempt.plan.summary.legs.length
  return said === null || sources.length < planned || legs.includes('incomplete') ? 'incomplete' : 'success'
}

/**
 * Writes the little a list needs of one attempt of a run.
 *
 * @param self - The attempt and its number.
 * @param others - Every other attempt of the run the service holds.
 * @param clock - The service's clock and the silence it allows.
 * @returns Its status, its outcome, its times, who started it and the legs it ran itself.
 */
function attemptSummary(self: Numbered, others: readonly Numbered[], clock: Reckoning): AttemptSummary {
  const { attempt, number } = self
  const sources = legSources(self, others)
  return {
    attempt: number,
    status: attemptStatus(attempt, clock),
    outcome: attemptOutcome(self, sources, clock),
    startedAt: attempt.header.startedAt,
    endedAt: attempt.endedAt,
    actor: attempt.header.actor,
    executed: sources.filter(({ carried }) => !carried).map(({ name }) => name),
  }
}

/**
 * Writes one run as a list shows it: its newest attempt, and the little a list needs of each attempt.
 *
 * @param ref - The run's host and id; the attempt is replaced by the newest held.
 * @param run - The run as stored.
 * @param attempts - Every attempt of the run the service holds, lowest first, at least one.
 * @param clock - The service's clock and the silence it allows.
 * @returns Its newest attempt's header, status and outcome, what it planned, how far it got, and a line for each attempt.
 *
 * @example The newest attempt decides what a list shows of a run
 * ```typescript
 * declare const run: StoredRun
 * declare const attempts: readonly Numbered[]
 * declare const clock: Reckoning
 *
 * runSummary({ host: 'ci', run: '8127' }, run, attempts, clock).ref // => { host: 'ci', run: '8127', attempt: 2 }
 * ```
 */
export function runSummary(ref: Omit<AttemptRef, 'attempt'>, run: StoredRun, attempts: readonly Numbered[], clock: Reckoning): RunSummary {
  const newest = attempts[attempts.length - 1] as Numbered
  const summaries = attempts.map((self) => attemptSummary(self, attempts, clock))
  const { status, outcome, endedAt } = summaries[summaries.length - 1] as AttemptSummary
  return {
    ref: { host: ref.host, run: ref.run, attempt: newest.number },
    header: newest.attempt.header,
    kind: newest.attempt.kind,
    status,
    outcome,
    planned: newest.attempt.plan === null ? null : newest.attempt.plan.summary,
    tasksEnded: legSources(newest, attempts).reduce((sum, { held }) => sum + held.tally.ended, 0),
    endedAt,
    runReceivedAt: run.runReceivedAt,
    attempts: summaries,
  }
}
