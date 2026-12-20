import type { AttemptRef, WireKind, WireProblem, WriteRefusalCode } from '@hyperfrontend/forge/runs'
import type { JsonValue } from '@hyperfrontend/server'
import type { Writer } from '../identity/trust'
import type { Contradictable, StoredAttempt } from '../state/documents'
import type { StateStore } from '../state/store'
import { canonicalJson, checkWire } from '@hyperfrontend/forge/runs'

/** One write as its rule sees it: who writes, which attempt the path names, the body, and the tenant's documents. */
export interface WriteCall {
  /** The documents of the tenant the path names. */
  readonly state: StateStore
  /** Who is writing, read off the verified caller. */
  readonly writer: Writer
  /** The attempt the path names. */
  readonly ref: AttemptRef
  /** The service's clock at the request, in milliseconds since the epoch. */
  readonly now: number
  /** The body as its JSON was parsed. */
  readonly body: unknown
  /** The size of the body as it arrived, in bytes. */
  readonly bytes: number
  /** The leg or the phase the path names, for a write of one. */
  readonly part: string
  /** Adds a member to the request's log line. */
  readonly annotate: (key: string, value: string) => void
}

/** A write that was taken: whether it changed anything, and what it contradicted. */
export interface Taken {
  /** 201 for the write that created its attempt, else 200. */
  readonly status: 200 | 201
  /** Whether the write changed anything. */
  readonly applied: boolean
  /** What the write contradicted, by name: `task:<id>`, `leg:<name>`, `phase:<name>` or `attempt`. */
  readonly conflicts: readonly string[]
}

/** A write that was refused, with the code a writer acts on. */
export interface Refused {
  /** The status of the answer. */
  readonly status: 403 | 409 | 413 | 422
  /** Why: `scope`, `binding`, a missing prerequisite, a difference, `invalid`, `schema-unknown` or `too-large`. */
  readonly code: WriteRefusalCode
  /** The member of the body that failed its check, or null. */
  readonly member: string | null
}

// note: The status a refusal of each kind a check finds is answered with.
const PROBLEM_STATUS: Readonly<Record<WireProblem['code'], Refused['status']>> = { invalid: 422, 'schema-unknown': 422, 'too-large': 413 }

/** What a rule makes of a write. */
export type WriteOutcome = Taken | Refused

/** What a report is judged to be against the one a thing holds: nothing new, something to store, or a contradiction of an end. */
export type Verdict = 'same' | 'store' | 'conflict'

/** A report that says a thing started, or how it ended. */
export interface Stateful {
  /** Whether the thing runs or has ended. */
  readonly state: 'running' | 'ended'
}

/** A thing that holds a report of itself. */
export interface Reported {
  /** The report held. */
  readonly report: Stateful
}

/**
 * Builds the outcome of a write that was taken.
 *
 * @param applied - Whether it changed anything.
 * @param conflicts - What it contradicted, by name.
 * @param status - 201 where the write created its attempt.
 * @returns The outcome.
 *
 * @example A write sent twice changes nothing the second time
 * ```typescript
 * taken(false) // => { status: 200, applied: false, conflicts: [] }
 * ```
 */
export function taken(applied: boolean, conflicts: readonly string[] = [], status: 200 | 201 = 200): Taken {
  return { status, applied, conflicts }
}

/**
 * Builds the outcome of a write that was refused.
 *
 * @param status - The status of the answer.
 * @param code - The code a writer acts on.
 * @param member - The member of the body that failed, where one did.
 * @returns The outcome.
 *
 * @example A report for an attempt nobody opened
 * ```typescript
 * refused(409, 'attempt-unknown') // => { status: 409, code: 'attempt-unknown', member: null }
 * ```
 */
export function refused(status: Refused['status'], code: WriteRefusalCode, member: string | null = null): Refused {
  return { status, code, member }
}

/**
 * Tells whether an outcome is a refusal.
 *
 * @param outcome - What a rule made of a write.
 * @returns `true` for a refusal.
 *
 * @example Telling the two outcomes apart
 * ```typescript
 * isRefused(refused(409, 'plan-unknown')) // => true
 * isRefused(taken(true)) // => false
 * ```
 */
export function isRefused(outcome: WriteOutcome): outcome is Refused {
  return 'code' in outcome
}

/**
 * Holds the body of a write to the shape and the bounds of its kind, with everything the service knows: its clock, the size of the body,
 * when it first heard of the attempt and of its run, and where the repository's run pages begin.
 *
 * @param kind - Which document the body should be.
 * @param call - The write.
 * @param attempt - The attempt the write is of, or null for the write that opens it.
 * @param prefix - What an address of a run's page must begin with, or `undefined` to hold an address to `https` alone.
 * @returns Null for a body that holds, else the refusal: 413 over the size, 422 with the member's name otherwise.
 *
 * @example Refusing a report whose time is a week old
 * ```typescript
 * declare const call: WriteCall
 * declare const attempt: StoredAttempt
 *
 * checkBody('leg', call, attempt, call.writer.place.runPagePrefix) // => { status: 422, code: 'invalid', member: 'startedAt' }
 * ```
 */
export function checkBody(kind: WireKind, call: WriteCall, attempt: StoredAttempt | null, prefix?: string): Refused | null {
  const found = checkWire(kind, call.body, {
    bytes: call.bytes,
    now: call.now,
    ...(prefix === undefined ? {} : { runPagePrefix: prefix }),
    ...(attempt === null ? {} : { attemptReceivedAt: attempt.receivedAt, runReceivedAt: attempt.runReceivedAt }),
  })
  return found === null ? null : refused(PROBLEM_STATUS[found.code], found.code, found.member)
}

/**
 * Judges a report against the one a thing holds, by the rule that a thing holds at most one end: an end that equals the one held, and a start
 * that arrives late, change nothing; an end that differs from the one held contradicts it; anything else is to be stored.
 *
 * @param held - The thing as held, or `undefined` where nothing was reported of it.
 * @param report - The report that arrived, with the members the contract names alone.
 * @returns What the report is.
 *
 * @example An honest retry and a contradiction
 * ```typescript
 * declare const held: Reported
 * declare const report: Stateful
 *
 * judge(held, held.report) // => 'same'
 * judge(held, { ...report, endedAt: 0 }) // => 'conflict', when the thing held has ended
 * ```
 */
export function judge(held: Reported | undefined, report: Stateful): Verdict {
  if (held === undefined) {
    return 'store'
  }
  if (held.report.state === 'ended') {
    return report.state === 'running' || canonicalJson(held.report) === canonicalJson(report) ? 'same' : 'conflict'
  }
  return report.state === 'ended' ? 'store' : 'same'
}

/**
 * Marks a thing as contradicted and keeps the first report that contradicted it. A mark is never cleared, and a later contradiction replaces nothing.
 *
 * @param thing - The mark and the contradiction held so far.
 * @param write - Which write contradicted.
 * @param report - What it carried, for whoever investigates.
 * @returns The mark and the contradiction to store.
 *
 * @example The first contradiction stays
 * ```typescript
 * const once = contradicted({ conflict: false, contradiction: null }, 'end', { outcome: 'success' })
 * contradicted(once, 'end', { outcome: 'failure' }).contradiction // => { write: 'end', report: { outcome: 'success' } }
 * ```
 */
export function contradicted(thing: Contradictable, write: string, report: unknown): Contradictable {
  return { conflict: true, contradiction: thing.contradiction ?? ({ write, report } as JsonValue) }
}

/**
 * Names the document of an attempt in the collections that keep one per attempt.
 *
 * @param ref - The host, the run and the try.
 * @returns `<host>/<run>/<attempt>`.
 *
 * @example The id of an attempt's document
 * ```typescript
 * attemptId({ host: 'ci', run: '8127', attempt: 2 }) // => 'ci/8127/2'
 * ```
 */
export function attemptId(ref: AttemptRef): string {
  return `${ref.host}/${ref.run}/${ref.attempt}`
}
