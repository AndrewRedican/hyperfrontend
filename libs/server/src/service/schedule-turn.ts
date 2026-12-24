import type { ServiceClock } from './clock'
import type { Annotation, TurnEvent, TurnOutcome } from './events'
import type { TurnContext } from './schedule-options'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { defineProperties, freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { checkAnnotation, copyAnnotations, duration, errorName } from './events'
import { isHttpError } from './http-error'

/** Why a turn's signal aborted: the message of its `reason`. */
export type TurnAbort = 'schedule-ended' | 'turn-timed-out' | 'lease-lost'

/** What one turn is started with. */
export interface TurnSetup {
  /** The name of the schedule, which the turn's event carries. */
  readonly name: string
  /** The work, called once. */
  readonly turn: (context: TurnContext) => void | Promise<void>
  /** The longest the turn may take, in milliseconds, or `undefined` for no limit. */
  readonly maxTurnMs: number | undefined
  /** The clock the deadline is set on and the duration is measured on. */
  readonly clock: ServiceClock
  /** What the turn's event carries as the time since the last completion, fixed when the turn starts. */
  readonly sinceCompletionMs: number | null
  /**
   * Tells whether the schedule has ended, read when the turn rejects and when its deadline passes: ended wins over both.
   *
   * @returns `true` once the schedule was closed or its signal aborted.
   */
  ended(): boolean
  /**
   * Counts the outcome at the moment it is decided, before the event is emitted.
   *
   * @param outcome - How the turn ended.
   * @returns The failures in a row the event carries, this turn included.
   */
  count(outcome: TurnOutcome): number
  /**
   * Receives the turn's one event, at the moment its outcome is decided.
   *
   * @param event - The event, frozen.
   */
  emit(event: TurnEvent): void
  /** Called once when the deadline passes with the turn unsettled, after the outcome it decides, if any, was emitted. */
  overdue(): void
  /**
   * Called once when the turn has returned, thrown, resolved or rejected, however late.
   *
   * @param outcome - How the turn ended, as decided then or earlier.
   */
  settled(outcome: TurnOutcome): void
}

/** A turn in flight. */
export interface Turn {
  /** Tells the turn the schedule has ended: its signal aborts with the reason `schedule-ended`, unless it has aborted. */
  stop(): void
  /** Tells the turn its lease is lost. A turn with no outcome yet gets `lease-lost` at this moment: its signal aborts and its event is emitted. */
  loseLease(): void
  /**
   * Tells whether the turn was given up at its deadline and has not settled.
   *
   * @returns `true` from the deadline until the turn settles.
   */
  stalled(): boolean
}

// note: The names an annotation may not take: the fields every turn's line already has.
const RESERVED_NAMES: readonly string[] = /*#__PURE__*/ freeze(['schedule', 'outcome', 'ms', 'failures', 'since'])

/**
 * Builds the reason a turn's signal aborts with.
 *
 * @param cause - Which of the three causes aborted the signal first.
 * @returns An error named `AbortError` whose message is the cause.
 */
function abortReason(cause: TurnAbort): Error {
  return defineProperties(createError(cause), { name: { value: 'AbortError' } })
}

/**
 * Starts one turn of a schedule: calls the work with a signal and an annotation function of its own, arms its deadline, and decides its outcome once.
 * A turn that returns or resolves is `completed`, whatever happened meanwhile. One that throws or rejects is `failed`, or `stopped` when the schedule
 * has ended. The deadline decides `timed-out`, or `stopped` when the schedule has ended, and a lost lease decides `lease-lost`; whatever the turn does
 * after such a decision changes nothing and emits nothing. The event is emitted at the moment of the decision, and the turn is told, not stopped:
 * the schedule waits for it to settle.
 *
 * @param setup - The work, its bounds, and what the schedule is told of it.
 * @returns The turn in flight, frozen.
 *
 * @example Running one turn with a deadline of a minute
 * ```typescript
 * const turn = startTurn({
 *   name: 'collect',
 *   turn: async ({ signal, annotate }) => annotate('packages', await collect(signal)),
 *   maxTurnMs: 60000,
 *   clock: systemClock,
 *   sinceCompletionMs: null,
 *   ended: () => false,
 *   count: (outcome) => (outcome === 'completed' ? 0 : 1),
 *   emit: (event) => process.stdout.write(`${formatEvent(event)}\n`),
 *   overdue: () => undefined,
 *   settled: (outcome) => scheduleTheNext(outcome),
 * })
 * turn.stop() // the signal aborts with the reason schedule-ended
 * ```
 */
export function startTurn(setup: TurnSetup): Turn {
  const { name, turn, maxTurnMs, clock, sinceCompletionMs, ended, count, emit, overdue, settled } = setup
  const started = clock.now()
  const controller = new AbortController()
  const annotations = createMap<string, Annotation>()
  let outcome: TurnOutcome | null = null
  let isStalled = false

  const decide = (decided: TurnOutcome): void => {
    outcome = decided
    emit(
      freeze({
        type: 'turn',
        schedule: name,
        outcome: decided,
        durationMs: duration(started, clock.now()),
        failures: count(decided),
        sinceCompletionMs,
        annotations: copyAnnotations(annotations),
      })
    )
  }

  const context: TurnContext = freeze({
    signal: controller.signal,
    annotate: (label: string, value: Annotation): void => {
      checkAnnotation(label, value)
      if (outcome === null && !RESERVED_NAMES.includes(label)) {
        annotations.set(label, value)
      }
    },
  })

  const pass = (): void => {
    isStalled = true
    if (outcome === null && ended()) {
      decide('stopped')
    } else if (outcome === null) {
      controller.abort(abortReason('turn-timed-out'))
      decide('timed-out')
    }
    overdue()
  }

  const deadline = maxTurnMs === undefined ? null : clock.setTimeout(pass, maxTurnMs)

  const settle = (decided: TurnOutcome): void => {
    if (outcome === null) {
      decide(decided)
    }
    if (deadline !== null) {
      clock.clearTimeout(deadline)
    }
    isStalled = false
    settled(outcome as TurnOutcome)
  }

  // why: the turn runs inside a promise so that a throw and a rejection arrive the same way
  const running = createPromise<void>((resolve) => resolve(turn(context)))
  // why: a turn that ended the schedule from inside its own first, synchronous part was not in flight yet when the schedule told its turn
  if (ended()) {
    controller.abort(abortReason('schedule-ended'))
  }
  running.then(
    () => settle('completed'),
    (error: unknown) => {
      // why: a turn the stop cut short has not failed, so it is given no failure, and a store's code is kept for the turns that did fail
      if (outcome === null && !ended()) {
        annotations.set('failure', isHttpError(error) ? error.code : errorName(error))
      }
      settle(ended() ? 'stopped' : 'failed')
    }
  )

  return freeze({
    stop: (): void => controller.abort(abortReason('schedule-ended')),
    loseLease: (): void => {
      if (outcome === null) {
        controller.abort(abortReason('lease-lost'))
        decide('lease-lost')
      }
    },
    stalled: (): boolean => isStalled,
  })
}
