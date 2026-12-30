import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { max, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isFinite } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { create, entries, freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isHttpError } from './http-error'

/** How an exchange ended. Only `sent` means the client was given the whole response. `request-timeout` is a request not received in time: its ceiling passed, its body fell silent past the body idle bound, or its head did not arrive in time. `write-failed` includes a stream that fell silent past the stream idle bound after its first byte. */
export type RequestOutcome = 'sent' | 'client-closed' | 'request-timeout' | 'write-stalled' | 'write-failed' | 'shutdown'

/** One per request that reached the listener, emitted when its response or its connection has closed, whichever comes first. */
export interface RequestEvent {
  /** The discriminant. */
  readonly type: 'request'
  /** The request method. */
  readonly method: string
  /** The name of the route that claimed the request, or `null`. */
  readonly route: string | null
  /** The canonical path, only when no route claimed the request, which includes a request a step refused ahead of a router; `null` for a refused target. A bearer value or a capability therefore goes in a header or in the body, never in a path. */
  readonly path: string | null
  /** The status of the head that was written, or 0 when none was. */
  readonly status: number
  /** How the exchange ended. */
  readonly outcome: RequestOutcome
  /** Whole milliseconds from the request's arrival to its end, on the injected clock; never negative. */
  readonly durationMs: number
  /** The address the request came from, when whoever reports the event adds it, as a gateway does for the services behind it. The listener adds none: an address is personal data, and a service behind a gateway has nothing to say of it. */
  readonly client?: string
  /** The host the request was sent to, when whoever reports the event adds it. The listener adds none. */
  readonly host?: string
  /** What steps annotated, `route` excluded. A rendered `HttpError` adds its code under `failure`. */
  readonly annotations: Readonly<Record<string, string | number | boolean>>
}

/** How a scheduled turn ended. Only `completed` means the work was done. */
export type TurnOutcome = 'completed' | 'failed' | 'timed-out' | 'stopped' | 'lease-lost'

/** One per turn of a schedule that started, emitted at the moment its outcome is decided. */
export interface TurnEvent {
  /** The discriminant. */
  readonly type: 'turn'
  /** The name of the schedule the turn belongs to. */
  readonly schedule: string
  /** How the turn ended. */
  readonly outcome: TurnOutcome
  /** Whole milliseconds from the turn's start to the moment its outcome was decided, on the injected clock; never negative. */
  readonly durationMs: number
  /** Turns in a row that failed or timed out since the process started, this one included; 0 for a turn that completed; unchanged by a turn that was stopped or lost its lease. */
  readonly failures: number
  /** This turn's start minus the start of the last completed turn before it, in wall milliseconds, or `null` when there is none. With a memory it spans restarts. */
  readonly sinceCompletionMs: number | null
  /** What the turn annotated, in the order of each name's first write. A `failed` turn adds `failure`: the thrown value's code when it is an `HttpError`, as a request's event carries it, else its name. Frozen, without a prototype. */
  readonly annotations: Readonly<Record<string, string | number | boolean>>
}

/** A fault and where it happened. It carries a code and the thrown error's name, never its message and nothing from the request beyond the method and the route or path. */
export interface FailureEvent {
  /** The discriminant. */
  readonly type: 'failure'
  /** What failed: one of the package's own codes, or the code a step passed to `context.report`. */
  readonly code: string
  /** The thrown `Error`'s `name` when it is a plain identifier, else `unknown`. */
  readonly name: string
  /** The request method, or `null` for a fault of a connection or of the server itself. */
  readonly method: string | null
  /** The route name, when one had claimed the request. */
  readonly route: string | null
  /** The canonical path, only when no route had claimed the request. */
  readonly path: string | null
  /** The schedule a fault belongs to. Absent on a fault of a request, a connection or the server. */
  readonly schedule?: string
  /** The code of the `HttpError` that was reported, when the reported value is one: which store code, which refusal, or which failure cut a stream after its head (`stream-failed` with `cause=body-too-large`). Absent otherwise. */
  readonly cause?: string
}

/** Everything a service and its schedules report. */
export type ServiceEvent = RequestEvent | FailureEvent | TurnEvent

/** What a step or a turn may annotate. */
export type Annotation = string | number | boolean

// note: An error name that may reach a log: an identifier, with dots for a namespaced one, of at most 64 characters.
const ERROR_NAME = /^[A-Za-z][A-Za-z0-9_$.]{0,63}$/

// note: A value that is written as it is: nothing a reader splitting a line on spaces and equals signs could misread.
const BARE_VALUE = /^[A-Za-z0-9_.:/@+-]{1,256}$/

// note: Every UTF-16 unit a quoted value may not hold as it is: the quote, the backslash, and anything outside printable ASCII.
const ESCAPED_UNIT = /["\\]|[^ -~]/g

// note: The longest value a line carries, in UTF-16 units; the rest is cut.
const VALUE_UNITS = 256

// note: An annotation name is a short lower-case word, so a line of the log can be split on spaces and equals signs.
const ANNOTATION_NAME = /^[a-z][a-z0-9_-]{0,31}$/

/**
 * Names a thrown value for an event. Only an `Error` names itself, and only with a plain identifier:
 * an object parsed from input would otherwise let a client choose a log field. The message never takes part.
 *
 * @param value - Whatever was thrown, rejected with or reported.
 * @returns The error's own name, or `unknown`; it never throws.
 *
 * @example Naming what a step threw
 * ```typescript
 * errorName(new RangeError('the offset 9 is past the end')) // 'RangeError'
 * errorName({ name: 'admin logged in' }) // 'unknown'
 * errorName('a thrown string') // 'unknown'
 * ```
 */
export function errorName(value: unknown): string {
  try {
    if (value instanceof Error) {
      const name: unknown = value.name
      return typeof name === 'string' && ERROR_NAME.test(name) ? name : 'unknown'
    }
  } catch {
    // why: a getter or a proxy trap may throw while the value is read, and whoever reports a fault must still get a name for it
  }
  return 'unknown'
}

/**
 * Measures the whole milliseconds between two readings of a clock. A clock that stepped backwards gives 0, never a negative number.
 *
 * @param start - The earlier reading.
 * @param end - The later reading.
 * @returns The rounded difference, at least 0.
 *
 * @example Measuring across a clock that was set back
 * ```typescript
 * duration(1000, 1041.6) // 42
 * duration(1041.6, 1000) // 0
 * ```
 */
export function duration(start: number, end: number): number {
  return max(0, round(end - start))
}

/**
 * Reads what a failure event says of the value that was reported: the code of an `HttpError`, and nothing of any other value.
 * It is how a line tells one store failure from another, since every `HttpError` carries the same name.
 *
 * @param error - Whatever a step or a schedule reported.
 * @returns The event's `cause` member for an `HttpError`, or an object with no member; it never throws.
 *
 * @example Building a failure event for a reported value
 * ```typescript
 * failureCause(httpError(503, 'store-busy')) // { cause: 'store-busy' }
 * failureCause(new RangeError('the offset 9 is past the end')) // {}
 * ```
 */
export function failureCause(error: unknown): Pick<FailureEvent, 'cause'> {
  return isHttpError(error) ? { cause: error.code } : {}
}

/**
 * Refuses an annotation that could not be written as one field of an event.
 *
 * @param name - The field's name as the step or the turn gave it.
 * @param value - The field's value as it was given.
 * @throws {TypeError} With a fixed message, for a name that is not a short lower-case word or a value that is not a string, a finite number or a boolean.
 *
 * @example Judging the name before the value
 * ```typescript
 * checkAnnotation('subject', 'u1') // returns
 * checkAnnotation('Subject', 'u1') // throws TypeError: annotate: the name must be a lower-case letter followed by ...
 * checkAnnotation('subject', Number.NaN) // throws TypeError: annotate: the value must be a string, a finite number or a boolean.
 * ```
 */
export function checkAnnotation(name: unknown, value: unknown): void {
  if (typeof name !== 'string' || !ANNOTATION_NAME.test(name)) {
    throw createTypeError('annotate: the name must be a lower-case letter followed by up to 31 lower-case letters, digits, "_" or "-".')
  }
  if (typeof value !== 'string' && typeof value !== 'boolean' && !isFinite(value)) {
    throw createTypeError('annotate: the value must be a string, a finite number or a boolean.')
  }
}

/**
 * Copies what was annotated into the object an event carries.
 *
 * @param annotations - The fields in the order of each name's first write.
 * @returns A frozen object without a prototype, its keys in that order.
 *
 * @example Keeping the order of each name's first write
 * ```typescript
 * const annotations = new Map<string, Annotation>([['result', 'collected'], ['pending', 0]])
 * copyAnnotations(annotations) // { result: 'collected', pending: 0 }, frozen, with no prototype
 * ```
 */
export function copyAnnotations(annotations: ReadonlyMap<string, Annotation>): Readonly<Record<string, Annotation>> {
  const copy = create(null) as Record<string, Annotation>
  for (const [name, value] of annotations) {
    copy[name] = value
  }
  return freeze(copy)
}

/**
 * Receives what a sink's promise rejected with and drops it.
 *
 * @returns Nothing; the handler exists only so that the rejection has one.
 */
const ignoreRejection = (): undefined => undefined

/**
 * Hands one event to a sink and never fails for it: a sink that throws is ignored, and a promise it returns
 * is given a rejection handler and never awaited, so a log shipper that fails cannot end the process. No sink means silence.
 * It is typed over the events its caller emits, so a sink written for a service's two kinds of event is never handed a turn.
 *
 * @param sink - Where the events go, or `undefined` for nowhere.
 * @param event - The event to deliver, of a kind the sink takes.
 *
 * @example Delivering to a shipper that may reject
 * ```typescript
 * emitEvent(async (event) => void (await ship(event)), requestEvent)
 * emitEvent(undefined, requestEvent) // nothing happens
 * ```
 */
export function emitEvent<Event extends ServiceEvent>(sink: ((event: Event) => void) | undefined, event: Event): void {
  try {
    // why: the sink is typed as returning nothing, but an async function is assignable to it and is the natural way to write a shipper
    const returned = sink?.(event) as unknown as PromiseLike<unknown> | null | undefined
    if (typeof returned?.then === 'function') {
      returned.then(undefined, ignoreRejection)
    }
  } catch {
    // why: a sink is the consumer's code, and its failure must never reach the connection that happened to cause the event
  }
}

/**
 * Writes one unit of a quoted value so that it can neither end the quotes nor break the line.
 *
 * @param unit - A quote, a backslash, or a UTF-16 unit outside printable ASCII.
 * @returns The quote or backslash behind a backslash, or the unit as four hexadecimal digits.
 */
function escapeUnit(unit: string): string {
  return unit === '"' || unit === '\\' ? `\\${unit}` : `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`
}

/**
 * Writes a value for a line: bare when it is a short word of safe characters, else cut and quoted.
 *
 * @param value - A field's value or an annotation's name.
 * @returns Text without a space, a line break or a control character outside quotes, and without the last two anywhere.
 */
function writeValue(value: string | number | boolean): string {
  const text = `${value}`
  return BARE_VALUE.test(text) ? text : `"${text.slice(0, VALUE_UNITS).replace(ESCAPED_UNIT, escapeUnit)}"`
}

/**
 * Writes one field of a line, or nothing for a field the event does not have.
 *
 * @param name - The field's key on the line.
 * @param value - What the event carries, `null`, or `undefined` for an optional member that is absent.
 * @returns One `key=value` entry, or none.
 */
function field(name: string, value: string | number | null | undefined): string[] {
  return value === null || value === undefined ? [] : [`${name}=${writeValue(value)}`]
}

/**
 * Writes the annotations of an event, each as one field.
 *
 * @param annotations - What a request's steps or a turn annotated.
 * @returns One `name=value` entry per annotation, in the order of the object's keys.
 */
function annotationFields(annotations: Readonly<Record<string, Annotation>>): string[] {
  return entries(annotations).map(([name, value]) => `${writeValue(name)}=${writeValue(value)}`)
}

/**
 * Formats an event as one line of `key=value` fields, with control characters escaped and long values cut.
 * The line is for people and for searching; code that needs a field reads the event.
 *
 * @param event - A request event, a failure event or a turn event, as a sink receives it.
 * @returns One line without a line break. A field that is `null` or absent is left out, and `path` stands in for `route` when no route claimed the request.
 *
 * @example Writing every event of a service to standard output
 * ```typescript
 * import type { ServiceEvent } from '@hyperfrontend/server'
 * import { formatEvent } from '@hyperfrontend/server'
 *
 * const report = (event: ServiceEvent): void => void process.stdout.write(`${formatEvent(event)}\n`)
 * // request method=GET route=hello status=200 outcome=sent ms=3
 * // request method=POST path="/a b" status=413 outcome=sent ms=2 failure=body-too-large
 * // failure code=step-failed name=TypeError method=GET route=hello
 * // failure code=request-idle name=Error method=POST route=archives.upload
 * // failure code=stream-failed name=HttpError method=POST route=archives.upload cause=body-too-large
 * ```
 *
 * @example The lines of a schedule: a turn, and a fault of its memory with the store's code as the cause
 * ```typescript
 * import type { TurnEvent } from '@hyperfrontend/server'
 * import { formatEvent } from '@hyperfrontend/server'
 *
 * declare const turn: TurnEvent
 * formatEvent(turn)
 * // turn schedule=backup outcome=completed ms=61012 failures=0 since=86400120 result=stored
 * // turn schedule=backup outcome=failed ms=212 failures=1 since=86400120 failure=store-busy
 * // failure code=schedule-memory-write name=HttpError schedule=backup cause=store-busy
 * ```
 */
export function formatEvent(event: ServiceEvent): string {
  if (event.type === 'turn') {
    return [
      'turn',
      ...field('schedule', event.schedule),
      ...field('outcome', event.outcome),
      ...field('ms', event.durationMs),
      ...field('failures', event.failures),
      ...field('since', event.sinceCompletionMs),
      ...annotationFields(event.annotations),
    ].join(' ')
  }
  const place = event.route === null ? field('path', event.path) : field('route', event.route)
  if (event.type === 'failure') {
    return [
      'failure',
      ...field('code', event.code),
      ...field('name', event.name),
      ...field('method', event.method),
      ...place,
      ...field('schedule', event.schedule),
      ...field('cause', event.cause),
    ].join(' ')
  }
  return [
    'request',
    ...field('method', event.method),
    ...place,
    ...field('status', event.status),
    ...field('outcome', event.outcome),
    ...field('ms', event.durationMs),
    ...field('client', event.client),
    ...field('host', event.host),
    ...annotationFields(event.annotations),
  ].join(' ')
}
