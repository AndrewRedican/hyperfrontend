import type { WireKind } from './documents'
import { createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { DOCUMENTS } from './documents'
import { isRecord } from './rules'

/** What a check found wrong with a document. */
export interface WireProblem {
  /**
   * `invalid`: a member is missing or fails its shape or its bound. `schema-unknown`: the document is written in a schema this
   * copy of the package does not know. `too-large`: the document is over its size.
   */
  readonly code: 'invalid' | 'schema-unknown' | 'too-large'
  /** The member that failed, as a path from the document (`chains[2].tasks[0].id`), empty for the document itself. Null for a size. */
  readonly member: string | null
}

/** What a checker knows beyond the document. Each member it leaves out is a bound it cannot hold, and does not. */
export interface WireCheckContext {
  /** The size of the body as it arrived, in bytes. Left out, the size is that of the document's JSON text without spaces. */
  readonly bytes?: number
  /** What every address of a run's page must begin with. Left out, an address only has to be over `https`. */
  readonly runPagePrefix?: string
  /** The checker's clock, in milliseconds since the epoch. Left out, no time is held to a window. */
  readonly now?: number
  /** When the service first heard of the attempt. Left out, as for the write that opens it, a time is measured back from the clock. */
  readonly attemptReceivedAt?: number
  /** When the service first heard of the run. Left out, the end of an inherited task is measured back from the clock. */
  readonly runReceivedAt?: number
}

/**
 * Builds the answer of a check that found something.
 *
 * @param code - Which kind of problem it is.
 * @param member - The member that failed, or null for a size.
 * @returns The problem, frozen.
 */
function problem(code: WireProblem['code'], member: string | null): WireProblem {
  return freeze({ code, member })
}

/**
 * Checks a document a write of run state carries against the shape and the bounds of its kind: `header` (a run's header), `plan`,
 * `leg` (a leg's report), `tasks` (the reports of some tasks of a leg), `phase` (a phase's report), `end` (an attempt's end) and `graph`;
 * or the list of runs the host has queued (`queued`), which a service answers and a write never carries. A member the document has beyond
 * its kind's is left alone. The service runs it before it stores anything, and a writer can run it first.
 *
 * @param kind - Which document the value should be.
 * @param value - A parsed JSON document.
 * @param context - What the checker knows: a clock, the prefix of the repository's run pages, the size of the body. A writer may know none.
 * @returns `null` for a document that holds, else the first problem found.
 *
 * @example A writer checking a report before it sends it
 * ```typescript
 * import { checkWire } from '@hyperfrontend/forge/runs'
 *
 * checkWire('tasks', { schema: 1, tasks: [{ id: 'lib-forge:test', state: 'running', startedAt: Date.now() }] }) // => null
 * checkWire('tasks', { schema: 1, tasks: [{ id: 'lib-forge:test', state: 'running' }] })
 * // => { code: 'invalid', member: 'tasks[0].startedAt' }
 * ```
 *
 * @example A service checking a body against what only it knows
 * ```typescript
 * import { checkWire } from '@hyperfrontend/forge/runs'
 *
 * declare const body: unknown
 * declare const bytes: number
 *
 * const found = checkWire('header', body, { bytes, now: Date.now(), runPagePrefix: 'https://ci.example.com/acme/app/runs/' })
 * const status = found === null ? 200 : found.code === 'too-large' ? 413 : 422
 * ```
 */
export function checkWire(kind: WireKind, value: unknown, context: WireCheckContext = {}): WireProblem | null {
  if (!isRecord(value)) {
    return problem('invalid', '')
  }
  if (value['schema'] !== 1) {
    return value['schema'] === undefined ? problem('invalid', 'schema') : problem('schema-unknown', 'schema')
  }
  const { maxBytes, rule } = DOCUMENTS[kind]
  if ((context.bytes ?? createTextEncoder().encode(stringify(value)).length) > maxBytes) {
    return problem('too-large', null)
  }
  const member = rule(value, context)
  return member === null ? null : problem('invalid', member)
}
