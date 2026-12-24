import type { ServiceClock } from '../service/clock'
import type { ServiceEvent } from '../service/events'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { floor, max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { asOrigin } from '../environment/readers'
import { systemClock } from '../service/clock'
import { emitEvent, errorName } from '../service/events'
import { checkOptions } from '../service/option-checks'
import { integerOptionProblem } from '../store/rules'
import { isLinesKey } from './key'
import { batchBody, lineQueue, LONGEST_LINE, MOST_LINES } from './queue'

/** Where a process's lines go beside standard output. */
export interface LineSink {
  /** Takes one line without its line feed. Never throws, never blocks. */
  write(line: string): void
  /** Sends what is queued, within its own short bound, and never rejects. */
  flush(): Promise<void>
}

/** An answer of the store of lines, as much of it as the shipper reads. */
export interface LinesAnswer {
  /** The status code. */
  readonly status: number
}

/** A call to the store of lines. */
export interface LinesCall {
  /** Always `POST`. */
  readonly method: 'POST'
  /** Always `manual`: a redirect would carry the key to wherever it points. */
  readonly redirect: 'manual'
  /** The headers, by lowercase name. */
  readonly headers: Readonly<Record<string, string>>
  /** The batch as JSON text. */
  readonly body: string
  /** Aborts the call at its deadline, and at the end of a flush that ran out of time. */
  readonly signal: AbortSignal
}

/** The bounds and the injectable boundaries of a shipper, every one optional. */
export interface LineShippingDeps {
  /** Sends a call; the global `fetch` when omitted. */
  readonly fetch?: (url: string, call: LinesCall) => Promise<LinesAnswer>
  /** The clock the lines are timed by and the timers run on; the system clock when omitted. It must give Unix time in milliseconds. */
  readonly clock?: ServiceClock
  /** Receives the shipper's own faults, each distinct one once until the store takes a batch again. Nothing is reported when omitted. A line written to the sink while this runs is dropped, so a report that ends in the same sink never ships a failure to ship. */
  readonly report?: (event: ServiceEvent) => void
  /** How long a line waits for others to share its call, in milliseconds: an integer from 1 to 60000; 1000 when omitted. */
  readonly waitMs?: number
  /** How long one call may take, in milliseconds: an integer from 1 to 60000; 10000 when omitted. */
  readonly timeoutMs?: number
  /** The most lines held unsent: an integer from 1 to 100000; 5000 when omitted. They never hold more than 4 MiB, whatever their number. */
  readonly mostPending?: number
  /** How long a flush may take, in milliseconds: an integer from 1 to 60000; 1500 when omitted. The runner waits 2000 for its streams and the flush together. */
  readonly flushMs?: number
}

/** Where the lines go, and how. */
export interface ShipLinesOptions extends LineShippingDeps {
  /** The store's origin, `http://logs.railway.internal:8080`: an `http` or `https` URL with no path. */
  readonly origin: string
  /** The writer's own key, sent as `X-Api-Key`: 32 to 256 characters of `A-Z a-z 0-9 + / = _ -`, as `openssl rand -base64 48` writes one. The store names the lines by it. */
  readonly key: string
}

// note: The names of the options.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze([
  'origin',
  'key',
  'fetch',
  'clock',
  'report',
  'waitMs',
  'timeoutMs',
  'mostPending',
  'flushMs',
])

// note: The longest bound a caller may set, and the longest pause between two tries, in milliseconds.
const LONGEST_MS = 60000
const LONGEST_PAUSE_MS = 30000

// note: The statuses that judge the batch and not the moment, so that sending it again would meet the same answer.
const BATCH_REFUSED: readonly number[] = /*#__PURE__*/ freeze([400, 413, 422])

/**
 * Lists what is wrong with a shipper's options.
 *
 * @param given - The options as given.
 * @returns One line per problem, and a `null` per option inside its rule.
 */
function optionProblems(given: Readonly<Record<string, unknown>>): (string | null)[] {
  const { origin, key } = given
  return [
    typeof origin === 'string' && asOrigin({ allowHttp: true }).read(origin) === origin
      ? null
      : '"origin" must be an http or https URL with no path, query or trailing slash.',
    isLinesKey(key) ? null : '"key" must be 32 to 256 characters of A-Z, a-z, 0-9 and "+/=_-".',
    ...['fetch', 'report'].map((name) =>
      given[name] === undefined || typeof given[name] === 'function' ? null : `"${name}" must be a function.`
    ),
    integerOptionProblem('waitMs', given['waitMs'], 1, LONGEST_MS),
    integerOptionProblem('timeoutMs', given['timeoutMs'], 1, LONGEST_MS),
    integerOptionProblem('mostPending', given['mostPending'], 1, 100000),
    integerOptionProblem('flushMs', given['flushMs'], 1, LONGEST_MS),
  ]
}

/**
 * Makes a line fit to be sent: on one line, no longer than `LONGEST_LINE` and without the shipper's key.
 *
 * @param line - The line as it was written.
 * @param key - The writer's key.
 * @returns The text to queue, empty when nothing is left of the line.
 */
function shippable(line: string, key: string): string {
  // how: the key is masked by as many characters as it has, in a window one key longer than the cut, so no part of a key ever moves inside the cut
  const masked = line
    .slice(0, LONGEST_LINE + key.length)
    .split(key)
    .join('*'.repeat(key.length))
  const unit = masked.charCodeAt(LONGEST_LINE - 1)
  // why: a cut between the two halves of a character would leave half of one
  const end = unit >= 0xd800 && unit <= 0xdbff ? LONGEST_LINE - 1 : LONGEST_LINE
  return masked
    .slice(0, masked.length > LONGEST_LINE ? end : LONGEST_LINE)
    .replace(/[\r\n]/g, ' ')
    .trimEnd()
}

/**
 * Lets a timer go unwaited for, where the clock's timers can.
 *
 * @param handle - What `setTimeout` of the clock answered.
 * @returns The same handle.
 */
function unheld(handle: unknown): unknown {
  const timer = handle as Partial<NodeJS.Timeout>
  timer.unref?.()
  return handle
}

/**
 * Ships a process's lines to a store, beside standard output and never instead of it. Each line is given the time it was written and queued;
 * the queue is sent as `POST <origin>/v1/lines` a second after its first line, one call at a time, with at most 500 lines and 256 KiB a call.
 * The store being slow, dead or wrong never costs the process more than that: nothing waits for a call, no timer holds the process open, and
 * past 5000 lines or 4 MiB the oldest lines are dropped, so that the newest, which explain an end, are the ones left.
 *
 * A call that fails is tried again after a pause that doubles up to 30 seconds. A batch the store answered 400, 413 or 422 is dropped, since it would
 * be refused again. A line is therefore delivered once or not at all, with one exception: a batch whose answer was lost may have been stored, is sent
 * again, and then stands in the store twice with the same times.
 *
 * A line is cut to 8192 characters and its line breaks become spaces, so no line is ever the reason a batch is refused, and the key is masked
 * wherever a line holds it whole: a value that was already cut inside the key keeps the part before the cut. Each distinct fault is reported once until the
 * store takes a batch again, a refusal behind an outage included: `lines-unreachable`, `lines-refused` with the status as the cause, or
 * `lines-dropped` when the queue was full.
 *
 * @param options - The store's origin and the writer's key, and optionally the transport, the clock, the report sink and the bounds.
 * @returns The sink, which calls the store for the first time when it has a line.
 * @throws {TypeError} `Invalid shipLines options:` and one line per problem, none of which holds a value.
 *
 * @example Shipping what a script writes
 * ```typescript
 * import { shipLines } from '@hyperfrontend/server/lines'
 *
 * const lines = shipLines({ origin: 'http://logs.railway.internal:8080', key: process.env.LOGS_KEY ?? '' })
 * lines.write('import rows=4100 skipped=3')
 * await lines.flush()
 * ```
 */
export function shipLines(options: ShipLinesOptions): LineSink {
  checkOptions('shipLines', options, OPTIONS, optionProblems)
  const { origin, key, clock = systemClock, report, waitMs = 1000, timeoutMs = 10000, mostPending = 5000, flushMs = 1500 } = options
  const send = options.fetch ?? ((url: string, call: LinesCall) => fetch(url, call))
  const queue = lineQueue(mostPending)
  // how: what was reported since the store last took a batch, so that a refusal behind an outage is told as well, and each of them once
  const reported = createSet<string>()
  let failures = 0
  let reporting = false
  // how: while a flush runs, the sending goes on until the queue is empty instead of leaving a short batch to its wait
  let emptying = false
  let timer: readonly [unknown] | null = null
  let sending: Promise<void> | null = null
  let flushing: Promise<void> | null = null
  let current: AbortController | null = null

  const fault = (code: string, error: unknown, cause?: string): void => {
    const name = errorName(error)
    const told = `${code} ${name} ${cause ?? ''}`
    if (reported.has(told)) {
      return
    }
    reported.add(told)
    reporting = true
    emitEvent(report, {
      type: 'failure',
      code,
      name,
      method: null,
      route: null,
      path: null,
      ...(cause === undefined ? {} : { cause }),
    })
    reporting = false
  }

  const noteDropped = (dropped: boolean): void => {
    if (dropped) {
      fault('lines-dropped', createError('the queue is full'))
    }
  }

  const call = async (body: string): Promise<number> => {
    const controller = new AbortController()
    current = controller
    const deadline = unheld(clock.setTimeout(() => controller.abort(), timeoutMs))
    try {
      const { status } = await send(`${origin}/v1/lines`, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'content-type': 'application/json', 'x-api-key': key },
        body,
        signal: controller.signal,
      })
      return status
    } finally {
      clock.clearTimeout(deadline)
      // why: the status is all that is read, and a body nobody reads would hold its connection
      controller.abort()
    }
  }

  const deliver = async (): Promise<boolean> => {
    const batch = queue.take()
    try {
      const status = await call(batchBody(batch))
      if (status >= 200 && status < 300) {
        failures = 0
        reported.clear()
        return true
      }
      fault('lines-refused', createError(`the store answered ${status}`), `status-${status}`)
      if (BATCH_REFUSED.includes(status)) {
        return true
      }
    } catch (error) {
      fault('lines-unreachable', error)
    }
    failures += 1
    noteDropped(queue.giveBack(batch))
    return false
  }

  const drain = async (): Promise<void> => {
    let more = queue.size() > 0
    while (more) {
      more = (await deliver()) && queue.size() >= (emptying ? 1 : MOST_LINES)
    }
  }

  const disarm = (): void => {
    if (timer !== null) {
      clock.clearTimeout(timer[0])
      timer = null
    }
  }

  const schedule = (): void => {
    if (timer === null && sending === null && queue.size() > 0) {
      const pauseMs = failures === 0 ? waitMs : max(waitMs, min(LONGEST_PAUSE_MS, waitMs * 2 ** failures))
      timer = [
        unheld(
          clock.setTimeout(() => {
            timer = null
            void pump()
          }, pauseMs)
        ),
      ]
    }
  }

  const pump = (): Promise<void> => {
    disarm()
    sending ??= drain().then(() => {
      sending = null
      schedule()
    })
    return sending
  }

  const empty = (): Promise<void> =>
    createPromise<void>((resolve) => {
      let expired = false
      emptying = true
      const end = (): void => {
        emptying = false
        clock.clearTimeout(deadline)
        resolve()
      }
      const deadline = unheld(
        clock.setTimeout(() => {
          expired = true
          current?.abort()
          end()
        }, flushMs)
      )
      // how: a call under way is waited for first, and only what it leaves is tried again
      const work = sending === null ? pump() : sending.then(() => (expired ? undefined : pump()))
      void work.then(end)
    })

  return freeze({
    write: (line: string): void => {
      const text = reporting || typeof line !== 'string' ? '' : shippable(line, key)
      if (text !== '') {
        noteDropped(queue.add(floor(clock.now()), text))
        schedule()
      }
    },
    flush: (): Promise<void> => {
      flushing ??= empty().then(() => {
        flushing = null
      })
      return flushing
    },
  })
}
